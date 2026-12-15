import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppPressable } from './AppPressable';
import { CompletionCardFullScreenOverlay } from './CompletionCardFullScreenOverlay';
import { useBadges } from '../context/BadgeContext';
import { useDeckProgress } from '../context/DeckProgressContext';
import { DECK_CARDS, DeckCardData } from '../data/deckCards';
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  DECK_CARD_HEIGHT,
  ShareCardPayload,
  canvasToBlob,
  colorwayForKey,
  drawShareCard,
} from '../lib/shareCardRender';
import { colors } from '../theme';

const PREVIEW_MAX_WIDTH = 260;

type Props = {
  // 'standard' is every non-Deck completion share card (a WOD) -- the Deck
  // card's own variant needs the real card data and a real "card N of 52"
  // count, neither of which a WOD completion has.
  variant: 'standard' | 'deck';
  title: string;
  date: Date;
  deckCard?: DeckCardData;
  // CHECKPOINT 7 TUNE UP 1, item 4: something fixed about THIS real
  // completion -- a WOD's own dayKey, or a deck card's own id -- so the
  // card's own background colorway is the same color every time this one
  // completion is reopened, never a fresh roll per mount. Required, not
  // optional, since there is no safe "no key" fallback that would still
  // satisfy "always the same color for the same workout."
  completionKey: string;
};

// CHECKPOINT 7, item 11 bullet 2: a read-only render of the real
// completion share card (CompletionShareCardOverlay's own canvas pipeline,
// Round 33+) embedded directly in the MY COMPLETED WORKOUTS detail panel,
// for a WOD or a Deck card -- never a COW, which has no completion card
// mechanism of any kind to reuse (confirmed directly: nothing in this app
// ever opens one for a COW score). No SHARE/SAVE buttons and no own close
// control here -- this is a plain preview, and the panel around it already
// has its own close/swipe-down mechanism.
//
// Honest, deliberate limitation, stated plainly rather than glossed over:
// this renders the card with TODAY's live totalWorkoutsLogged/deck-card
// count (read fresh from BadgeContext/DeckProgressContext at render time),
// never a true historical snapshot of what those numbers were at the
// moment this one completion actually happened -- this app stores no such
// snapshot anywhere, and the real, unmodified drawShareCard() pipeline has
// never taken one either. Reusing the exact same live-count mechanism the
// card already uses everywhere else, rather than inventing a new
// historical-snapshot storage layer nothing asked for, is the deliberate
// tradeoff here.
export function CompletionCardPreview({ variant, title, date, deckCard, completionKey }: Props) {
  const { totalWorkoutsLogged } = useBadges();
  const { isComplete: isDeckCardComplete } = useDeckProgress();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [ready, setReady] = useState(false);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [fullScreenOpen, setFullScreenOpen] = useState(false);
  const imageUrlRef = useRef<string | null>(null);

  // CHECKPOINT 7 TUNE UP 1, item 4: a pure function of completionKey, not
  // a once-per-mount useRef -- this panel fully unmounts every time it
  // closes (its own `if (!source) return null` guard), so a useRef
  // initializer would re-roll a fresh random color on every reopen of the
  // SAME completion, which was the real bug this round reports and fixes.
  // colorwayForKey() is deterministic: same key in, same colorway out,
  // every time, on every device.
  const colorway = useMemo(() => colorwayForKey(completionKey), [completionKey]);

  useEffect(() => {
    const host = document.getElementById('completion-card-preview-canvas-host');
    if (!host) return;
    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    host.appendChild(canvas);
    canvasRef.current = canvas;
    return () => {
      host.removeChild(canvas);
      canvasRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!canvasRef.current) return;
    setReady(false);
    setBlob(null);
    if (imageUrlRef.current) {
      URL.revokeObjectURL(imageUrlRef.current);
      imageUrlRef.current = null;
    }
    setImageUrl(null);
    let cancelled = false;
    const payload: ShareCardPayload =
      variant === 'deck' && deckCard
        ? {
            variant: 'deck',
            card: deckCard,
            date,
            workoutNumber: totalWorkoutsLogged,
            deckCardNumber: DECK_CARDS.filter((c) => !c.joker && isDeckCardComplete(c.id)).length,
          }
        : { variant: 'standard', colorway, title, date, workoutNumber: totalWorkoutsLogged };
    drawShareCard(canvasRef.current, payload)
      .catch(() => {})
      // TUNE UP 1, item 2: once the real drawShareCard pipeline has
      // finished, convert the same canvas into a real Blob (canvasToBlob,
      // the exact function the original completion share card's own
      // SAVE/SHARE buttons already use) so the full screen overlay can
      // reuse that same, already-drawn image for both display and SAVE --
      // never a second draw.
      .then(() => canvasToBlob(canvasRef.current!))
      .then((b) => {
        if (cancelled) return;
        setReady(true);
        if (b) {
          setBlob(b);
          const url = URL.createObjectURL(b);
          imageUrlRef.current = url;
          setImageUrl(url);
        }
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variant, title, deckCard, totalWorkoutsLogged, colorway]);

  useEffect(() => {
    return () => {
      if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current);
    };
  }, []);

  const previewHeight = (PREVIEW_MAX_WIDTH * (variant === 'deck' ? DECK_CARD_HEIGHT : CARD_HEIGHT)) / CARD_WIDTH;
  const aspectRatio = CARD_WIDTH / (variant === 'deck' ? DECK_CARD_HEIGHT : CARD_HEIGHT);

  return (
    <>
      <AppPressable
        style={styles.wrap}
        onPress={() => setFullScreenOpen(true)}
        disabled={!ready || !imageUrl}
        testID="completion-card-preview"
      >
        <View style={[styles.cardWrap, { width: PREVIEW_MAX_WIDTH, height: previewHeight }]}>
          <View
            nativeID="completion-card-preview-canvas-host"
            style={styles.canvasHost}
            testID="completion-card-preview-canvas-host"
          />
          {!ready && (
            <View style={styles.loading} testID="completion-card-preview-loading">
              <ActivityIndicator color={colors.gold} />
            </View>
          )}
        </View>
      </AppPressable>
      <CompletionCardFullScreenOverlay
        visible={fullScreenOpen}
        imageUrl={imageUrl}
        blob={blob}
        title={title}
        aspectRatio={aspectRatio}
        onClose={() => setFullScreenOpen(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
  },
  cardWrap: {
    backgroundColor: colors.greenDeep,
    overflow: 'hidden',
  },
  canvasHost: {
    width: '100%',
    height: '100%',
  },
  loading: {
    ...(StyleSheet.absoluteFill as object),
    alignItems: 'center',
    justifyContent: 'center',
  },
});

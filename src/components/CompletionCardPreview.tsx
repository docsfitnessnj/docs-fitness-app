import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useBadges } from '../context/BadgeContext';
import { useDeckProgress } from '../context/DeckProgressContext';
import { DECK_CARDS, DeckCardData } from '../data/deckCards';
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  DECK_CARD_HEIGHT,
  ShareCardPayload,
  drawShareCard,
  pickRandomColorway,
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
export function CompletionCardPreview({ variant, title, date, deckCard }: Props) {
  const { totalWorkoutsLogged } = useBadges();
  const { isComplete: isDeckCardComplete } = useDeckProgress();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [ready, setReady] = useState(false);

  // A fresh colorway once per mount -- this preview opens anew every time
  // the panel opens for a different completion, and shouldn't reshuffle on
  // an unrelated re-render while it's open.
  const colorwayRef = useRef(pickRandomColorway());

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
        : { variant: 'standard', colorway: colorwayRef.current, title, date, workoutNumber: totalWorkoutsLogged };
    drawShareCard(canvasRef.current, payload)
      .catch(() => {})
      .then(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variant, title, deckCard, totalWorkoutsLogged]);

  const previewHeight = (PREVIEW_MAX_WIDTH * (variant === 'deck' ? DECK_CARD_HEIGHT : CARD_HEIGHT)) / CARD_WIDTH;

  return (
    <View style={styles.wrap} testID="completion-card-preview">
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
    </View>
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

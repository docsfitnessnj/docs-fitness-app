import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BackButton } from './BackButton';
import { AppPressable } from './AppPressable';
import { HUNDRED_DOWN_TARGET, useBadges } from '../context/BadgeContext';
import { useDeckProgress } from '../context/DeckProgressContext';
import { useWorkoutLog } from '../context/WorkoutLogContext';
import { BADGE_MAP, badgeShareLine } from '../data/badges';
import { formatDateKey } from '../data/content';
import { DECK_CARDS } from '../data/deckCards';
import { useCompletionShareCardState } from '../lib/completionShareCard';
import { shareCardForPost } from '../lib/postShareCard';
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  DECK_CARD_HEIGHT,
  ShareCardPayload,
  canvasToBlob,
  deckInkColor,
  deckNoLineText,
  colorwayForKey,
  drawShareCard,
} from '../lib/shareCardRender';
import { saveCardImage, shareCardImage } from '../lib/shareCardSave';
import { showAlert } from '../lib/alert';
import { useActionCompletion } from '../lib/useActionCompletion';
import { colors, fonts } from '../theme';

const PREVIEW_MAX_WIDTH = 340;

// Round 33: THE COMPLETION SHARE CARD. A full-screen takeover, rendered
// once, globally, in App.tsx -- fed by completionShareCard.ts's module
// ref so any of the four completion call sites can open it without prop-
// drilling, same convention as DeckCardDetailModal/PostDetailModal.
// Standing popup rule: an X in the top right, nobody is ever trapped.
// Closing it changes nothing about the completion itself, which already
// happened before this ever opened.
export function CompletionShareCardOverlay() {
  const [opened, setSource] = useCompletionShareCardState();
  const totalWorkoutsLogged = Math.max(1, useBadges().totalWorkoutsLogged);
  const { isComplete: isDeckCardComplete, attempts: deckAttempts } = useDeckProgress();
  const { completedWorkouts } = useWorkoutLog();
  const source = useMemo(
    () => (opened?.kind === 'post' ? shareCardForPost(opened.post, completedWorkouts, deckAttempts) : opened),
    [opened, completedWorkouts, deckAttempts]
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [ready, setReady] = useState(false);

  // CHECKPOINT 7 TUNE UP 1, item 4: the colorway is keyed off something
  // fixed about THIS completion, never re-rolled -- a WOD's own dayKey
  // (wod_completions' own primary key, in scope at the real trigger site
  // the identical way MyWorkoutsScreen.tsx's own history panel-source
  // later reads it back) or a deck card's own id, both DB-free and both
  // byte-identical whichever of the two moments (right after logging,
  // reopened later in history) computes them. This is what makes "the
  // card a member sees right after logging must be the exact same color
  // as the one they later see in MY COMPLETED WORKOUTS" true by
  // construction: both sides hash the same key through the same function.
  const completionKey = useMemo(() => {
    if (!source) return '';
    if (source.kind === 'badge') return source.badgeId;
    if (source.kind === 'deck') return source.card.id;
    if (source.kind === 'wod') return source.dayKey ?? source.title;
    return source.title;
  }, [source]);
  const colorway = useMemo(() => colorwayForKey(completionKey), [completionKey]);

  const deckCardNumber = useMemo(() => {
    if (!source || source.kind !== 'deck') return 0;
    // A post can outlive the saved workout behind it.
    return Math.max(1, DECK_CARDS.filter((c) => !c.joker && isDeckCardComplete(c.id)).length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, isDeckCardComplete]);

  const payload: ShareCardPayload | null = useMemo(() => {
    if (!source) return null;
    if (source.kind === 'badge') {
      return { variant: 'badge', badgeId: source.badgeId, memberName: source.memberName, line: badgeShareLine(source.badgeId, source.legacyMilestone), legacyMilestone: source.legacyMilestone, cowChampCount: source.cowChampCount, date: source.date };
    }
    if (source.kind === 'deck') {
      return { variant: 'deck', card: source.card, date: source.date, workoutNumber: totalWorkoutsLogged, deckCardNumber };
    }
    return { variant: 'standard', colorway, title: source.title, date: source.date, workoutNumber: totalWorkoutsLogged };
  }, [source, colorway, totalWorkoutsLogged, deckCardNumber]);

  // Mounts a real DOM <canvas> into the host element behind this app's own
  // `nativeID` convention -- react-native-web has no Canvas primitive of
  // its own, and this is the same "drop to the real DOM, by nativeID, when
  // RN has no primitive for it" technique the rest of this app already
  // uses throughout (index.html's own safe-area probes, every id-keyed CSS
  // override), not a one-off workaround.
  useEffect(() => {
    const host = document.getElementById('completion-share-card-canvas-host');
    if (!host) return;
    const canvas = document.createElement('canvas');
    // Keeps its own shape and shrinks to the room it is given, so on a short
    // phone the whole card still sits between BACK and the buttons.
    canvas.style.maxWidth = '100%';
    canvas.style.maxHeight = '100%';
    canvas.style.margin = '0 auto';
    canvas.style.display = 'block';
    host.appendChild(canvas);
    canvasRef.current = canvas;
    return () => {
      host.removeChild(canvas);
      canvasRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source !== null]);

  useEffect(() => {
    if (!payload || !canvasRef.current) return;
    setReady(false);
    let cancelled = false;
    // A rejected draw (the real bug this comment documents: an asset
    // resolution call that threw in production, see shareCardRender.ts's
    // own resolveUri) must never leave `ready` false forever with no DOM
    // signal at all -- `ready` only gates the loading spinner's own
    // visibility, never whether SHARE/SAVE work, so surfacing whatever
    // partially drew (background, title, date are already painted before
    // any image await) beats a spinner stuck up permanently.
    drawShareCard(canvasRef.current, payload)
      .catch(() => {})
      .then(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [payload]);

  const { status: shareStatus, run: runShare } = useActionCompletion();
  const { status: saveStatus, run: runSave } = useActionCompletion();

  const fileTitle =
    !payload ? 'workout' : payload.variant === 'deck' ? payload.card.title : payload.variant === 'badge' ? `${BADGE_MAP[payload.badgeId].name} badge` : payload.title;

  const handleClose = () => setSource(null);

  const handleShare = () => {
    runShare(async () => {
      const canvas = canvasRef.current;
      if (!canvas) return false;
      const blob = await canvasToBlob(canvas);
      if (!blob) {
        showAlert('Share Failed', "Couldn't prepare the image. Try again.");
        return false;
      }
      const result = await shareCardImage(blob, fileTitle);
      if (result === 'canceled') return false;
      if (result === 'saved') {
        showAlert('Saved Instead', "Your browser couldn't open the share sheet, so the card was saved to your device instead.");
      }
      return true;
    });
  };

  const handleSave = () => {
    runSave(async () => {
      const canvas = canvasRef.current;
      if (!canvas) return false;
      const blob = await canvasToBlob(canvas);
      if (!blob) {
        showAlert('Save Failed', "Couldn't prepare the image. Try again.");
        return false;
      }
      const result = await saveCardImage(blob, fileTitle);
      if (result === 'canceled') return false;
      return true;
    });
  };

  if (!source || !payload) return null;

  // Zero-footprint, test-readable mirror of what the canvas actually drew
  // -- a canvas has no DOM text a Playwright locator can read, so the
  // suite's own content assertions (title, lifetime counter, which
  // colorway, a deck card's suit ink color) read this instead of trying
  // to OCR pixels. Same spirit as DebugOverlay.web.tsx's own "expose a
  // real-device-only fact as plain text," scoped to just this feature.
  // Members never see it: zero size, zero opacity, no pointer events.
  // `cleared` mirrors drawProgressBlock's own threshold check
  // (workoutNumber >= HUNDRED_DOWN_TARGET) -- the HUNDRED DOWN mark itself
  // is canvas pixels, not DOM text, so this is how the suite's own
  // [share-card/post-100] check confirms the bar actually retired.
  const cleared = payload.variant !== 'badge' && payload.workoutNumber >= HUNDRED_DOWN_TARGET;
  const { date } = payload;
  const debugInfo =
    payload.variant === 'badge'
      ? { variant: 'badge', date: formatDateKey(date), title: BADGE_MAP[payload.badgeId].name, memberName: payload.memberName, line: payload.line, cowChampCount: payload.cowChampCount }
      : payload.variant === 'deck'
      ? {
          variant: 'deck',
          date: formatDateKey(date),
          title: payload.card.title,
          workoutNumber: payload.workoutNumber,
          deckCardNumber: payload.deckCardNumber,
          suitInk: deckInkColor(payload.card),
          noLineText: deckNoLineText(payload.card, payload.deckCardNumber),
          isJoker: !!payload.card.joker,
          cleared,
        }
      : { variant: 'standard', date: formatDateKey(date), title: payload.title, workoutNumber: payload.workoutNumber, colorwayId: payload.colorway.id, cleared };

  // The deck card is a true 5:7 playing-card ratio, taller than the
  // standard card's own ~4:5 -- the preview box has to size itself per
  // variant or a deck card would render squashed/stretched on screen.
  const previewHeight = (PREVIEW_MAX_WIDTH * (payload.variant === 'deck' ? DECK_CARD_HEIGHT : CARD_HEIGHT)) / CARD_WIDTH;

  return (
    <View style={styles.root} nativeID="share-card-safe-area" testID="completion-share-card">
      <Text style={styles.hiddenDebugText} testID="completion-share-card-debug">
        {JSON.stringify(debugInfo)}
      </Text>
      <BackButton onPress={handleClose} testID="completion-share-card-close" color={colors.white} style={styles.back} />

      <View style={styles.body}>
      <View style={[styles.cardWrap, { flexBasis: previewHeight }]} testID="completion-share-card-wrap">
        <View nativeID="completion-share-card-canvas-host" style={styles.canvasHost} testID="completion-share-card-canvas" />
        {!ready && (
          <View style={styles.loadingOverlay} testID="completion-share-card-loading">
            <ActivityIndicator color={colors.white} />
          </View>
        )}
      </View>

      <View style={styles.buttonRow}>
        <AppPressable style={styles.shareButton} pressedStyle={styles.shareButtonPressed} onPress={handleShare} testID="share-to-story">
          {shareStatus === 'completed' ? (
            <View style={styles.completedRow}>
              <Ionicons name="checkmark" size={14} color={colors.greenDeep} />
              <Text style={styles.shareButtonText}>SHARED</Text>
            </View>
          ) : (
            <Text style={styles.shareButtonText}>SHARE TO STORY</Text>
          )}
        </AppPressable>
        <AppPressable style={styles.saveButton} pressedStyle={styles.saveButtonPressed} onPress={handleSave} testID="save-card">
          {saveStatus === 'completed' ? (
            <View style={styles.completedRow}>
              <Ionicons name="checkmark" size={14} color={colors.white} />
              <Text style={styles.saveButtonText}>SAVED</Text>
            </View>
          ) : (
            <Text style={styles.saveButtonText}>SAVE</Text>
          )}
        </AppPressable>
      </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 9000,
    backgroundColor: colors.greenDeep,
    // Top and bottom room come from #share-card-safe-area in index.html.
    paddingHorizontal: 12,
  },
  // BACK has a row of its own above this, so nothing here can cover it.
  body: {
    flex: 1,
    minHeight: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hiddenDebugText: {
    position: 'absolute',
    width: 0,
    height: 0,
    opacity: 0,
  },
  back: {
    alignSelf: 'flex-start',
  },
  cardWrap: {
    // Round 33 "final touch": the card's own border is now a square frame
    // (see shareCardRender.ts's strokeBorder()), so there's no rounded
    // shape left for this wrapper to match -- no borderRadius/overflow
    // here, on purpose, so the on-screen preview is exactly the exported
    // bitmap's own square-cornered rectangle, not a CSS-rounded version
    // of it.
    width: PREVIEW_MAX_WIDTH,
    flexShrink: 1,
    minHeight: 0,
    backgroundColor: colors.greenDeep,
  },
  canvasHost: {
    width: '100%',
    height: '100%',
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 20,
    width: PREVIEW_MAX_WIDTH,
  },
  shareButton: {
    flex: 1,
    backgroundColor: colors.gold,
    borderRadius: 10,
    paddingVertical: 15,
    alignItems: 'center',
  },
  shareButtonPressed: {
    backgroundColor: colors.goldDeep,
  },
  shareButtonText: {
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  saveButton: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: colors.white,
    borderRadius: 10,
    paddingVertical: 15,
    alignItems: 'center',
  },
  saveButtonPressed: {
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  saveButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  completedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
});

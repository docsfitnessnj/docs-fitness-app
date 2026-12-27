import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppPressable } from './AppPressable';
import { DeckCardFace } from './DeckCardFace';
import { useDeckProgress } from '../context/DeckProgressContext';
import { DECK_CARDS, deckCardWords } from '../data/deckCards';
import { showAlert } from '../lib/alert';
import { useCardCollectedState } from '../lib/cardCollected';
import { CONFETTI_COLORS, drawCardCollected } from '../lib/cardCollectedImage';
import { canvasToBlob } from '../lib/shareCardRender';
import { shareCardImage } from '../lib/shareCardSave';
import { useActionCompletion } from '../lib/useActionCompletion';
import { colors, fonts } from '../theme';

// Falls behind the card for as long as this is open. It starts below the
// words, so no piece ever crosses them. Plain CSS, so nothing is redrawn.
const Confetti = React.memo(function Confetti({ height }: { height: number }) {
  const html = useMemo(() => {
    const between = (low: number, high: number) => low + Math.random() * (high - low);
    let pieces = '';
    for (let i = 0; i < 54; i++) {
      const size = between(6, 12);
      const seconds = between(3.5, 6.5);
      pieces += `<i style="left:${between(0, 98)}%;width:${size}px;height:${size * 0.5}px;background:${CONFETTI_COLORS[i % CONFETTI_COLORS.length]};--turn:${between(-720, 720)}deg;--drift:${between(-30, 30)}px;animation-duration:${seconds}s;animation-delay:-${between(0, seconds)}s"></i>`;
    }
    return `<style>@keyframes cardConfetti{from{transform:none;opacity:0}7%{opacity:1}92%{opacity:1}to{transform:translate3d(var(--drift),${height}px,0) rotate(var(--turn));opacity:0}}.card-confetti i{position:absolute;top:0;border-radius:1.5px;opacity:0;animation:cardConfetti linear infinite}</style>${pieces}`;
  }, [height]);
  return React.createElement('div', {
    className: 'card-confetti',
    'data-testid': 'card-collected-confetti',
    'aria-hidden': true,
    style: { position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' },
    dangerouslySetInnerHTML: { __html: html },
  });
});

export function CardCollectedOverlay() {
  const [cardId, setCardId] = useCardCollectedState();
  const { isComplete, completedCount, totalCount } = useDeckProgress();
  const { width, height } = useWindowDimensions();
  const card = useMemo(() => DECK_CARDS.find((c) => c.id === cardId) ?? null, [cardId]);
  const collected = !!card && isComplete(card.id);
  const { status, run } = useActionCompletion();

  // MARK COMPLETE shows this at once. If the save then fails, it goes away
  // with the checkmark.
  useEffect(() => {
    if (card && !collected) setCardId(null);
  }, [card, collected, setCardId]);

  // Drawn ahead of time, because a phone only opens its share sheet right
  // after a tap.
  const image = useRef<{ key: string; blob: Promise<Blob | null> } | null>(null);
  const key = `${cardId}:${completedCount}`;
  const makeImage = () => {
    if (image.current?.key !== key && card) {
      image.current = { key, blob: drawCardCollected(card, completedCount, totalCount).then(canvasToBlob).catch(() => null) };
    }
    return image.current!.blob;
  };
  useEffect(() => {
    if (!collected) return;
    const timer = setTimeout(makeImage, 600);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collected, key]);

  const [bodyHeight, setBodyHeight] = useState(0);

  if (!card || !collected) return null;

  const close = () => setCardId(null);
  const title = deckCardWords(card);
  const share = () =>
    run(async () => {
      const blob = await makeImage();
      if (!blob) {
        image.current = null;
        showAlert('Share Failed', "Couldn't prepare the image. Try again.");
        return false;
      }
      const result = await shareCardImage(blob, title);
      if (result === 'saved') {
        showAlert('Saved Instead', "Your browser couldn't open the share sheet, so the card was saved to your device instead.");
      }
      return result !== 'canceled';
    });

  // As large as it can be with the words and the buttons still on screen.
  const cardWidth = Math.min(262, width * 0.605, (height - 285) / 1.45);

  return (
    <Pressable style={styles.backdrop} onPress={close} testID="card-collected-backdrop">
      <Pressable style={styles.panel} onPress={() => {}} testID="card-collected">
        <AppPressable style={styles.close} onPress={close} testID="card-collected-close" accessibilityLabel="Close">
          <Ionicons name="close" size={24} color={colors.white} />
        </AppPressable>
        <Text style={styles.eyebrow}>CARD COLLECTED</Text>
        <Text style={[styles.title, title.length > 14 && styles.longTitle]} testID="card-collected-title">
          {title}
        </Text>
        <Text style={styles.count} testID="card-collected-count">
          {completedCount} OF {totalCount} IN YOUR DECK
        </Text>
        <View style={styles.body} onLayout={(e) => setBodyHeight(e.nativeEvent.layout.height)}>
          {Platform.OS === 'web' && bodyHeight > 0 && <Confetti height={bodyHeight} />}
          <View style={[styles.card, { width: cardWidth, borderRadius: cardWidth * 0.055 }]} testID="card-collected-card">
            <DeckCardFace card={card} width={cardWidth} completed />
          </View>
          <View style={styles.buttons}>
            <AppPressable style={[styles.button, styles.share]} onPress={share} testID="card-collected-share">
              <Text style={styles.shareText}>{status === 'completed' ? 'SHARED' : 'SHARE MY CARD'}</Text>
            </AppPressable>
            <AppPressable style={[styles.button, styles.done]} onPress={close} testID="card-collected-done">
              <Text style={styles.doneText}>DONE</Text>
            </AppPressable>
          </View>
        </View>
      </Pressable>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Over an open card and LOG RESULTS, under the share card (9000).
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 8950,
    backgroundColor: 'rgba(18,33,28,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
  },
  panel: {
    width: '100%',
    maxWidth: 406,
    backgroundColor: colors.greenDeep,
    borderRadius: 22,
    paddingTop: 22,
    alignItems: 'center',
    overflow: 'hidden',
  },
  close: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  eyebrow: {
    color: colors.gold,
    fontFamily: fonts.labelBold,
    fontSize: 14,
    letterSpacing: 3,
  },
  title: {
    color: colors.white,
    fontFamily: fonts.headline,
    fontSize: 52,
    lineHeight: 54,
    letterSpacing: 1,
    textAlign: 'center',
    marginTop: 4,
  },
  longTitle: {
    fontSize: 45,
  },
  count: {
    color: '#BFD6CF',
    fontFamily: fonts.labelBold,
    fontSize: 15,
    letterSpacing: 1.6,
  },
  body: {
    alignSelf: 'stretch',
    alignItems: 'center',
    marginTop: 6,
    paddingTop: 20,
    paddingHorizontal: 20,
    paddingBottom: 20,
  },
  card: {
    aspectRatio: 2.5 / 3.5,
    backgroundColor: colors.card,
    overflow: 'hidden',
    transform: [{ rotate: '-3deg' }],
  },
  buttons: {
    flexDirection: 'row',
    alignSelf: 'stretch',
    gap: 10,
    marginTop: 26,
  },
  button: {
    flex: 1,
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: 1.5,
    paddingVertical: 14,
  },
  share: {
    flex: 1.7,
    backgroundColor: colors.gold,
    borderColor: colors.gold,
  },
  shareText: {
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 15,
    letterSpacing: 1.2,
  },
  done: {
    backgroundColor: colors.greenDeep,
    borderColor: colors.white,
  },
  doneText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 15,
    letterSpacing: 1.2,
  },
});

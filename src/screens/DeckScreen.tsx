import { useRowsToDraw } from '../lib/afterPaint';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ScreenContainer } from '../components/ScreenContainer';
import { MembershipGate } from '../components/MembershipGate';
import { DeckCardDetailModal } from '../components/DeckCardDetailModal';
import { DeckUpsellModal } from '../components/DeckUpsellModal';
import { CardBack } from '../components/CardBack';
import { ExternalLinkPressable } from '../components/ExternalLinkPressable';
import { useDeckProgress } from '../context/DeckProgressContext';
import { DECK_CARDS, DeckCardData, deckCardLabel, isRedSuit } from '../data/deckCards';
import { DECK_BUTTON_LABEL, DECK_PHONE_BREAK_LINE, DECK_STORE_URL } from '../data/deckPricing';
import { openCompletionShareCard } from '../lib/completionShareCard';
import { colors, fonts } from '../theme';

type Mode = 'shuffle' | 'browse';

function ModeToggle({ mode, onChange }: { mode: Mode; onChange: (mode: Mode) => void }) {
  return (
    <View style={styles.modeRow}>
      <Pressable
        style={[styles.modeButton, mode === 'shuffle' && styles.modeButtonActive]}
        onPress={() => onChange('shuffle')}
      >
        <Text style={[styles.modeButtonText, mode === 'shuffle' && styles.modeButtonTextActive]}>SHUFFLE MODE</Text>
      </Pressable>
      <Pressable
        style={[styles.modeButton, mode === 'browse' && styles.modeButtonActive]}
        onPress={() => onChange('browse')}
      >
        <Text style={[styles.modeButtonText, mode === 'browse' && styles.modeButtonTextActive]}>BROWSE DECK</Text>
      </Pressable>
    </View>
  );
}

function ProgressLine({ completed, total }: { completed: number; total: number }) {
  return (
    <Text style={styles.progressLine}>
      {completed} OF {total} COMPLETED
    </Text>
  );
}

function ShuffleArea({ onDeal }: { onDeal: (card: DeckCardData) => void }) {
  const { pickRandomUncompleted, completedCount, totalCount, reshuffleBrowseOrder } = useDeckProgress();
  const [shuffling, setShuffling] = useState(false);
  const wiggle = useRef(new Animated.Value(0)).current;

  const deckExhausted = completedCount >= totalCount;

  const handleShuffle = () => {
    if (shuffling || deckExhausted) return;
    setShuffling(true);
    // Rearranges the browse-mode layout behind the scenes too, so it never
    // shows the same face-down order twice even if the user hasn't looked.
    reshuffleBrowseOrder();
    Animated.sequence([
      Animated.timing(wiggle, { toValue: 1, duration: 90, useNativeDriver: true }),
      Animated.timing(wiggle, { toValue: -1, duration: 90, useNativeDriver: true }),
      Animated.timing(wiggle, { toValue: 1, duration: 90, useNativeDriver: true }),
      Animated.timing(wiggle, { toValue: -1, duration: 90, useNativeDriver: true }),
      Animated.timing(wiggle, { toValue: 0, duration: 90, useNativeDriver: true }),
    ]).start(() => {
      setShuffling(false);
      const id = pickRandomUncompleted();
      if (!id) return;
      const card = DECK_CARDS.find((c) => c.id === id);
      if (card) onDeal(card);
    });
  };

  if (deckExhausted) {
    return (
      <View style={styles.completeBanner}>
        <Ionicons name="trophy" size={40} color={colors.gold} />
        <Text style={styles.completeBannerTitle}>DECK COMPLETE!</Text>
        <Text style={styles.completeBannerText}>You've beaten all {totalCount} workouts. Legendary.</Text>
      </View>
    );
  }

  return (
    <View style={styles.shuffleArea}>
      <Animated.View
        style={{
          transform: [
            {
              rotate: wiggle.interpolate({ inputRange: [-1, 1], outputRange: ['-8deg', '8deg'] }),
            },
          ],
        }}
      >
        <CardBack size="large" />
      </Animated.View>

      <Pressable
        style={[styles.shuffleButton, shuffling && styles.shuffleButtonDisabled]}
        onPress={handleShuffle}
        disabled={shuffling}
        testID="shuffle-deck-button"
      >
        <Text style={styles.shuffleButtonText}>{shuffling ? 'SHUFFLING…' : 'SHUFFLE THE CARDS'}</Text>
      </Pressable>

      {/* STABILITY ROUND, owner decision: the price is gone, and the
          button now comes first -- the supporting line (reworded in
          parentheses) sits directly below it instead of above a price
          that no longer shows. Same button/link as always -- see
          deckPricing.ts. */}
      <ExternalLinkPressable
        href={DECK_STORE_URL}
        style={styles.physicalDeckButton}
        testID="get-physical-deck-button"
      >
        <Text style={styles.physicalDeckButtonText}>{DECK_BUTTON_LABEL}</Text>
      </ExternalLinkPressable>
      <Text style={styles.deckPhoneBreakLine} testID="deck-phone-break-line">
        {DECK_PHONE_BREAK_LINE}
      </Text>
    </View>
  );
}

const BrowseCard = React.memo(function BrowseCard({
  card,
  completed,
  onOpen,
}: {
  card: DeckCardData;
  completed: boolean;
  onOpen: (card: DeckCardData) => void;
}) {
  const flip = useRef(new Animated.Value(1)).current;

  const handlePress = () => {
    if (completed) {
      onOpen(card);
      return;
    }
    Animated.sequence([
      Animated.timing(flip, { toValue: 0, duration: 130, useNativeDriver: true }),
      Animated.timing(flip, { toValue: 1, duration: 130, useNativeDriver: true }),
    ]).start();
    onOpen(card);
  };

  const jokerColor = card.joker === 'red' ? colors.scoreboardRed : colors.green;
  const suitColor = card.joker ? jokerColor : isRedSuit(card.suit) ? colors.scoreboardRed : colors.green;
  const label = deckCardLabel(card);

  return (
    <Animated.View style={[styles.gridCell, { transform: [{ scaleX: flip }] }]}>
      <Pressable style={styles.gridCellPressable} onPress={handlePress} testID={`browse-card-${card.id}`}>
        {completed ? (
          <View style={[styles.faceCard, card.joker && { borderColor: jokerColor, borderWidth: 1.5 }]}>
            <Text style={[styles.faceLabel, { color: suitColor }, card.joker && styles.jokerLabel]}>{label}</Text>
            <View style={styles.stampWrap}>
              <Text style={styles.stampText}>COMPLETED</Text>
            </View>
          </View>
        ) : (
          <CardBack size="small" />
        )}
      </Pressable>
    </Animated.View>
  );
});

const BrowseGrid = React.memo(function BrowseGrid({ onOpen }: { onOpen: (card: DeckCardData) => void }) {
  const { isComplete, browseOrder } = useDeckProgress();
  const orderedCards = browseOrder
    .map((id) => DECK_CARDS.find((c) => c.id === id))
    .filter((c): c is DeckCardData => !!c);
  const cardsToDraw = useRowsToDraw(orderedCards.length, 20, 12);
  return (
    <View style={styles.grid}>
      {orderedCards.slice(0, cardsToDraw).map((card) => (
        <BrowseCard key={card.id} card={card} completed={isComplete(card.id)} onOpen={onOpen} />
      ))}
    </View>
  );
});

function DeckOfWods() {
  const {
    isComplete,
    toggleComplete,
    completedCount,
    totalCount,
    shouldOfferUpsell,
    recordUpsellShown,
    reshuffleBrowseOrder,
    writeError,
    clearWriteError,
  } = useDeckProgress();
  const [mode, setMode] = useState<Mode>('shuffle');
  const [selectedCard, setSelectedCard] = useState<DeckCardData | null>(null);
  const [upsellVisible, setUpsellVisible] = useState(false);
  const prevCompletedCount = useRef(completedCount);

  useEffect(() => {
    if (completedCount > prevCompletedCount.current && shouldOfferUpsell) {
      setUpsellVisible(true);
      recordUpsellShown();
    }
    prevCompletedCount.current = completedCount;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [completedCount]);

  // Uncompleted cards reshuffle into new grid positions every time Browse
  // mode is entered — completed cards are untouched (see reshuffleBrowseOrder).
  useEffect(() => {
    if (mode === 'browse') reshuffleBrowseOrder();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  return (
    <View>
      {writeError && (
        <Pressable onPress={clearWriteError} testID="deck-write-error">
          <Text style={styles.writeErrorText}>{writeError}</Text>
        </Pressable>
      )}
      <ModeToggle mode={mode} onChange={setMode} />
      <ProgressLine completed={completedCount} total={totalCount} />

      {mode === 'shuffle' ? <ShuffleArea onDeal={setSelectedCard} /> : <BrowseGrid onOpen={setSelectedCard} />}

      <DeckCardDetailModal
        card={selectedCard}
        onClose={() => setSelectedCard(null)}
        isComplete={selectedCard ? isComplete(selectedCard.id) : false}
        onToggleComplete={() => {
          if (!selectedCard) return;
          // Round 33: THE COMPLETION SHARE CARD opens only on the
          // incomplete -> complete transition, never on un-completing.
          const wasComplete = isComplete(selectedCard.id);
          toggleComplete(selectedCard.id);
          if (!wasComplete) openCompletionShareCard({ kind: 'deck', card: selectedCard, date: new Date() });
        }}
      />

      <DeckUpsellModal visible={upsellVisible} onDismiss={() => setUpsellVisible(false)} />
    </View>
  );
}

export default function DeckScreen() {
  return (
    <ScreenContainer>
      <MembershipGate>
        <DeckOfWods />
      </MembershipGate>
    </ScreenContainer>
  );
}

const CARD_MARGIN = 6;
const CARD_WIDTH = `${100 / 4 - 4}%`;

const styles = StyleSheet.create({
  writeErrorText: {
    color: colors.scoreboardRed,
    fontFamily: fonts.body,
    fontSize: 12,
    marginBottom: 10,
  },
  modeRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  modeButton: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    alignItems: 'center',
  },
  modeButtonActive: {
    backgroundColor: colors.green,
    borderColor: colors.green,
  },
  modeButtonText: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 0.5,
  },
  modeButtonTextActive: {
    color: colors.white,
  },
  progressLine: {
    color: colors.green,
    fontFamily: fonts.labelSemiBold,
    fontSize: 13,
    letterSpacing: 1,
    textAlign: 'center',
    marginBottom: 20,
  },
  shuffleArea: {
    alignItems: 'center',
    paddingVertical: 20,
  },
  shuffleButton: {
    backgroundColor: colors.gold,
    borderRadius: 10,
    paddingHorizontal: 36,
    paddingVertical: 16,
    marginTop: 28,
  },
  shuffleButtonDisabled: {
    opacity: 0.7,
  },
  shuffleButtonText: {
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 16,
    letterSpacing: 1,
  },
  // STABILITY ROUND: now the line BELOW the button -- same muted body
  // style as before, same gap the button itself used to carry (10),
  // since it's taking that button's own old "something above me" spot.
  deckPhoneBreakLine: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
    textAlign: 'center',
    marginTop: 10,
  },
  // STABILITY ROUND: the button now sits directly under SHUFFLE THE CARDS
  // -- marginTop:14 is exactly what the old break line (the first thing
  // after the shuffle button) used to carry, so the button lands at the
  // same vertical position the price block used to start at.
  physicalDeckButton: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 10,
    paddingHorizontal: 24,
    paddingVertical: 11,
    marginTop: 14,
  },
  physicalDeckButtonText: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 0.8,
  },
  completeBanner: {
    alignItems: 'center',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    paddingVertical: 48,
    paddingHorizontal: 24,
  },
  completeBannerTitle: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 28,
    letterSpacing: 1,
    marginTop: 10,
  },
  completeBannerText: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 15,
    textAlign: 'center',
    marginTop: 8,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  gridCell: {
    width: CARD_WIDTH,
    aspectRatio: 0.7,
    marginBottom: CARD_MARGIN * 2,
  },
  gridCellPressable: {
    flex: 1,
  },
  faceCard: {
    flex: 1,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  faceLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: 16,
  },
  jokerLabel: {
    fontSize: 11,
    letterSpacing: 0.5,
  },
  stampWrap: {
    position: 'absolute',
    top: '42%',
    left: -14,
    right: -14,
    backgroundColor: colors.gold,
    paddingVertical: 3,
    transform: [{ rotate: '-18deg' }],
  },
  stampText: {
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 10,
    letterSpacing: 1,
    textAlign: 'center',
  },
});

import { useRowsToDraw } from '../lib/afterPaint';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ScreenContainer } from '../components/ScreenContainer';
import { MembershipGate } from '../components/MembershipGate';
import { DeckCardDetailModal } from '../components/DeckCardDetailModal';
import { DeckUpsellModal } from '../components/DeckUpsellModal';
import { CardBack } from '../components/CardBack';
import { ExternalLinkPressable } from '../components/ExternalLinkPressable';
import { useDeckProgress } from '../context/DeckProgressContext';
import { DECK_CARDS, DeckCardData, isRedSuit } from '../data/deckCards';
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
  const { pickRandomUncompleted, completedCount, totalCount } = useDeckProgress();
  const [shuffling, setShuffling] = useState(false);
  const wiggle = useRef(new Animated.Value(0)).current;

  const deckExhausted = completedCount >= totalCount;

  const handleShuffle = () => {
    if (shuffling || deckExhausted) return;
    setShuffling(true);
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

// The order a new deck comes in: each suit Ace through King, Jokers last.
const SUIT_ORDER = ['♠', '♥', '♣', '♦'];
const RANK_ORDER = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const placeInDeck = (card: DeckCardData) =>
  card.joker ? 1000 : SUIT_ORDER.indexOf(card.suit ?? '') * 100 + RANK_ORDER.indexOf(card.rank);
const BROWSE_CARDS = [...DECK_CARDS].sort((a, b) => placeInDeck(a) - placeInDeck(b));

// A short rep ladder moves to the next line whole instead of splitting after
// one of its dashes. \u2060 is an invisible mark that says "no break here".
const keepLadderTogether = (format: string) =>
  format.replace(/\d+(?:-\d+){2,}/g, (ladder) => (ladder.length > 16 ? ladder : ladder.replace(/-/g, '\u2060-\u2060')));

const BrowseCard = React.memo(function BrowseCard({
  card,
  completed,
  big,
  onOpen,
}: {
  card: DeckCardData;
  completed: boolean;
  big: boolean;
  onOpen: (card: DeckCardData) => void;
}) {
  const jokerColor = card.joker === 'red' ? colors.scoreboardRed : colors.green;
  const suitColor = card.joker ? jokerColor : isRedSuit(card.suit) ? colors.scoreboardRed : colors.green;

  return (
    <Pressable
      style={[styles.faceCard, card.joker && { borderColor: jokerColor }]}
      onPress={() => onOpen(card)}
      testID={`browse-card-${card.id}`}
    >
      <View style={styles.faceCorner}>
        <Text style={[styles.faceRank, { color: suitColor }]}>{card.rank}</Text>
        {!!card.suit && <Text style={[styles.faceSuit, { color: suitColor }]}>{card.suit}</Text>}
      </View>
      {completed && <Text style={[styles.completedMark, card.joker && styles.completedMarkJoker]}>COMPLETED</Text>}
      <Text style={[styles.faceTitle, big && styles.faceTitleBig]}>{card.title}</Text>
      {!!card.format && (
        <Text style={[styles.faceFormat, big && styles.faceFormatBig]} numberOfLines={3}>
          {keepLadderTogether(card.format)}
        </Text>
      )}
    </Pressable>
  );
});

const BrowseGrid = React.memo(function BrowseGrid({ onOpen }: { onOpen: (card: DeckCardData) => void }) {
  const { isComplete } = useDeckProgress();
  const big = useWindowDimensions().width >= 414;
  const cardsToDraw = useRowsToDraw(BROWSE_CARDS.length, 15, 12);
  return (
    <View style={styles.grid}>
      {BROWSE_CARDS.slice(0, cardsToDraw).map((card) => (
        <BrowseCard key={card.id} card={card} completed={isComplete(card.id)} big={big} onOpen={onOpen} />
      ))}
    </View>
  );
});

function DeckOfWods() {
  const {
    isComplete,
    markComplete,
    completedCount,
    totalCount,
    shouldOfferUpsell,
    recordUpsellShown,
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
        onMarkComplete={() => {
          if (selectedCard && markComplete(selectedCard.id)) {
            openCompletionShareCard({ kind: 'deck', card: selectedCard, date: new Date() });
          }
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
    rowGap: 8,
  },
  // Three to a row, each the shape of a real playing card (2.5 by 3.5).
  faceCard: {
    width: '32.2%',
    aspectRatio: 2.5 / 3.5,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 10,
    paddingHorizontal: 5,
    paddingVertical: 6,
    overflow: 'hidden',
  },
  // The number over its suit, centered on each other, like a real card.
  faceCorner: {
    alignSelf: 'flex-start',
    alignItems: 'center',
    height: 40,
    marginBottom: 5,
  },
  faceRank: {
    fontFamily: fonts.bodyBold,
    fontSize: 17,
    lineHeight: 18,
  },
  faceSuit: {
    fontFamily: fonts.bodyBold,
    fontSize: 20,
    lineHeight: 18,
    marginTop: 3,
  },
  completedMark: {
    position: 'absolute',
    top: 6,
    right: 6,
    color: colors.greenDeep,
    backgroundColor: colors.gold,
    fontFamily: fonts.labelBold,
    fontSize: 10,
    letterSpacing: 0.8,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 4,
    overflow: 'hidden',
  },
  // Clear of the word JOKER, which takes the whole top line.
  completedMarkJoker: {
    top: 26,
  },
  faceTitle: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 17,
    lineHeight: 17,
    letterSpacing: 0.2,
  },
  faceFormat: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11.5,
    lineHeight: 13,
    marginTop: 3,
  },
  faceTitleBig: {
    fontSize: 19,
    lineHeight: 19,
  },
  faceFormatBig: {
    fontSize: 13,
    lineHeight: 15,
  },
});

import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppPressable } from '../components/AppPressable';
import { ModalHeader } from '../components/ModalHeader';
import { BackendErrorNotice } from '../components/BackendErrorNotice';
import { MyCompletedWorkoutDetailPanel, PanelSource } from '../components/MyCompletedWorkoutDetailPanel';
import { useChallenge } from '../context/ChallengeContext';
import { useDeckProgress } from '../context/DeckProgressContext';
import { useDisplayName } from '../context/ProfileContext';
import { formatLogSummary, useWorkoutLog } from '../context/WorkoutLogContext';
import { DECK_CARDS, deckCardLabel } from '../data/deckCards';
import { hasAnyChallengeResult } from '../lib/challengeResultsLine';
import { formatHistoryDate } from '../lib/historyDateFormat';
import { colors, fonts } from '../theme';

type Props = {
  visible: boolean;
  onClose: () => void;
};

type SectionKind = 'WOD' | 'COW' | 'DECK';

type Row = {
  key: string;
  timestamp: number;
  title: string;
  hasResults: boolean;
  isPb: boolean;
  edited: boolean;
  source: PanelSource;
};

// CHECKPOINT 7, Part B/C. Three collapsible, single-type sections --
// WODS, COWS, THE DECK, in that order -- replacing the old single mixed
// list; tapping a row opens the full read-only history panel
// (MyCompletedWorkoutDetailPanel) instead of showing the row's own
// results/kind tag/trash can inline. "COW" is this round's own one fixed
// name for the Challenge of the Week everywhere on this screen -- never
// "CHALLENGE" (item 7) -- so the section key/label/row prefix all read
// COW, even though the underlying context is still called useChallenge().
const SECTION_LABELS: Record<SectionKind, string> = { WOD: 'WODS', COW: 'COWS', DECK: 'THE DECK' };
const SECTION_ORDER: SectionKind[] = ['WOD', 'COW', 'DECK'];
// Item 9 -- one short, friendly, plain line per empty section. The COW
// line is the brief's own worked example, kept word for word.
const EMPTY_TEXT: Record<SectionKind, string> = {
  WOD: 'No WODs yet. Mark one complete to see it here.',
  COW: 'No COWs yet. Wednesday is COW day.',
  DECK: 'No Deck cards yet. Complete one to see it here.',
};

export function MyWorkoutsScreen({ visible, onClose }: Props) {
  const { completedWorkouts, deleteCompletion: deleteWodCompletion, error: wodError } = useWorkoutLog();
  const {
    completedAt: deckCompletedAt,
    pbCardIds,
    editedCardIds,
    getLog: getDeckLog,
    deleteCompletion: deleteDeckCompletion,
    error: deckError,
  } = useDeckProgress();
  const { entries: challengeEntries, deleteEntry: deleteChallengeEntry, error: challengeError } = useChallenge();
  const displayName = useDisplayName();

  // Item 4 -- WODS starts open, the other two start closed.
  const [openSections, setOpenSections] = useState<Record<SectionKind, boolean>>({ WOD: true, COW: false, DECK: false });
  const [panelSource, setPanelSource] = useState<PanelSource | null>(null);

  if (!visible) return null;

  const error = wodError || deckError || challengeError;
  if (error) {
    return (
      <View style={styles.container} testID="my-workouts-screen">
        <ModalHeader title="MY COMPLETED WORKOUTS" onBack={onClose} backTestID="close-my-workouts" />
        <BackendErrorNotice message={error} />
      </View>
    );
  }

  const wodRows: Row[] = completedWorkouts
    .map((w): Row => ({
      key: `wod-${w.dayKey}`,
      timestamp: w.completedAt,
      title: w.workoutTitle,
      hasResults: !!formatLogSummary(w.log),
      isPb: w.isPb,
      edited: w.editedAt != null,
      source: {
        kind: 'wod',
        dayKey: w.dayKey,
        title: w.workoutTitle,
        timestamp: w.completedAt,
        log: w.log,
        isPb: w.isPb,
        edited: w.editedAt != null,
        onRemove: () => deleteWodCompletion(w.dayKey),
      },
    }))
    .sort((a, b) => b.timestamp - a.timestamp);

  const deckRows: Row[] = Object.entries(deckCompletedAt)
    .map(([cardId, ts]): Row => {
      const card = DECK_CARDS.find((c) => c.id === cardId);
      // Item 8 -- the card's own rank+suit (or JOKER) stays in the name,
      // exactly the way THE DECK itself already labels this card.
      const title = card ? `${deckCardLabel(card)} · ${card.title}` : cardId;
      const log = getDeckLog(cardId);
      return {
        key: `deck-${cardId}`,
        timestamp: ts,
        title,
        hasResults: !!formatLogSummary(log),
        isPb: !!pbCardIds[cardId],
        edited: !!editedCardIds[cardId],
        source: {
          kind: 'deck',
          cardId,
          title,
          timestamp: ts,
          log,
          isPb: !!pbCardIds[cardId],
          edited: !!editedCardIds[cardId],
          onRemove: () => deleteDeckCompletion(cardId),
        },
      };
    })
    .sort((a, b) => b.timestamp - a.timestamp);

  const cowRows: Row[] = challengeEntries
    .filter((e) => e.author === displayName)
    .map((e): Row => ({
      key: `cow-${e.id}`,
      timestamp: e.createdAt,
      title: e.challengeTitle,
      hasResults: hasAnyChallengeResult(e),
      isPb: e.isPb,
      edited: e.editedAt != null,
      source: {
        kind: 'cow',
        title: e.challengeTitle,
        timestamp: e.createdAt,
        time: e.time,
        rounds: e.rounds,
        reps: e.reps,
        kettlebell: e.kettlebell,
        isPb: e.isPb,
        edited: e.editedAt != null,
        onRemove: () => deleteChallengeEntry(e.id),
      },
    }))
    .sort((a, b) => b.timestamp - a.timestamp);

  const sections: Record<SectionKind, Row[]> = { WOD: wodRows, COW: cowRows, DECK: deckRows };

  return (
    <View style={styles.container} testID="my-workouts-screen">
      <ModalHeader title="MY COMPLETED WORKOUTS" onBack={onClose} backTestID="close-my-workouts" />

      <ScrollView contentContainerStyle={styles.list}>
        {SECTION_ORDER.map((kind) => {
          const rows = sections[kind];
          const open = openSections[kind];
          const sectionKey = kind.toLowerCase();
          return (
            <View key={kind} style={styles.section}>
              {/* Item 4 -- a header showing the real count, tappable to
                  open/close that one section. */}
              <AppPressable
                style={styles.sectionHeader}
                onPress={() => setOpenSections((prev) => ({ ...prev, [kind]: !prev[kind] }))}
                testID={`my-workouts-section-${sectionKey}`}
              >
                <Text style={styles.sectionHeaderText}>
                  {SECTION_LABELS[kind]} · {rows.length}
                </Text>
                <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
              </AppPressable>

              {open &&
                (rows.length === 0 ? (
                  <View style={styles.emptyState} testID={`my-workouts-empty-${sectionKey}`}>
                    <Text style={styles.emptyText}>{EMPTY_TEXT[kind]}</Text>
                  </View>
                ) : (
                  rows.map((row) => (
                    <AppPressable
                      key={row.key}
                      style={styles.card}
                      onPress={() => setPanelSource(row.source)}
                      testID={`my-workout-${row.key}`}
                    >
                      <View style={styles.cardTopRow}>
                        <Text style={styles.date}>{formatHistoryDate(row.timestamp)}</Text>
                        <View style={styles.cardTopRowRight}>
                          {/* Round 44 -- no popup, no card: the tag itself
                              is the celebration. */}
                          {row.isPb && (
                            <View style={styles.pbTag} testID={`my-workout-pb-${row.key}`}>
                              <Text style={styles.pbTagText}>PB</Text>
                            </View>
                          )}
                          {row.edited && (
                            <Text style={styles.editedTag} testID={`my-workout-edited-${row.key}`}>
                              EDITED
                            </Text>
                          )}
                          {/* Item 5 -- a small mark, nothing else, when
                              results were logged; no mark at all
                              otherwise (item 13). */}
                          {row.hasResults && (
                            <Ionicons
                              name="checkmark-circle"
                              size={16}
                              color={colors.green}
                              testID={`my-workout-results-mark-${row.key}`}
                            />
                          )}
                        </View>
                      </View>
                      <Text style={styles.title}>{row.title}</Text>
                    </AppPressable>
                  ))
                ))}
            </View>
          );
        })}
      </ScrollView>

      <MyCompletedWorkoutDetailPanel source={panelSource} onClose={() => setPanelSource(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  // No paddingTop here -- ScreenOverlay's own fill (topBasePadding={60})
  // provides it as a single additive source with the real top inset. See
  // AGENTS.md's "Web safe-area insets always report zero" writeup.
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  list: {
    paddingHorizontal: 20,
    paddingBottom: 32,
  },
  section: {
    marginBottom: 8,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairline,
  },
  sectionHeaderText: {
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 15,
    letterSpacing: 1,
  },
  emptyState: {
    paddingVertical: 18,
  },
  emptyText: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 20,
  },
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    padding: 16,
    marginTop: 12,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  cardTopRowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  date: {
    color: colors.green,
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 1,
  },
  // Round 44 -- no popup, no card: the tag is the celebration.
  pbTag: {
    backgroundColor: colors.gold,
    borderRadius: 20,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  pbTagText: {
    color: colors.text,
    fontFamily: fonts.labelBold,
    fontSize: 10,
    letterSpacing: 0.8,
  },
  // EDIT EVERYTHING ROUND, item 3 -- a small "Edited" label, same muted
  // treatment the COW leaderboard's own editedTag already uses.
  editedTag: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 10,
    letterSpacing: 0.5,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 24,
    letterSpacing: 0.5,
  },
});

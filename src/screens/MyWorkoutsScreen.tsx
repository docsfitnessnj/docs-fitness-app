import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppPressable } from '../components/AppPressable';
import { AttemptThumbnail } from '../components/AttemptThumbnail';
import { MentionText } from '../components/MentionText';
import { ModalHeader } from '../components/ModalHeader';
import { BackendErrorNotice } from '../components/BackendErrorNotice';
import { MyCompletedWorkoutDetailPanel, PanelSource } from '../components/MyCompletedWorkoutDetailPanel';
import { useChallenge } from '../context/ChallengeContext';
import { useDeckProgress } from '../context/DeckProgressContext';
import { useDisplayName } from '../context/ProfileContext';
import { Attempt, formatLogSummary, hasLoggedResults, useWorkoutLog } from '../context/WorkoutLogContext';
import { DECK_CARDS, deckCardLabel } from '../data/deckCards';
import { hasAnyChallengeResult } from '../lib/challengeResultsLine';
import { formatHistoryDate } from '../lib/historyDateFormat';
import { useRowsToDraw } from '../lib/afterPaint';
import { formatWeek } from '../lib/workoutWeek';
import { colors, fonts } from '../theme';

type Props = {
  visible: boolean;
  onClose: () => void;
};

type SectionKind = 'WOD' | 'COW' | 'DECK';

// One line of the list: a workout, card or COW, with every time it was done.
type Group = {
  key: string;
  title: string;
  rows: Row[];
};

type Row = {
  key: string;
  timestamp: number;
  // The Monday it belongs to. COWs do not show one.
  week?: number;
  title: string;
  // Only set where a workout can have several attempts.
  log?: Attempt['log'];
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

// How many attempts at one workout show before SHOW ALL.
const FIRST_ATTEMPTS = 3;

// Keeps newest first, both the groups and the attempts inside each.
function groupRows(rows: Row[], keyOf: (row: Row) => string): Group[] {
  const groups = new Map<string, Group>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group) group.rows.push(row);
    else groups.set(key, { key, title: row.title, rows: [row] });
  }
  return [...groups.values()];
}

// The date, then the PB and EDITED tags and a small check when anything was
// logged; nothing at all otherwise.
function DateLine({ row }: { row: Row }) {
  return (
    <View style={styles.cardTopRow}>
      <View style={styles.dates}>
        <Text style={styles.date}>{formatHistoryDate(row.timestamp)}</Text>
        {row.week != null && (
          <Text style={styles.week} testID={`my-workout-week-${row.source.id}`}>
            {formatWeek(row.week)}
          </Text>
        )}
      </View>
      <View style={styles.cardTopRowRight}>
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
  );
}

// One attempt inside a workout done more than once.
function AttemptLine({ row, onPress }: { row: Row; onPress: () => void }) {
  const notes = row.log?.notes.trim();
  const results = row.log && formatLogSummary(row.log);
  return (
    <AppPressable style={styles.attempt} onPress={onPress} testID={`my-workout-attempt-${row.source.id}`}>
      <DateLine row={row} />
      <View style={styles.attemptBody}>
        <View style={styles.attemptText}>
          {!!results && <Text style={styles.attemptResults}>{results}</Text>}
          {!!notes && (
            <Text style={styles.attemptNotes} numberOfLines={3}>
              <MentionText text={notes} />
            </Text>
          )}
        </View>
        {row.log?.media && <AttemptThumbnail media={row.log.media} size={56} testID="attempt-media" />}
      </View>
    </AppPressable>
  );
}

// An open section's workouts. A screenful comes with the tap, the rest follow.
function GroupList({ groups, onOpen }: { groups: Group[]; onOpen: (attemptId: string) => void }) {
  const count = useRowsToDraw(groups.length, 6);
  const [allShown, setAllShown] = useState<Record<string, boolean>>({});
  return (
    <>
      {groups.slice(0, count).map((group) =>
        group.rows.length === 1 ? (
          <AppPressable
            key={group.key}
            style={styles.card}
            onPress={() => onOpen(group.rows[0].source.id)}
            testID={`my-workout-${group.rows[0].key}`}
          >
            <DateLine row={group.rows[0]} />
            <Text style={styles.title}>{group.title}</Text>
          </AppPressable>
        ) : (
          <View key={group.key} style={styles.card} testID={`my-workout-group-${group.rows[0].key}`}>
            <Text style={styles.title}>{group.title}</Text>
            <Text style={styles.attemptCount}>DONE {group.rows.length} TIMES</Text>
            {(allShown[group.key] ? group.rows : group.rows.slice(0, FIRST_ATTEMPTS)).map((row) => (
              <AttemptLine key={row.source.id} row={row} onPress={() => onOpen(row.source.id)} />
            ))}
            {group.rows.length > FIRST_ATTEMPTS && !allShown[group.key] && (
              <AppPressable
                style={styles.showAll}
                onPress={() => setAllShown((prev) => ({ ...prev, [group.key]: true }))}
                testID={`my-workout-show-all-${group.rows[0].key}`}
              >
                <Text style={styles.showAllText}>SHOW ALL {group.rows.length}</Text>
              </AppPressable>
            )}
          </View>
        )
      )}
    </>
  );
}

export function MyWorkoutsScreen({ visible, onClose }: Props) {
  const { completedWorkouts, weeklyWorkoutCount, deleteAttempt: deleteWod, error: wodError } = useWorkoutLog();
  const { attempts: deckAttempts, deleteAttempt: deleteDeckAttempt, error: deckError } = useDeckProgress();
  const { entries: challengeEntries, deleteEntry: deleteChallengeEntry, error: challengeError } = useChallenge();
  const displayName = useDisplayName();

  // Item 4 -- WODS starts open, the other two start closed.
  const [openSections, setOpenSections] = useState<Record<SectionKind, boolean>>({ WOD: true, COW: false, DECK: false });
  // By id, so the open panel follows its own attempt through an edit.
  const [panelId, setPanelId] = useState<string | null>(null);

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

  const attemptRow = (kind: 'wod' | 'deck', attempt: Attempt, title: string, onRemove: () => void): Row => ({
    key: `${kind}-${attempt.key}`,
    timestamp: attempt.completedAt,
    week: attempt.week,
    title,
    log: attempt.log,
    hasResults: hasLoggedResults(attempt.log),
    isPb: attempt.isPb,
    edited: attempt.edited,
    source: { kind, id: attempt.id, attempt, title, timestamp: attempt.completedAt, isPb: attempt.isPb, edited: attempt.edited, onRemove },
  });

  const wodRows = completedWorkouts.map((w) => attemptRow('wod', w, w.workoutTitle, () => deleteWod(w.id)));

  const deckRows = deckAttempts.map((a) => {
    const card = DECK_CARDS.find((c) => c.id === a.key);
    // Item 8 -- the card's own rank+suit (or JOKER) stays in the name,
    // exactly the way THE DECK itself already labels this card.
    return attemptRow('deck', a, card ? `${deckCardLabel(card)} · ${card.title}` : a.key, () => deleteDeckAttempt(a.id));
  });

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
        id: e.id,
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

  // The same workout is one entry however often it was done. A WOD is known by
  // its name, since a weekday slot holds a different one every week.
  const sections: Record<SectionKind, Group[]> = {
    WOD: groupRows(wodRows, (r) => r.title.trim().toLowerCase() || r.key),
    COW: cowRows.map((r) => ({ key: r.key, title: r.title, rows: [r] })),
    DECK: groupRows(deckRows, (r) => r.key),
  };
  // WODs count once per week they were done, the same as every other total.
  // Two names logged in one slot in one week are still two workouts here.
  const counts: Record<SectionKind, number> = {
    WOD: Math.max(weeklyWorkoutCount, sections.WOD.length),
    COW: sections.COW.length,
    DECK: sections.DECK.length,
  };
  const panelSource = [...wodRows, ...cowRows, ...deckRows].find((r) => r.source.id === panelId)?.source ?? null;

  return (
    <View style={styles.container} testID="my-workouts-screen">
      <ModalHeader title="MY COMPLETED WORKOUTS" onBack={onClose} backTestID="close-my-workouts" />

      <ScrollView contentContainerStyle={styles.list}>
        {SECTION_ORDER.map((kind) => {
          const groups = sections[kind];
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
                  {SECTION_LABELS[kind]} · {counts[kind]}
                </Text>
                <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
              </AppPressable>

              {open &&
                (groups.length === 0 ? (
                  <View style={styles.emptyState} testID={`my-workouts-empty-${sectionKey}`}>
                    <Text style={styles.emptyText}>{EMPTY_TEXT[kind]}</Text>
                  </View>
                ) : (
                  <GroupList groups={groups} onOpen={setPanelId} />
                ))}
            </View>
          );
        })}
      </ScrollView>

      <MyCompletedWorkoutDetailPanel source={panelSource} onClose={() => setPanelId(null)} />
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
  dates: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    gap: 8,
  },
  week: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    letterSpacing: 0.8,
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
  attemptCount: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 1,
    marginTop: 2,
  },
  attempt: {
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
    marginTop: 12,
    paddingTop: 12,
  },
  attemptBody: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 2,
  },
  attemptText: {
    flex: 1,
  },
  attemptResults: {
    color: colors.text,
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
    lineHeight: 21,
  },
  attemptNotes: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 21,
  },
  showAll: {
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
    marginTop: 12,
    paddingTop: 14,
    alignItems: 'center',
  },
  showAllText: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 1,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 24,
    letterSpacing: 0.5,
  },
});

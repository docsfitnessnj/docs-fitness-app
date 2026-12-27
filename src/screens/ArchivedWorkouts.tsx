import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppPressable } from '../components/AppPressable';
import { ModalHeader } from '../components/ModalHeader';
import { WorkoutVideoBreakdown } from '../components/WorkoutVideoBreakdown';
import { ContentWorkout, SCORING_TYPE_LABELS } from '../context/ContentLibraryContext';
import { movementAlreadyNumbered, shouldNumberMovements } from '../data/content';
import { ARCHIVED_WORKOUTS } from '../data/contentLibrarySeed';
import { useRowsToDraw } from '../lib/afterPaint';
import { colors, fonts } from '../theme';

const plain = (text: string) => text.toLowerCase().replace(/[‘’]/g, "'").trim();
const byName = (a: ContentWorkout, b: ContentWorkout) => a.name.localeCompare(b.name);
const WODS = ARCHIVED_WORKOUTS.filter((w) => w.type === 'wod').sort(byName);
const COWS = ARCHIVED_WORKOUTS.filter((w) => w.type === 'cow').sort(byName);

// The ARCHIVE section of the Content Library: closed until tapped, searchable
// by name, and read only.
export function ArchiveSection({ onOpen }: { onOpen: (workout: ContentWorkout) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.section} testID="content-archive">
      <AppPressable
        style={styles.header}
        onPress={() => setOpen((v) => !v)}
        accessibilityState={{ expanded: open }}
        testID="content-archive-toggle"
      >
        <View style={styles.fill}>
          <Text style={styles.title}>ARCHIVE</Text>
          <Text style={styles.line}>Older workouts, kept for reference.</Text>
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
      </AppPressable>
      {open && <ArchiveList onOpen={onOpen} />}
    </View>
  );
}

function ArchiveList({ onOpen }: { onOpen: (workout: ContentWorkout) => void }) {
  const [query, setQuery] = useState('');
  const needle = plain(query);
  const { wods, cows } = useMemo(() => {
    const found = (list: ContentWorkout[]) => (needle ? list.filter((w) => plain(w.name).includes(needle)) : list);
    return { wods: found(WODS), cows: found(COWS) };
  }, [needle]);
  const drawn = useRowsToDraw(wods.length, 12, 20);

  const group = (title: string, list: ContentWorkout[], shown: ContentWorkout[]) =>
    list.length > 0 && (
      <View testID={`content-archive-${title.toLowerCase()}`}>
        <Text style={styles.groupTitle}>
          {title} · {list.length}
        </Text>
        {shown.map((w) => (
          <AppPressable key={w.id} style={styles.row} onPress={() => onOpen(w)} testID={`content-archived-${w.id}`}>
            <View style={styles.fill}>
              <Text style={styles.name}>{w.name}</Text>
              {!!w.format && <Text style={styles.format}>{w.format}</Text>}
            </View>
            <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
          </AppPressable>
        ))}
      </View>
    );

  return (
    <View style={styles.body}>
      <TextInput
        style={styles.search}
        value={query}
        onChangeText={setQuery}
        placeholder="Search by workout name"
        placeholderTextColor={colors.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        aria-label="Search the archive by workout name"
        testID="content-archive-search"
      />
      {/* COWs first: there are only a few, and they would be lost under the WODs. */}
      {group('COWS', cows, cows)}
      {group('WODS', wods, wods.slice(0, drawn))}
      {wods.length + cows.length === 0 && <Text style={styles.none}>No archived workout has that name.</Text>}
    </View>
  );
}

function Block({ title, children }: { title: string; children?: string | null }) {
  if (!children?.trim()) return null;
  return (
    <>
      <Text style={styles.heading}>{title}</Text>
      <Text style={styles.text}>{children.trim()}</Text>
    </>
  );
}

// One archived workout. Nothing here can be changed or scheduled.
export function ArchivedWorkoutScreen({ workout, onBack }: { workout: ContentWorkout; onBack: () => void }) {
  const numbered = shouldNumberMovements(workout.format, workout.numberedList ?? null);
  const bells = [
    workout.kettlebellsDudes && `Dudes: ${Object.values(workout.kettlebellsDudes).join(' / ')}`,
    workout.kettlebellsFemales && `Girls: ${Object.values(workout.kettlebellsFemales).join(' / ')}`,
  ];
  const howToScore = [workout.catchIntro, ...(workout.catchPenalties ?? []), workout.catchFollowUp];
  return (
    <View style={styles.screen} testID="content-archived-workout">
      <ModalHeader title="ARCHIVED WORKOUT" onBack={onBack} backTestID="content-archived-back" />
      <ScrollView contentContainerStyle={styles.screenBody} showsVerticalScrollIndicator={false}>
        <Text style={styles.kind}>
          {workout.type === 'cow' ? 'COW' : 'WOD'}
          {workout.type === 'cow' && workout.scoringType ? ` · ${SCORING_TYPE_LABELS[workout.scoringType]}` : ''}
        </Text>
        <Text style={styles.workoutTitle} testID="content-archived-name">
          {workout.name}
        </Text>
        <WorkoutVideoBreakdown videoUrl={workout.videoUrl || undefined} name={workout.name} testID="content-archived-video" />
        {!!workout.format && <Text style={styles.workoutFormat}>{workout.format}</Text>}
        {workout.movements.map((move, i) => (
          <View key={i} style={styles.move}>
            {movementAlreadyNumbered(move) ? null : <Text style={styles.text}>{numbered ? `${i + 1}.` : '·'}</Text>}
            <Text style={[styles.text, styles.fill]}>{move}</Text>
          </View>
        ))}
        <Block title="DESCRIPTION">{workout.formatDescription}</Block>
        <Block title="WORKOUT">{workout.theWork}</Block>
        <Block title="KETTLEBELLS">{bells.filter(Boolean).join('\n')}</Block>
        <Block title="HOW TO SCORE">{howToScore.filter(Boolean).join('\n')}</Block>
        <Block title="FINISH NOTE">{workout.finishNote}</Block>
        <Block title="NOTES">{workout.notes}</Block>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  section: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 12,
    marginTop: 28,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 20,
    letterSpacing: 0.5,
  },
  line: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
    marginTop: 2,
  },
  body: {
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
    padding: 14,
  },
  search: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 16,
  },
  groupTitle: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 1,
    marginTop: 18,
    marginBottom: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: colors.background,
  },
  name: {
    color: colors.text,
    fontFamily: fonts.bodySemiBold,
    fontSize: 14,
  },
  format: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 12,
    marginTop: 2,
  },
  none: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
    marginTop: 16,
  },
  screen: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.background,
  },
  screenBody: {
    paddingHorizontal: 20,
    paddingBottom: 48,
  },
  kind: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 1,
  },
  workoutTitle: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 30,
    letterSpacing: 0.5,
    marginBottom: 12,
  },
  workoutFormat: {
    color: colors.text,
    fontFamily: fonts.bodyBold,
    fontSize: 16,
    marginTop: 16,
    marginBottom: 6,
  },
  move: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 4,
  },
  heading: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 1,
    marginTop: 20,
    marginBottom: 6,
  },
  text: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 22,
  },
});

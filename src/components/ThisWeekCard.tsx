import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppPressable } from './AppPressable';
import { ThisWeekLockedPopup } from './ThisWeekLockedPopup';
import { useAuth } from '../context/AuthContext';
import { useChallenge, useCurrentChallenge } from '../context/ChallengeContext';
import { useMembership } from '../context/MembershipContext';
import { useScheduledContent } from '../context/ScheduledContentContext';
import { useWorkoutLog } from '../context/WorkoutLogContext';
import { getWeekStart, isDayWodUnlocked, isSameDay, WEEKDAY_WODS, WeekDay } from '../data/content';
import { navigateToTab } from '../lib/navigationRef';
import { useIsDesktop } from '../lib/responsive';
import { useWeekdayWod } from '../lib/weekendContent';
import { colors, fonts } from '../theme';

// ONLINE MEMBER JOURNEY ROUND: THIS WEEK CARD. Replaces the in-person class
// sign-up card for every online tier (see CommunityScreen's own
// showThisWeekCard/showClassCard formulas) with the week's real five
// rows -- Monday/Tuesday/Thursday/Friday real WODs, Wednesday the one
// Challenge of the Week -- so an online member opens the app and knows
// exactly what to do today, without needing to tap into YOUR WORKOUTS or
// the COW room first.
//
// Deliberately NOT built on getCurrentWeek() (today's literal local
// calendar week) -- the brief's own WEEKENDS section requires the card to
// keep showing "the week just finished" through Saturday/Sunday and then
// jump straight to the NEW week the instant the real Sunday 6pm ET release
// fires (see ScheduledContentContext's own `currentWeek`, "the latest week
// whose release_at has already passed"). In the one narrow window right
// after a Sunday release but before local midnight, getCurrentWeek()'s own
// Monday-anchored calendar week would still be the OLD week (Sunday is
// still part of it) -- building this card's own five dates directly off
// `scheduledCurrentWeek.weekStartDate` instead sidesteps that entirely.
// Every ordinary day, the two agree exactly (the released week's own
// Monday IS this calendar week's Monday), so this is never a second,
// competing schedule -- just the one real release engine's own Monday,
// read directly rather than re-derived from "today." Falls back to the
// device's own real calendar-week Monday only when no scheduled week has
// ever been released at all (a fresh install, or the scheduled system
// simply unused) -- at that point useWeekdayWod's own existing
// local-Content-Library-override / legacy-WEEKDAY_WODS fallback chain
// takes over exactly as DOC'S WORKOUT OF THE DAY already relies on, so the
// two can never disagree about what a given weekday's WOD actually is.

const WEEKDAY_FULL_LABELS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'];

function buildWeekday(monday: Date, offset: number, today: Date): WeekDay {
  const date = new Date(monday);
  date.setDate(date.getDate() + offset);
  return {
    date,
    label: ['MON', 'TUE', 'WED', 'THU', 'FRI'][offset],
    dateNumber: date.getDate(),
    isToday: isSameDay(date, today),
    isRestDay: false,
    wod: WEEKDAY_WODS[offset],
    weekendKind: undefined,
  };
}

type RowDescriptor = {
  key: string;
  dayLabel: string;
  isToday: boolean;
  name: string | undefined;
  completed: boolean;
  locked: boolean;
  gold: boolean;
  lockedLine: string;
  lockedBody: string;
  onPress: () => void;
};

function WeekRow({ row, onOpenLockedPopup }: { row: RowDescriptor; onOpenLockedPopup: (line: string, body: string) => void }) {
  const isDesktop = useIsDesktop();
  const hasContent = !!row.name;

  // "If a day has no workout loaded, the row shows the day name muted and
  // is inert" -- a single plain line, no today/lock/check treatment of any
  // kind, per the brief's own literal wording.
  if (!hasContent) {
    return (
      <View style={styles.row} testID={`this-week-row-${row.key}`}>
        <Text style={[styles.rowName, { color: colors.textMuted }]} numberOfLines={1}>
          {row.dayLabel}
        </Text>
      </View>
    );
  }

  const accentColor = row.gold || row.isToday ? colors.gold : colors.textMuted;

  return (
    <AppPressable
      style={[styles.row, row.isToday && styles.rowToday]}
      onPress={() => (row.locked ? onOpenLockedPopup(row.lockedLine, row.lockedBody) : row.onPress())}
      testID={`this-week-row-${row.key}`}
    >
      <View style={styles.rowLeft}>
        <Text style={[styles.rowDayLabel, { color: accentColor }]}>{row.isToday ? "TODAY'S WORKOUT" : row.dayLabel}</Text>
        <Text
          style={[styles.rowName, isDesktop && styles.rowNameDesktop, { color: row.gold ? colors.gold : colors.text }]}
          numberOfLines={1}
        >
          {row.name}
        </Text>
      </View>
      {row.locked ? (
        <Ionicons name="lock-closed" size={18} color={colors.textMuted} testID={`this-week-row-${row.key}-lock`} />
      ) : row.completed ? (
        <Ionicons
          name="checkmark-circle"
          size={20}
          color={colors.green}
          testID={`this-week-row-${row.key}-check`}
        />
      ) : null}
    </AppPressable>
  );
}

export function ThisWeekCard() {
  const { wodAccessLevel, cowsAccess } = useMembership();
  const { isCompleted } = useWorkoutLog();
  const { currentWeek: scheduledCurrentWeek } = useScheduledContent();
  const { entries } = useChallenge();
  const { user } = useAuth();
  const currentChallenge = useCurrentChallenge();
  const isDesktop = useIsDesktop();
  const [lockedPopup, setLockedPopup] = useState<{ line: string; body: string } | null>(null);

  const today = new Date();
  const monday = scheduledCurrentWeek ? new Date(scheduledCurrentWeek.weekStartDate) : getWeekStart(today);

  const mondayDay = buildWeekday(monday, 0, today);
  const tuesdayDay = buildWeekday(monday, 1, today);
  const wednesdayDay = buildWeekday(monday, 2, today);
  const thursdayDay = buildWeekday(monday, 3, today);
  const fridayDay = buildWeekday(monday, 4, today);

  // Hooks called unconditionally, in a fixed order, every render -- Mon/
  // Tue/Thu/Fri only (Wednesday's own row is driven by the Challenge of the
  // Week data below, never a WOD).
  const mondayWod = useWeekdayWod(mondayDay);
  const tuesdayWod = useWeekdayWod(tuesdayDay);
  const thursdayWod = useWeekdayWod(thursdayDay);
  const fridayWod = useWeekdayWod(fridayDay);

  // "A posted score for the COW" -- the same real entries ChallengeContext
  // already feeds the leaderboard/MY COMPLETED WORKOUTS from, matched on
  // the signed-in member's real user id (never a display name two members
  // could share, same convention Round 34 already established) against the
  // currently-live challenge's own title.
  const cowCompleted =
    !!currentChallenge.sourceId && entries.some((e) => e.userId === user?.id && e.challengeTitle === currentChallenge.title);

  const rows: RowDescriptor[] = [
    {
      key: 'mon',
      dayLabel: WEEKDAY_FULL_LABELS[0],
      isToday: mondayDay.isToday,
      name: mondayWod?.title,
      completed: mondayWod ? isCompleted('mon') : false,
      locked: !isDayWodUnlocked(mondayDay, wodAccessLevel),
      gold: false,
      lockedLine: `${WEEKDAY_FULL_LABELS[0]} · ${mondayWod?.title ?? ''}`,
      lockedBody: "Every workout, every week, plus the COW, the Deck of WODs, and Doc's Stories.",
      onPress: () => navigateToTab('DocsWods', { jumpToDate: mondayDay.date.getTime() }),
    },
    {
      key: 'tue',
      dayLabel: WEEKDAY_FULL_LABELS[1],
      isToday: tuesdayDay.isToday,
      name: tuesdayWod?.title,
      completed: tuesdayWod ? isCompleted('tue') : false,
      locked: !isDayWodUnlocked(tuesdayDay, wodAccessLevel),
      gold: false,
      lockedLine: `${WEEKDAY_FULL_LABELS[1]} · ${tuesdayWod?.title ?? ''}`,
      lockedBody: "Every workout, every week, plus the COW, the Deck of WODs, and Doc's Stories.",
      onPress: () => navigateToTab('DocsWods', { jumpToDate: tuesdayDay.date.getTime() }),
    },
    {
      key: 'wed',
      dayLabel: WEEKDAY_FULL_LABELS[2],
      isToday: wednesdayDay.isToday,
      name: currentChallenge.sourceId ? currentChallenge.title : undefined,
      completed: cowCompleted,
      locked: !cowsAccess,
      gold: true,
      lockedLine: "WEDNESDAY · DOC'S COW",
      lockedBody: 'One challenge. One leaderboard. Every week.',
      onPress: () => navigateToTab('DocsCows'),
    },
    {
      key: 'thu',
      dayLabel: WEEKDAY_FULL_LABELS[3],
      isToday: thursdayDay.isToday,
      name: thursdayWod?.title,
      completed: thursdayWod ? isCompleted('thu') : false,
      locked: !isDayWodUnlocked(thursdayDay, wodAccessLevel),
      gold: false,
      lockedLine: `${WEEKDAY_FULL_LABELS[3]} · ${thursdayWod?.title ?? ''}`,
      lockedBody: "Every workout, every week, plus the COW, the Deck of WODs, and Doc's Stories.",
      onPress: () => navigateToTab('DocsWods', { jumpToDate: thursdayDay.date.getTime() }),
    },
    {
      key: 'fri',
      dayLabel: WEEKDAY_FULL_LABELS[4],
      isToday: fridayDay.isToday,
      name: fridayWod?.title,
      completed: fridayWod ? isCompleted('fri') : false,
      locked: !isDayWodUnlocked(fridayDay, wodAccessLevel),
      gold: false,
      lockedLine: `${WEEKDAY_FULL_LABELS[4]} · ${fridayWod?.title ?? ''}`,
      lockedBody: "Every workout, every week, plus the COW, the Deck of WODs, and Doc's Stories.",
      onPress: () => navigateToTab('DocsWods', { jumpToDate: fridayDay.date.getTime() }),
    },
  ];

  return (
    <View style={styles.card} testID="this-week-card">
      <Text style={[styles.cardHeading, isDesktop && styles.cardHeadingDesktop]}>THIS WEEK</Text>
      {rows.map((row, index) => (
        <React.Fragment key={row.key}>
          <WeekRow row={row} onOpenLockedPopup={(line, body) => setLockedPopup({ line, body })} />
          {index < rows.length - 1 && <View style={styles.rowDivider} />}
        </React.Fragment>
      ))}
      <ThisWeekLockedPopup
        visible={!!lockedPopup}
        line={lockedPopup?.line ?? ''}
        body={lockedPopup?.body ?? ''}
        onClose={() => setLockedPopup(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    padding: 18,
    marginBottom: 18,
  },
  cardHeading: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 22,
    letterSpacing: 0.5,
    marginBottom: 10,
  },
  cardHeadingDesktop: {
    fontSize: 26,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 11,
  },
  rowToday: {
    backgroundColor: colors.background,
    borderLeftWidth: 3,
    borderLeftColor: colors.gold,
    paddingLeft: 8,
    borderRadius: 6,
  },
  rowDivider: {
    height: 1,
    backgroundColor: colors.hairline,
  },
  rowLeft: {
    flex: 1,
    marginRight: 10,
  },
  rowDayLabel: {
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    letterSpacing: 1,
    marginBottom: 2,
  },
  rowName: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  rowNameDesktop: {
    fontSize: 17,
  },
});

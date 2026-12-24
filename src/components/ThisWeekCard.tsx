import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppPressable } from './AppPressable';
import { ThisWeekLockedPopup } from './ThisWeekLockedPopup';
import { useAuth } from '../context/AuthContext';
import { useChallenge, useCurrentChallenge } from '../context/ChallengeContext';
import { useMembership } from '../context/MembershipContext';
import { useScheduledContent } from '../context/ScheduledContentContext';
import { useWorkoutLog } from '../context/WorkoutLogContext';
import { getWeekStart, isDayWodUnlocked, isSameDay, WeekdayKey, WEEKDAY_WODS, WeekDay } from '../data/content';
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
  key: WeekdayKey;
  dayLabel: string;
  isToday: boolean;
  name: string | undefined;
  completed: boolean;
  locked: boolean;
  gold: boolean;
  lockedLine: string;
  lockedBody: string;
};

function WeekRow({
  row,
  highlighted,
  rowRef,
  onPress,
}: {
  row: RowDescriptor;
  highlighted: boolean;
  rowRef: (node: View | null) => void;
  onPress: () => void;
}) {
  const isDesktop = useIsDesktop();
  const hasContent = !!row.name;

  // "If a day has no workout loaded, the row shows the day name muted and
  // is inert" -- a single plain line, no highlight/lock/check treatment of
  // any kind, per the brief's own literal wording.
  if (!hasContent) {
    return (
      <View ref={rowRef} style={styles.row} testID={`this-week-row-${row.key}`}>
        <Text style={[styles.rowName, { color: colors.textMuted }]} numberOfLines={1}>
          {row.dayLabel}
        </Text>
      </View>
    );
  }

  // CHECKPOINT 6 TUNE UP 2, item 2b: the shaded-background/gold-left-bar/
  // gold-text treatment this used to reserve for real calendar "today"
  // now follows whichever day is actually highlighted (driven by the date
  // strip, defaulting to today when nothing else is selected) -- "today"
  // returns to its normal look the instant a different day is highlighted
  // instead. The "TODAY'S WORKOUT" wording itself stays tied to the real
  // calendar day regardless of which row is highlighted, since it's a
  // statement of fact ("this is today"), not a selection indicator.
  const accentColor = row.gold || highlighted ? colors.gold : colors.textMuted;

  return (
    <AppPressable
      ref={rowRef}
      style={[styles.row, highlighted && styles.rowToday]}
      onPress={onPress}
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

type Props = {
  // CHECKPOINT 6 TUNE UP 2: which row currently shows the highlight -- the
  // date strip above this card drives it, defaulting to today's own key
  // when nothing else has been explicitly selected yet.
  highlightedKey?: WeekdayKey;
  // Tapping an unlocked row opens that day's workout/COW detail -- the
  // caller (CommunityScreen or DocsWodsScreen) owns what "opens" means,
  // since the two screens reach it through the same shared module-ref
  // (see weekDayDetail.ts) but render their own detail view around it.
  onOpenDay: (key: WeekdayKey) => void;
};

// Lets the calendar above the card do exactly what tapping a row does.
export type ThisWeekCardHandle = { pressRow: (key: WeekdayKey) => void };

export const ThisWeekCard = React.forwardRef<ThisWeekCardHandle, Props>(function ThisWeekCard(
  { highlightedKey, onOpenDay },
  ref
) {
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
      completed: mondayWod ? isCompleted('mon', mondayDay.date) : false,
      locked: !isDayWodUnlocked(mondayDay, wodAccessLevel),
      gold: false,
      lockedLine: `${WEEKDAY_FULL_LABELS[0]} · ${mondayWod?.title ?? ''}`,
      lockedBody: "Every workout, every week, plus the COW, the Deck of WODs, and Doc's Stories.",
    },
    {
      key: 'tue',
      dayLabel: WEEKDAY_FULL_LABELS[1],
      isToday: tuesdayDay.isToday,
      name: tuesdayWod?.title,
      completed: tuesdayWod ? isCompleted('tue', tuesdayDay.date) : false,
      locked: !isDayWodUnlocked(tuesdayDay, wodAccessLevel),
      gold: false,
      lockedLine: `${WEEKDAY_FULL_LABELS[1]} · ${tuesdayWod?.title ?? ''}`,
      lockedBody: "Every workout, every week, plus the COW, the Deck of WODs, and Doc's Stories.",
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
    },
    {
      key: 'thu',
      dayLabel: WEEKDAY_FULL_LABELS[3],
      isToday: thursdayDay.isToday,
      name: thursdayWod?.title,
      completed: thursdayWod ? isCompleted('thu', thursdayDay.date) : false,
      locked: !isDayWodUnlocked(thursdayDay, wodAccessLevel),
      gold: false,
      lockedLine: `${WEEKDAY_FULL_LABELS[3]} · ${thursdayWod?.title ?? ''}`,
      lockedBody: "Every workout, every week, plus the COW, the Deck of WODs, and Doc's Stories.",
    },
    {
      key: 'fri',
      dayLabel: WEEKDAY_FULL_LABELS[4],
      isToday: fridayDay.isToday,
      name: fridayWod?.title,
      completed: fridayWod ? isCompleted('fri', fridayDay.date) : false,
      locked: !isDayWodUnlocked(fridayDay, wodAccessLevel),
      gold: false,
      lockedLine: `${WEEKDAY_FULL_LABELS[4]} · ${fridayWod?.title ?? ''}`,
      lockedBody: "Every workout, every week, plus the COW, the Deck of WODs, and Doc's Stories.",
    },
  ];

  const pressRow = (row: RowDescriptor) => {
    if (row.locked) setLockedPopup({ line: row.lockedLine, body: row.lockedBody });
    else onOpenDay(row.key);
  };
  useImperativeHandle(ref, () => ({
    pressRow: (key) => {
      const row = rows.find((r) => r.key === key);
      if (row?.name) pressRow(row);
    },
  }));

  // Today's own key, used whenever the caller hasn't told us to highlight
  // anything more specific yet (the very first render, before the date
  // strip above has ever been touched).
  const todayKey = rows.find((r) => r.isToday)?.key;
  const effectiveHighlight = highlightedKey ?? todayKey;

  // CHECKPOINT 6 TUNE UP 2, item 2c: "if that row is not on screen, scroll
  // just enough to bring it into view" -- a plain DOM scrollIntoView on
  // the highlighted row's own ref, web-only (this app's real deployment
  // target), guarded so it's a complete no-op anywhere that API doesn't
  // exist. "block: nearest" is exactly "scroll just enough" -- it's a
  // no-op already if the row is already fully visible.
  const rowRefs = useRef<Partial<Record<WeekdayKey, any>>>({});
  useEffect(() => {
    if (!effectiveHighlight) return;
    const node = rowRefs.current[effectiveHighlight];
    if (node && typeof node.scrollIntoView === 'function') {
      node.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [effectiveHighlight]);

  return (
    <View style={styles.card} testID="this-week-card">
      <Text style={[styles.cardHeading, isDesktop && styles.cardHeadingDesktop]}>THIS WEEK</Text>
      {rows.map((row, index) => (
        <React.Fragment key={row.key}>
          <WeekRow
            row={row}
            highlighted={row.key === effectiveHighlight}
            rowRef={(node) => {
              rowRefs.current[row.key] = node;
            }}
            onPress={() => pressRow(row)}
          />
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
});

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

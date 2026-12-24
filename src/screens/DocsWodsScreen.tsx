import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { ScreenContainer } from '../components/ScreenContainer';
import { DateStrip } from '../components/DateStrip';
import { ScheduledReleaseCountdown } from '../components/ScheduledReleaseCountdown';
import { ThisWeekCard } from '../components/ThisWeekCard';
import { WeekDayDetail } from '../components/WeekDayDetail';
import { useMembership } from '../context/MembershipContext';
import { useScheduledContent } from '../context/ScheduledContentContext';
import { useWorkoutLog } from '../context/WorkoutLogContext';
import {
  getWeekFromMonday,
  isDayWodUnlocked,
  isSameDay,
  STEADY_STATE_SATURDAY_KEY,
  weekdayKeyForDate,
  WeekdayKey,
  WEEKDAY_KEYS,
} from '../data/content';
import { closeDocsWodsDay, openDocsWodsDay, parseWorkoutDay, useDocsWodsOpenDay } from '../lib/weekDayDetail';
import { isCowDayFor, releasedWeekMonday } from '../lib/weekendContent';
import { colors, fonts } from '../theme';

export default function DocsWodsScreen() {
  const { wodAccessLevel } = useMembership();
  const { writeError, clearWriteError, isCompleted } = useWorkoutLog();
  const openDayKey = useDocsWodsOpenDay();

  // FIX ROUND: follow the released scheduled week's own Monday, not the
  // literal calendar week -- see weekendContent.ts's own releasedWeekMonday
  // for the full reasoning. `scheduledLoading` is this context's own
  // first-load-only flag (never true again after its first resolve, see
  // ScheduledContentContext's own hasLoadedOnceRef) -- used below to hold
  // off consuming a jumpToDate param until the real released week (not
  // whatever fallback Monday rendered before it loaded) is actually known.
  const { currentWeek: scheduledCurrentWeek, loading: scheduledLoading } = useScheduledContent();
  const monday = releasedWeekMonday(scheduledCurrentWeek);
  const mondayTime = monday.getTime();
  const week = useMemo(() => getWeekFromMonday(monday), [mondayTime]);
  const todayIndex = week.findIndex((d) => d.isToday);
  const defaultIndex = todayIndex >= 0 && isDayWodUnlocked(week[todayIndex], wodAccessLevel) ? todayIndex : 0;

  const [selectedIndex, setSelectedIndex] = useState(defaultIndex);

  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const jumpToDate: number | undefined = route.params?.jumpToDate;

  // The released week's own Monday can change identity AFTER this screen
  // has already mounted -- not just from a real Sunday 6pm ET release
  // firing mid-session (nothing refetches scheduled_weeks spontaneously for
  // that), but every ordinary cold load too: App.tsx's own loading gate
  // does NOT wait on ScheduledContentContext (see ResponsiveShell), so this
  // screen's very first render can compute `monday` from the safe fallback
  // (today's literal calendar Monday) before the real released week has
  // resolved. Re-sync the selected day to the new week's own "today" the
  // moment that identity genuinely changes -- but only when there's no
  // jumpToDate pending, since the effect below owns re-targeting a pending
  // deep link once `week` is correct, and must not be raced against.
  const mondayRef = useRef(mondayTime);
  useEffect(() => {
    if (mondayRef.current === mondayTime) return;
    mondayRef.current = mondayTime;
    if (jumpToDate != null) return;
    const idx = week.findIndex((d) => d.isToday);
    setSelectedIndex(idx >= 0 && isDayWodUnlocked(week[idx], wodAccessLevel) ? idx : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mondayTime]);

  // Mirrors CommunityScreen's own `jumpToDate` param -- a search WOD
  // result or the pinned Sunday Drop release post resolves the target day
  // to an absolute date and navigates here with it (see
  // navigateToTab('DocsWods', { jumpToDate })) so the result lands on that
  // exact workout, open and ready, not just highlighted in the list --
  // the same "a deep link shows the real thing" promise this had before
  // THIS WEEK's own list/open split existed. Gated on `scheduledLoading`
  // -- consuming a jumpToDate against `week` before the real released
  // week has resolved would search the wrong (fallback) week and silently
  // fail to find a day that's genuinely in the new one, which is exactly
  // the Sunday-evening mismatch the FIX ROUND exists to fix.
  useEffect(() => {
    if (jumpToDate == null) return;
    if (scheduledLoading) return;
    const target = new Date(jumpToDate);
    const index = week.findIndex((d) => isSameDay(d.date, target));
    if (index >= 0) {
      setSelectedIndex(index);
      const key = weekdayKeyForDate(week[index].date, monday);
      if (key) openDocsWodsDay(key);
    }
    navigation.setParams({ jumpToDate: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpToDate, week, scheduledLoading]);

  const isUnlocked = (index: number) => isDayWodUnlocked(week[index], wodAccessLevel);

  const selectedDay = week[selectedIndex];

  // CHECKPOINT 6 TUNE UP 2, item 2: the date strip only ever moves which
  // day is highlighted in THIS WEEK list below it -- it never opens
  // anything by itself, Wednesday/COW included (replacing CHECKPOINT 6
  // item 4's own navigate-away-to-DocsCows behavior entirely). Opening a
  // day is exclusively a THIS WEEK list row tap, handled by onOpenDay
  // below.
  //
  // CHECKPOINT 6 TUNE UP 3, item 1: that's still true while NOTHING is
  // open -- but once a workout or the COW IS open (openDayKey non-null),
  // the date strip instead swaps the open detail to match, staying on the
  // workout screen rather than getting stuck on whichever day was opened
  // first. weekdayKeyForDate returns null for Saturday/Sunday (THIS WEEK
  // only ever has Mon-Fri rows) -- item 4: close back to the list, which
  // (via the existing, untouched highlightedKey computation below, now
  // driven by the setSelectedIndex call right above) highlights exactly
  // the same way a tap on the list view already would. Swapping to a REAL
  // weekday key never skips the access check (item 5) -- WeekDayDetail's
  // own wodUnlocked prop (recomputed fresh for whichever index is now
  // open) and DocsCowsContent's own internal cowsAccess gate are exactly
  // "the existing gate," reused unmodified.
  const handleSelectDay = (index: number) => {
    setSelectedIndex(index);
    if (!openDayKey) return;
    const key = weekdayKeyForDate(week[index]?.date ?? new Date(0), monday);
    if (key) openDocsWodsDay(key);
    else closeDocsWodsDay();
  };

  // Which of THIS WEEK's five rows the current date-strip selection maps
  // to, if any (Saturday/Sunday selections map to nothing, since THIS
  // WEEK only ever shows Monday through Friday) -- ThisWeekCard falls
  // back to highlighting today's own row on its own when this is
  // undefined.
  const highlightedKey = weekdayKeyForDate(selectedDay.date, monday) ?? undefined;

  const openDay: WeekdayKey | null = openDayKey ? parseWorkoutDay(openDayKey)?.key ?? null : null;
  const openIndex = openDay ? WEEKDAY_KEYS.indexOf(openDay) : -1;
  const openWeekDay = openIndex >= 0 ? week[openIndex] : null;

  const handleOpenDay = (key: WeekdayKey) => {
    const index = week.findIndex((d) => weekdayKeyForDate(d.date, monday) === key);
    if (index >= 0) setSelectedIndex(index);
    openDocsWodsDay(key);
  };

  return (
    <ScreenContainer>
      {writeError && (
        <Pressable onPress={clearWriteError} testID="wod-write-error">
          <Text style={styles.writeErrorText}>{writeError}</Text>
        </Pressable>
      )}
      <DateStrip
        week={week}
        selectedIndex={selectedIndex}
        onSelect={handleSelectDay}
        isUnlocked={isUnlocked}
        isCompleted={(index) => {
          const d = week[index];
          if (d.wod) return isCompleted(d.wod.key, d.date);
          if (d.weekendKind === 'saturday') return isCompleted(STEADY_STATE_SATURDAY_KEY, d.date);
          return false;
        }}
        isCowDayAt={(index) => isCowDayFor(week[index], scheduledCurrentWeek)}
      />

      <ScheduledReleaseCountdown />

      {/*
        CHECKPOINT 6 TUNE UP 2: the date strip only ever highlights a row
        below -- it never opens anything on its own. THIS WEEK's own list
        is the one place a day (WOD or Wednesday/COW alike) actually
        opens, via onOpenDay -> openDocsWodsDay. Once a day is open,
        WeekDayDetail replaces the list entirely (never stacks under it)
        and renders the real content -- a WOD/Saturday/Sunday day's own
        card, or, for Wednesday, the exact same DocsCowsContent the DOC'S
        COWS tab itself renders (see WeekDayDetail.tsx) -- with the date
        strip above staying put either way, so the back arrow (wired in
        App.tsx via closeDocsWodsDay) returns to the list with the same
        day still highlighted.
      */}
      {openWeekDay ? (
        <WeekDayDetail day={openWeekDay} wodUnlocked={isUnlocked(openIndex)} />
      ) : (
        <ThisWeekCard highlightedKey={highlightedKey} onOpenDay={handleOpenDay} />
      )}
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
});

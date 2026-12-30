import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { ScreenContainer } from '../components/ScreenContainer';
import { DateStrip } from '../components/DateStrip';
import { ScheduledReleaseCountdown } from '../components/ScheduledReleaseCountdown';
import { PastWeeks } from '../components/PastWeeks';
import { ThisWeekCard } from '../components/ThisWeekCard';
import { WeekDayDetail } from '../components/WeekDayDetail';
import { useMembership } from '../context/MembershipContext';
import { useScheduledContent } from '../context/ScheduledContentContext';
import { useWorkoutLog } from '../context/WorkoutLogContext';
import {
  getWeekFromMonday,
  getWeekStart,
  isDayWodUnlocked,
  isSameDay,
  STEADY_STATE_SATURDAY_KEY,
  weekdayKeyForDate,
  WeekdayKey,
  WEEKDAY_KEYS,
} from '../data/content';
import {
  closeDocsWodsDay,
  openDocsWodsDay,
  OpenWorkoutDay,
  parseWorkoutDay,
  pastWorkoutDay,
  useDocsWodsOpenDay,
} from '../lib/weekDayDetail';
import { isCowShown, isMemberWeek } from '../lib/launchWeek';
import { isCowDayFor, isLeftOutOfWeek, releasedWeekMonday } from '../lib/weekendContent';
import { colors, fonts } from '../theme';

export default function DocsWodsScreen() {
  const { wodAccessLevel, fullContentAccess } = useMembership();
  const { writeError, clearWriteError, isCompleted } = useWorkoutLog();
  const openDayKey = useDocsWodsOpenDay();

  // FIX ROUND: follow the released scheduled week's own Monday, not the
  // literal calendar week -- see weekendContent.ts's own releasedWeekMonday
  // for the full reasoning. `scheduledLoading` is this context's own
  // first-load-only flag (never true again after its first resolve, see
  // ScheduledContentContext's own hasLoadedOnceRef) -- used below to hold
  // off consuming a jumpToDate param until the real released week (not
  // whatever fallback Monday rendered before it loaded) is actually known.
  const { currentWeek: scheduledCurrentWeek, weeks: scheduledWeeks, loading: scheduledLoading } = useScheduledContent();
  const monday = releasedWeekMonday(scheduledCurrentWeek);
  const mondayTime = monday.getTime();
  const week = useMemo(() => getWeekFromMonday(monday), [mondayTime]);
  // Every released week before the one on screen, newest first, back to
  // launch week. Only a member
  // with full access has them listed. Anyone else can still land on one of
  // their days, from search or a link, and gets its join card.
  const pastWeeks = useMemo(
    () =>
      scheduledWeeks
        .filter((w) => isMemberWeek(w.weekStartDate) && w.weekStartDate < mondayTime && w.releaseAt <= Date.now())
        .map((w) => (isCowShown(w.weekStartDate) ? w : { ...w, cow: null }))
        .sort((a, b) => b.weekStartDate - a.weekStartDate),
    [scheduledWeeks, mondayTime]
  );
  const [openedWeeks, setOpenedWeeks] = useState<number[]>([]);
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
    } else {
      // A link from an older week's post opens that week's workout.
      const from = getWeekStart(target).getTime();
      const key = weekdayKeyForDate(target, new Date(from));
      if (key && pastWeeks.some((w) => w.weekStartDate === from)) openDocsWodsDay(pastWorkoutDay(from, key));
    }
    navigation.setParams({ jumpToDate: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpToDate, week, scheduledLoading]);

  const isUnlocked = (index: number) => isDayWodUnlocked(week[index], wodAccessLevel);

  // The day that is open, if any: one of this week's, or one of a past
  // week's (`openPast`), which has no place on the strip above.
  const open = openDayKey ? parseWorkoutDay(openDayKey) : null;
  const openPast = open?.week ? pastWeeks.find((w) => w.weekStartDate === open.week) ?? null : null;
  const openIndex = open && !open.week ? WEEKDAY_KEYS.indexOf(open.key) : -1;
  // An address for a past week that does not exist is the list.
  const nowhere = !!open?.week && !openPast && !scheduledLoading;
  useEffect(() => {
    if (nowhere) closeDocsWodsDay();
  }, [nowhere]);

  // A workout opens at its top, and BACK returns the list to where it was.
  const scroller = useRef<ScrollView>(null);
  const listPosition = useRef(0);
  const wasOpen = useRef(!!openDayKey);
  const openWorkout = (day: OpenWorkoutDay) => {
    if (!openDayKey) listPosition.current = (scroller.current as unknown as HTMLElement | null)?.scrollTop ?? 0;
    openDocsWodsDay(day);
  };
  useLayoutEffect(() => {
    if (openDayKey || wasOpen.current) scroller.current?.scrollTo({ y: openDayKey ? 0 : listPosition.current, animated: false });
    wasOpen.current = !!openDayKey;
  }, [openDayKey]);

  // On the list, tapping a day only marks its row; the row is what opens the
  // workout, or gives the join card when it is locked. With a workout already
  // open there is no list to mark, so it swaps to the tapped day. Saturday
  // and Sunday have no row, so they mark the day and go back to the list.
  const handleSelectDay = (index: number) => {
    setSelectedIndex(index);
    const key = weekdayKeyForDate(week[index].date, monday);
    if (!key) closeDocsWodsDay();
    else if (openDayKey) openDocsWodsDay(key);
  };

  // Which of the five rows the strip's day is, if any. With none, the card
  // marks today's own row.
  const highlightedKey = weekdayKeyForDate(week[selectedIndex].date, monday) ?? undefined;

  const handleOpenDay = (key: WeekdayKey) => {
    const index = week.findIndex((d) => weekdayKeyForDate(d.date, monday) === key);
    if (index >= 0) setSelectedIndex(index);
    openWorkout(key);
  };

  return (
    <ScreenContainer scrollRef={scroller}>
      {writeError && (
        <Pressable onPress={clearWriteError} testID="wod-write-error">
          <Text style={styles.writeErrorText}>{writeError}</Text>
        </Pressable>
      )}
      <DateStrip
        week={week.map((d) => (isLeftOutOfWeek(d, scheduledCurrentWeek) ? { ...d, wod: undefined } : d))}
        selectedIndex={open?.week ? -1 : selectedIndex}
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

      {openPast && open ? (
        <WeekDayDetail
          key={openDayKey}
          day={getWeekFromMonday(new Date(openPast.weekStartDate))[WEEKDAY_KEYS.indexOf(open.key)]}
          wodUnlocked={fullContentAccess}
          pastWeek={openPast}
        />
      ) : openIndex >= 0 ? (
        <WeekDayDetail key={openDayKey} day={week[openIndex]} wodUnlocked={isUnlocked(openIndex)} />
      ) : (
        <>
          <ThisWeekCard highlightedKey={highlightedKey} onOpenDay={handleOpenDay} />
          <PastWeeks
            weeks={fullContentAccess ? pastWeeks : []}
            opened={openedWeeks}
            onToggle={(w) => setOpenedWeeks((now) => (now.includes(w) ? now.filter((x) => x !== w) : [...now, w]))}
            onOpenDay={openWorkout}
          />
        </>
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

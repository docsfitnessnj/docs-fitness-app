import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppPressable } from './AppPressable';
import { WeekRow } from './ThisWeekCard';
import { useAuth } from '../context/AuthContext';
import { pastCowLeaderboard, useChallenge } from '../context/ChallengeContext';
import { ScheduledWeek } from '../context/ScheduledContentContext';
import { useWorkoutLog } from '../context/WorkoutLogContext';
import { getWeekFromMonday, WeekdayKey, WEEKDAY_KEYS } from '../data/content';
import { useRowsToDraw } from '../lib/afterPaint';
import { OpenWorkoutDay, pastWorkoutDay } from '../lib/weekDayDetail';
import { formatWeek } from '../lib/workoutWeek';
import { colors, fonts } from '../theme';

const FULL_NAMES: Record<WeekdayKey, string> = {
  mon: 'MONDAY',
  tue: 'TUESDAY',
  wed: 'WEDNESDAY',
  thu: 'THURSDAY',
  fri: 'FRIDAY',
};

function weekTitle(week: number): string {
  const year = new Date(week).getFullYear();
  return year === new Date().getFullYear() ? formatWeek(week) : `${formatWeek(week)}, ${year}`;
}

function WeekWorkouts({ week, onOpenDay }: { week: ScheduledWeek; onOpenDay: (day: OpenWorkoutDay) => void }) {
  const { isCompleted } = useWorkoutLog();
  const { entries } = useChallenge();
  const { user } = useAuth();
  const days = getWeekFromMonday(new Date(week.weekStartDate));
  return (
    <>
      {WEEKDAY_KEYS.map((key, i) => {
        const cow = key === 'wed';
        const name = cow ? week.cow?.name : week.wods.find((w) => w.dayOfWeek === key)?.name;
        const completed = cow
          ? pastCowLeaderboard(entries, week).some((e) => e.userId === user?.id)
          : isCompleted(key, days[i].date);
        const day = pastWorkoutDay(week.weekStartDate, key);
        return (
          <React.Fragment key={key}>
            <View style={styles.divider} />
            <WeekRow
              row={{ key, dayLabel: FULL_NAMES[key], isToday: false, name, completed, locked: false, gold: cow, lockedLine: '', lockedBody: '' }}
              highlighted={false}
              onPress={() => onOpenDay(day)}
              testID={`past-week-row-${day}`}
            />
          </React.Fragment>
        );
      })}
    </>
  );
}

type Props = {
  weeks: ScheduledWeek[];
  // The weeks showing their workouts. Held by the screen, so a week is still
  // open after one of its workouts was looked at.
  opened: number[];
  onToggle: (week: number) => void;
  onOpenDay: (day: OpenWorkoutDay) => void;
};

// Every week before the one on screen, newest first.
export function PastWeeks({ weeks, opened, onToggle, onOpenDay }: Props) {
  // Enough to fill the screen at once: BACK scrolls straight to where it was.
  const shown = useRowsToDraw(weeks.length, 12, 20);
  if (weeks.length === 0) return null;
  return (
    <View testID="past-weeks">
      <Text style={styles.heading}>PAST WEEKS</Text>
      {weeks.slice(0, shown).map((week) => {
        const isOpen = opened.includes(week.weekStartDate);
        return (
          <View key={week.id} style={styles.card}>
            <AppPressable
              style={styles.weekHeader}
              onPress={() => onToggle(week.weekStartDate)}
              accessibilityRole="button"
              accessibilityState={{ expanded: isOpen }}
              testID={`past-week-${pastWorkoutDay(week.weekStartDate, 'mon').slice(0, 10)}`}
            >
              <Text style={styles.weekTitle}>{weekTitle(week.weekStartDate)}</Text>
              <Ionicons name={isOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
            </AppPressable>
            {isOpen && <WeekWorkouts week={week} onOpenDay={onOpenDay} />}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  heading: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 22,
    letterSpacing: 0.5,
    marginBottom: 10,
  },
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    paddingHorizontal: 18,
    marginBottom: 10,
  },
  weekHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 16,
  },
  weekTitle: {
    color: colors.text,
    fontFamily: fonts.labelBold,
    fontSize: 14,
    letterSpacing: 1,
  },
  divider: {
    height: 1,
    backgroundColor: colors.hairline,
  },
});

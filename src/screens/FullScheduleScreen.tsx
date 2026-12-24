import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { DayClassesPopup } from '../components/DayClassesPopup';
import { ExternalLinkPressable } from '../components/ExternalLinkPressable';
import { ModalHeader } from '../components/ModalHeader';
import { dayHasContent, getTwoWeekCalendar, WeekDay } from '../data/content';
import { ClassRow, LOCATION_CITY, LOCATION_NAME, rowsForDateWithPilates } from '../data/schedule';
import { LOCATION_MAPS_URL } from '../lib/links';
import { colors, fonts } from '../theme';

type Props = {
  visible: boolean;
  onClose: () => void;
};

const WEEKDAY_INITIALS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

// Only today and days after it have anywhere to land — the Community date
// strip this hands off to has never scrolled backward before today, and
// that stays true here too (see the module comment below).
function isPast(day: WeekDay): boolean {
  return day.date.getTime() < new Date(new Date().setHours(0, 0, 0, 0)).getTime();
}

// Everything in the scroll area that is not the two weeks of day boxes.
const AROUND_THE_WEEKS = 200;
const MIN_WEEK_HEIGHT = 200;

type DayCellProps = {
  day: WeekDay;
  height: number;
  big: boolean;
  onOpenDay: (day: WeekDay, rows: ClassRow[]) => void;
};

// FIX ROUND: tapping a day used to hand off to the Community tab's own
// day view (navigateToTab) -- a genuine dead end for an online member
// (that view never lists classes for them at all) and, for everyone
// else, a surprise jump away from the schedule they were just looking
// at. Every member now gets the identical popup, right here, listing the
// day's real classes with a real SIGN UP button each -- see
// DayClassesPopup. A day with zero classes (Sunday) or already in the
// past stays fully inert, same as before.
function DayCell({ day, height, big, onOpenDay }: DayCellProps) {
  const rows = rowsForDateWithPilates(day.date);
  const hasWorkout = dayHasContent(day);
  const past = isPast(day);
  const inert = past || rows.length === 0;

  return (
    <Pressable
      style={[styles.cell, { minHeight: height }]}
      onPress={() => !inert && onOpenDay(day, rows)}
      disabled={inert}
      testID={`calendar-cell-${day.date.toISOString().slice(0, 10)}`}
    >
      <View style={[styles.dateBadge, day.isToday && styles.dateBadgeToday]}>
        <Text style={[styles.dateNumber, day.isToday && styles.dateNumberToday, past && styles.pastText]}>
          {day.date.getDate()}
        </Text>
      </View>

      <View style={styles.cellBody}>
        {/* Never cut short: a long class name wraps, and the whole week
            grows with its tallest day. */}
        {rows.map((row) => (
          <View key={row.id}>
            <Text
              style={[
                styles.classChip,
                big && styles.classChipBig,
                past && styles.pastText,
                /\w{9}/.test(row.className) && (big ? styles.longWordBig : styles.longWord),
              ]}
            >
              {row.className}
            </Text>
            <Text style={[styles.classTime, big && styles.classChipBig, past && styles.pastText]}>{row.time}</Text>
          </View>
        ))}
      </View>

      {hasWorkout && <View style={[styles.workoutDot, past && styles.workoutDotPast]} />}
    </Pressable>
  );
}

// A real Mon-Sun-by-Mon-Sun calendar grid — this week and next week only,
// so it fits a phone screen without cramming. Tapping a day (today or
// later, with at least one class) opens a popup listing that day's real
// classes, each with a SIGN UP button that goes straight into the same
// booking flow every other entry point in this app already uses — see
// DayClassesPopup. "Back from booking returns to the schedule" is
// already true by construction: this popup stays open underneath
// whatever confirmation/alert the booking flow shows, and a paid class's
// own Stripe cancel return already lands back on the schedule's own home
// (Round 25), never Memberships.
export function FullScheduleScreen({ visible, onClose }: Props) {
  const [openDayState, setOpenDayState] = useState<{ day: WeekDay; rows: ClassRow[] } | null>(null);

  const [scrollHeight, setScrollHeight] = useState(0);
  const { width } = useWindowDimensions();

  if (!visible) return null;

  // The two weeks share whatever height the screen has to give.
  const cellHeight = Math.max(MIN_WEEK_HEIGHT, Math.floor((scrollHeight - AROUND_THE_WEEKS) / 2));

  const days = getTwoWeekCalendar();
  const thisWeek = days.slice(0, 7);
  const nextWeek = days.slice(7, 14);

  const openDay = (day: WeekDay, rows: ClassRow[]) => setOpenDayState({ day, rows });

  return (
    <View style={styles.container}>
      <ModalHeader title="BOATHOUSE SCHEDULE" onBack={onClose} backTestID="close-full-schedule" />

      <ScrollView contentContainerStyle={styles.body} onLayout={(e) => setScrollHeight(e.nativeEvent.layout.height)}>
        <View style={styles.headerRow}>
          {WEEKDAY_INITIALS.map((initial, i) => (
            <Text key={i} style={styles.headerCell}>
              {initial}
            </Text>
          ))}
        </View>

        <View style={styles.weekRow}>
          {thisWeek.map((day) => (
            <DayCell key={day.date.toISOString()} day={day} height={cellHeight} big={width >= 414} onOpenDay={openDay} />
          ))}
        </View>
        <View style={styles.weekRow}>
          {nextWeek.map((day) => (
            <DayCell key={day.date.toISOString()} day={day} height={cellHeight} big={width >= 414} onOpenDay={openDay} />
          ))}
        </View>

        <View style={styles.legendRow}>
          <View style={styles.legendItem}>
            <View style={styles.workoutDot} />
            <Text style={styles.legendText}>WOD / WEEKEND DAY</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.dateBadge, styles.dateBadgeToday, styles.legendBadge]}>
              <Text style={[styles.dateNumber, styles.dateNumberToday]}>·</Text>
            </View>
            <Text style={styles.legendText}>TODAY</Text>
          </View>
        </View>

        <ExternalLinkPressable href={LOCATION_MAPS_URL} style={styles.locationCard} testID="full-schedule-location">
          <Ionicons name="location-outline" size={20} color={colors.gold} />
          <View style={{ flex: 1 }}>
            <Text style={styles.locationName}>{LOCATION_NAME}</Text>
            <Text style={styles.locationCity}>{LOCATION_CITY} · Get directions</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.6)" />
        </ExternalLinkPressable>
      </ScrollView>

      <DayClassesPopup
        day={openDayState?.day ?? null}
        rows={openDayState?.rows ?? []}
        onClose={() => setOpenDayState(null)}
      />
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
  body: {
    paddingHorizontal: 6,
    paddingBottom: 40,
  },
  headerRow: {
    flexDirection: 'row',
    marginBottom: 6,
    paddingHorizontal: 2,
  },
  headerCell: {
    flex: 1,
    textAlign: 'center',
    color: colors.textMuted,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.5,
  },
  weekRow: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  cell: {
    flex: 1,
    marginHorizontal: 1,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 1,
    alignItems: 'center',
  },
  dateBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  dateBadgeToday: {
    backgroundColor: colors.gold,
  },
  dateNumber: {
    color: colors.text,
    fontFamily: fonts.bodyBold,
    fontSize: 13,
  },
  dateNumberToday: {
    color: colors.greenDeep,
  },
  pastText: {
    opacity: 0.4,
  },
  cellBody: {
    flex: 1,
    width: '100%',
    gap: 9,
  },
  classChip: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 11.5,
    lineHeight: 13,
    textAlign: 'center',
  },
  classTime: {
    color: colors.text,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11.5,
    lineHeight: 13,
    textAlign: 'center',
    marginTop: 2,
  },
  // So "Downbeach" fits a day box on one line.
  longWord: {
    fontSize: 10.5,
  },
  longWordBig: {
    fontSize: 12,
  },
  classChipBig: {
    fontSize: 13,
    lineHeight: 15,
  },
  workoutDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: colors.gold,
    marginTop: 4,
  },
  workoutDotPast: {
    opacity: 0.4,
  },
  legendRow: {
    flexDirection: 'row',
    gap: 20,
    marginTop: 4,
    marginBottom: 20,
    paddingHorizontal: 10,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendBadge: {
    width: 14,
    height: 14,
    borderRadius: 7,
  },
  legendText: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 10,
    letterSpacing: 0.5,
  },
  locationCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.greenDeep,
    borderRadius: 12,
    padding: 16,
    marginTop: 4,
    marginHorizontal: 6,
  },
  locationName: {
    color: colors.white,
    fontFamily: fonts.bodyBold,
    fontSize: 15,
  },
  locationCity: {
    color: 'rgba(255,255,255,0.75)',
    fontFamily: fonts.body,
    fontSize: 13,
    marginTop: 2,
  },
});

import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppPressable } from '../components/AppPressable';
import { ClassPopup } from '../components/ClassPopup';
import { ExternalLinkPressable } from '../components/ExternalLinkPressable';
import { ModalHeader } from '../components/ModalHeader';
import { getTwoWeekCalendar, WeekDay } from '../data/content';
import { ClassRow, LOCATION_CITY, LOCATION_NAME, rowsForDateWithPilates } from '../data/schedule';
import { LOCATION_MAPS_URL } from '../lib/links';
import { colors, fonts } from '../theme';

type Props = {
  visible: boolean;
  onClose: () => void;
};

const DAY_NAMES = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

const monthName = (date: Date, month: 'long' | 'short') =>
  date.toLocaleDateString('en-US', { month }).toUpperCase();

function isPast(day: WeekDay): boolean {
  return day.date.getTime() < new Date(new Date().setHours(0, 0, 0, 0)).getTime();
}

type DayCardProps = {
  day: WeekDay;
  name: string;
  big: boolean;
  selected: boolean;
  onSelect: () => void;
  onOpenClass: (row: ClassRow) => void;
};

// The card itself only selects its day; a class box inside it opens that class.
// Nothing on a past day can be tapped.
function DayCard({ day, name, big, selected, onSelect, onOpenClass }: DayCardProps) {
  const rows = rowsForDateWithPilates(day.date);
  const past = isPast(day);

  return (
    <AppPressable
      style={[styles.card, selected && styles.cardSelected, past && styles.cardPast]}
      pressedStyle={styles.cardPressed}
      onPress={onSelect}
      disabled={past}
      accessibilityState={{ selected }}
      testID={`calendar-cell-${day.date.toISOString().slice(0, 10)}`}
    >
      <View style={styles.cardHeader}>
        <Text style={[styles.dayName, big && styles.dayNameBig]}>{name}</Text>
        <View style={styles.dateGroup}>
          {day.date.getDate() === 1 && <Text style={styles.monthTag}>{monthName(day.date, 'short')}</Text>}
          <View style={day.isToday && styles.todayCircle}>
            <Text style={[styles.dateNumber, big && styles.dateNumberBig, day.isToday && styles.dateNumberToday]}>
              {day.date.getDate()}
            </Text>
          </View>
        </View>
      </View>

      {rows.map((row) => (
        <AppPressable
          key={row.id}
          style={styles.classBox}
          onPress={() => onOpenClass(row)}
          disabled={past}
          accessibilityRole="button"
          testID={`calendar-class-${row.id}`}
        >
          <Text style={[styles.className, big && styles.classNameBig]}>{row.className}</Text>
          <Text style={[styles.classTime, big && styles.classTimeBig]}>{row.time}</Text>
        </AppPressable>
      ))}
      {rows.length === 0 && <Text style={[styles.noClasses, big && styles.classTimeBig]}>No classes</Text>}
    </AppPressable>
  );
}

// One week at a time, this one or the next: Monday to Wednesday on top,
// Thursday to Sunday below. Tapping a day moves the gold outline to it.
// Tapping a class opens that class, with the same SIGN UP every other screen
// uses, and booking comes back here.
export function FullScheduleScreen({ visible, onClose }: Props) {
  const [weekIndex, setWeekIndex] = useState(0);
  // Place in the two weeks, 0 to 13.
  const [selected, setSelected] = useState(() => getTwoWeekCalendar().findIndex((day) => day.isToday));
  const [openClass, setOpenClass] = useState<{ day: WeekDay; row: ClassRow } | null>(null);
  const { width } = useWindowDimensions();

  if (!visible) return null;

  const big = width >= 414;
  const days = getTwoWeekCalendar();
  const week = days.slice(weekIndex * 7, weekIndex * 7 + 7);
  const first = week[0].date;
  const last = week[6].date;
  const twoMonths = first.getMonth() !== last.getMonth();
  const title = twoMonths
    ? `${monthName(first, 'long')} / ${monthName(last, 'long')}`
    : `${monthName(first, 'long')} ${first.getFullYear()}`;
  const dates = `${monthName(first, 'short')} ${first.getDate()} TO ${
    twoMonths ? `${monthName(last, 'short')} ` : ''
  }${last.getDate()}`;

  const showWeek = (to: number) => {
    setWeekIndex(to);
    setSelected(days.findIndex((day, i) => i >= to * 7 && !isPast(day)));
  };
  const cards = (from: number, to: number) =>
    week
      .slice(from, to)
      .map((day, i) => {
        const index = weekIndex * 7 + from + i;
        return (
          <DayCard
            key={i}
            day={day}
            name={DAY_NAMES[from + i]}
            big={big}
            selected={index === selected}
            onSelect={() => setSelected(index)}
            onOpenClass={(row) => {
              setSelected(index);
              setOpenClass({ day, row });
            }}
          />
        );
      });
  const arrow = (to: number, icon: 'chevron-back' | 'chevron-forward', label: string) => {
    const off = weekIndex === to;
    return (
      <AppPressable
        style={[styles.arrow, off && styles.arrowOff]}
        onPress={() => showWeek(to)}
        disabled={off}
        accessibilityRole="button"
        accessibilityLabel={label}
        testID={to === 0 ? 'schedule-this-week' : 'schedule-next-week'}
      >
        <Ionicons name={icon} size={22} color={off ? colors.textMuted : colors.white} />
      </AppPressable>
    );
  };

  return (
    <View style={styles.container}>
      <ModalHeader title="BOATHOUSE SCHEDULE" onBack={onClose} backTestID="close-full-schedule" />

      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.monthRow}>
          <View style={styles.monthText}>
            <Text style={[styles.month, twoMonths && styles.monthTwo]} testID="schedule-month">
              {title}
            </Text>
            <Text style={styles.weekLabel} testID="schedule-week-label">
              {weekIndex === 0 ? 'THIS WEEK' : 'NEXT WEEK'} · {dates}
            </Text>
          </View>
          {arrow(0, 'chevron-back', 'This week')}
          {arrow(1, 'chevron-forward', 'Next week')}
        </View>

        <View style={styles.cardRow}>{cards(0, 3)}</View>
        <View style={styles.cardRow}>{cards(3, 7)}</View>

        <ExternalLinkPressable href={LOCATION_MAPS_URL} style={styles.locationCard} testID="full-schedule-location">
          <Ionicons name="location-outline" size={20} color={colors.gold} />
          <View style={{ flex: 1 }}>
            <Text style={styles.locationName}>{LOCATION_NAME}</Text>
            <Text style={styles.locationCity}>{LOCATION_CITY} · Get directions</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.6)" />
        </ExternalLinkPressable>
      </ScrollView>

      {openClass && <ClassPopup day={openClass.day} row={openClass.row} onClose={() => setOpenClass(null)} />}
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
  // At least as tall as the screen, so the two rows of days share what is left.
  body: {
    flexGrow: 1,
    paddingHorizontal: 10,
    paddingBottom: 16,
    gap: 8,
  },
  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 4,
    marginBottom: 4,
  },
  monthText: {
    flex: 1,
  },
  month: {
    color: colors.green,
    fontFamily: fonts.headline,
    fontSize: 36,
    lineHeight: 38,
    letterSpacing: 0.5,
  },
  // So the two longest months still fit beside the arrows on one line.
  monthTwo: {
    fontSize: 29,
  },
  weekLabel: {
    color: colors.gold,
    fontFamily: fonts.labelBold,
    fontSize: 14,
    letterSpacing: 1,
  },
  arrow: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrowOff: {
    backgroundColor: colors.hairline,
  },
  cardRow: {
    flexGrow: 1,
    flexDirection: 'row',
    gap: 6,
  },
  card: {
    flex: 1,
    minWidth: 0,
    backgroundColor: colors.card,
    borderWidth: 2,
    borderColor: colors.hairline,
    borderRadius: 12,
    padding: 5,
    gap: 5,
  },
  cardSelected: {
    borderColor: colors.gold,
  },
  cardPressed: {
    backgroundColor: colors.background,
  },
  cardPast: {
    opacity: 0.4,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 28,
    paddingHorizontal: 2,
  },
  dayName: {
    color: colors.textMuted,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 0.5,
  },
  dayNameBig: {
    fontSize: 15,
  },
  dateGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  monthTag: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 13,
  },
  dateNumber: {
    color: colors.text,
    fontFamily: fonts.bodyBold,
    fontSize: 16,
  },
  dateNumberBig: {
    fontSize: 18,
  },
  dateNumberToday: {
    color: colors.greenDeep,
  },
  todayCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  classBox: {
    backgroundColor: 'rgba(7,102,82,0.09)',
    borderRadius: 7,
    paddingVertical: 5,
    paddingHorizontal: 5,
  },
  className: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 14,
    lineHeight: 15,
  },
  classNameBig: {
    fontSize: 16,
    lineHeight: 18,
  },
  classTime: {
    color: colors.text,
    fontFamily: fonts.labelSemiBold,
    fontSize: 13,
    lineHeight: 15,
    marginTop: 1,
  },
  classTimeBig: {
    fontSize: 15,
    lineHeight: 18,
  },
  noClasses: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 13,
    paddingHorizontal: 2,
  },
  locationCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.greenDeep,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    marginTop: 4,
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

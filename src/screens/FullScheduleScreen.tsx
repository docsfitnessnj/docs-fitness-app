import React, { useRef, useState } from 'react';
import { GestureResponderEvent, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppPressable } from '../components/AppPressable';
import { ClassPopup } from '../components/ClassPopup';
import { ExternalLinkPressable } from '../components/ExternalLinkPressable';
import { ModalHeader } from '../components/ModalHeader';
import { useClassBookingData } from '../context/ClassBookingContext';
import { formatDateKey, getTwoWeekCalendar, WeekDay } from '../data/content';
import { ClassRow, LOCATION_CITY, LOCATION_NAME, rowsForDateWithPilates } from '../data/schedule';
import { LOCATION_MAPS_URL } from '../lib/links';
import { colors, fonts } from '../theme';

type Props = {
  visible: boolean;
  onClose: () => void;
};

// How far a finger has to travel sideways to change the week.
const SWIPE_DISTANCE = 50;

// Room for the BOOKED line the class gains when it is booked from its popup.
const LIFT_GAP = 28;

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
  // The class whose popup is open, if it is one of this day's.
  openRowId: string | null;
  openBoxRef: React.RefObject<View | null>;
  onSelect: () => void;
  onOpenClass: (row: ClassRow) => void;
};

// The card itself only selects its day; a class box inside it opens that class.
// Nothing on a past day can be tapped.
function DayCard({ day, name, big, selected, openRowId, openBoxRef, onSelect, onOpenClass }: DayCardProps) {
  const rows = rowsForDateWithPilates(day.date);
  const past = isPast(day);
  const { getSession, getMyBooking } = useClassBookingData();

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

      {rows.map((row) => {
        const session = getSession(row.id, formatDateKey(day.date));
        const booked = !!session && !!getMyBooking(session.id);
        const open = row.id === openRowId;
        const color = open ? colors.text : booked ? colors.white : null;
        const textColor = color && { color };
        return (
          <AppPressable
            key={row.id}
            ref={open ? openBoxRef : undefined}
            style={[styles.classBox, booked && styles.classBoxBooked, open && styles.classBoxOpen]}
            onPress={() => onOpenClass(row)}
            disabled={past}
            accessibilityRole="button"
            testID={`calendar-class-${row.id}`}
          >
            <Text style={[styles.className, big && styles.classNameBig, textColor]}>{row.className}</Text>
            <Text style={[styles.classTime, big && styles.classTimeBig, textColor]}>{row.time}</Text>
            {booked && (
              <View style={styles.bookedRow}>
                <Ionicons name="checkmark-circle" size={big ? 15 : 13} color={color!} />
                <Text style={[styles.bookedText, big && styles.classTimeBig, textColor]}>BOOKED</Text>
              </View>
            )}
          </AppPressable>
        );
      })}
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
  // How far the schedule moves up so the popup never covers the tapped class.
  const [lift, setLift] = useState<number | null>(null);
  const openBoxRef = useRef<View>(null);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);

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
  const liftAbove = (popupTop: number) => {
    if (lift !== null) return;
    openBoxRef.current?.measureInWindow((_x, y, _w, h) => setLift(Math.max(0, y + h + LIFT_GAP - popupTop)));
  };
  const closeClass = () => {
    setOpenClass(null);
    setLift(null);
  };
  // Left for next week, right for this one, the same as the arrows. Only a
  // clearly sideways move counts, so scrolling never changes the week, and the
  // browser itself never turns a move this long into a tap.
  const onTouchStart = (e: GestureResponderEvent) => {
    const { touches } = e.nativeEvent;
    swipeStart.current = touches.length === 1 ? { x: touches[0].pageX, y: touches[0].pageY } : null;
  };
  const onTouchEnd = (e: GestureResponderEvent) => {
    const from = swipeStart.current;
    swipeStart.current = null;
    const end = e.nativeEvent.changedTouches[0];
    if (!from || !end) return;
    const dx = end.pageX - from.x;
    const dy = end.pageY - from.y;
    if (Math.abs(dx) < SWIPE_DISTANCE || Math.abs(dx) < Math.abs(dy) * 2) return;
    const to = dx < 0 ? 1 : 0;
    if (to !== weekIndex) showWeek(to);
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
            openRowId={openClass && openClass.day.date.getTime() === day.date.getTime() ? openClass.row.id : null}
            openBoxRef={openBoxRef}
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

      <ScrollView contentContainerStyle={styles.scroll}>
        <View
          style={[styles.body, !!lift && { transform: [{ translateY: -lift }] }]}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
          onTouchCancel={() => {
            swipeStart.current = null;
          }}
        >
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
        </View>
      </ScrollView>

      {openClass && <ClassPopup day={openClass.day} row={openClass.row} onClose={closeClass} onTop={liftAbove} />}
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
  scroll: {
    flexGrow: 1,
  },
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
  classBoxBooked: {
    backgroundColor: colors.green,
  },
  classBoxOpen: {
    backgroundColor: colors.gold,
  },
  bookedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    marginTop: 2,
  },
  bookedText: {
    fontFamily: fonts.labelBold,
    fontSize: 13,
    lineHeight: 15,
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

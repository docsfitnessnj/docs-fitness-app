import React, { memo, useEffect, useRef, useState } from 'react';
import { Animated, ScrollView, StyleSheet, Text, useWindowDimensions, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppPressable } from '../components/AppPressable';
import { ClassPopup } from '../components/ClassPopup';
import { ExternalLinkPressable } from '../components/ExternalLinkPressable';
import { ModalHeader } from '../components/ModalHeader';
import { useClassBookingData } from '../context/ClassBookingContext';
import { getTwoWeekCalendar, WeekDay } from '../data/content';
import { classesForDate, ClassRow, classStart, LOCATION_CITY, LOCATION_NAME } from '../data/schedule';
import { afterPaint, useStable } from '../lib/afterPaint';
import { LOCATION_MAPS_URL } from '../lib/links';
import { useRedrawAt } from '../lib/useRedrawAt';
import { useWeekSlide } from '../lib/useWeekSlide';
import { colors, fonts } from '../theme';

type Props = {
  visible: boolean;
  onClose: () => void;
};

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
  // On the week being shown, not the one waiting off to the side.
  live: boolean;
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
// Nothing on a past day can be tapped, and today's classes that have started
// are plain gray text.
function DayCard({ day, live, name, big, selected, openRowId, openBoxRef, onSelect, onOpenClass }: DayCardProps) {
  const past = isPast(day);
  const off = past || !live;
  const { sessions: allSessions, getMyBooking } = useClassBookingData();
  const classes = classesForDate(day.date, allSessions);
  const rows = classes.map((c) => c.row);
  const sessions = classes.map((c) => c.session);
  const starts = rows.map((row, i) => classStart(day.date, row, sessions[i]));
  useRedrawAt(day.isToday ? starts.find((start) => start > Date.now()) : undefined);
  const allCanceled = rows.length > 0 && sessions.every((session) => session?.canceled);

  return (
    <AppPressable
      style={[styles.card, selected && styles.cardSelected, past && styles.cardPast]}
      pressedStyle={styles.cardPressed}
      onPress={onSelect}
      disabled={off}
      accessibilityState={{ selected }}
      testID={live ? `calendar-cell-${day.date.toISOString().slice(0, 10)}` : undefined}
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

      {allCanceled && (
        <Text style={[styles.canceledText, styles.dayCanceled, big && styles.classTimeBig]}>CLASSES CANCELED</Text>
      )}
      {rows.map((row, i) => {
        const session = sessions[i];
        const canceled = !!session?.canceled;
        const booked = !!session && !canceled && !!getMyBooking(session.id);
        const open = row.id === openRowId;
        // A past day is already faded as a whole.
        const started = !past && starts[i] <= Date.now();
        const color = started ? colors.textMuted : open ? colors.text : booked ? colors.white : canceled ? colors.textMuted : null;
        const textColor = color && { color };
        return (
          <AppPressable
            key={row.id}
            ref={open ? openBoxRef : undefined}
            style={[styles.classBox, booked && styles.classBoxBooked, canceled && styles.classBoxCanceled, open && styles.classBoxOpen, started && styles.classBoxStarted]}
            onPress={() => onOpenClass(row)}
            disabled={off || canceled || started}
            accessibilityRole="button"
            testID={live ? `calendar-class-${row.id}` : undefined}
          >
            <Text style={[styles.className, big && styles.classNameBig, textColor, canceled && styles.crossedOut]}>{row.className}</Text>
            <Text style={[styles.classTime, big && styles.classTimeBig, textColor]}>{row.time}</Text>
            {canceled && <Text style={[styles.canceledText, big && styles.classTimeBig]}>CLASS CANCELED</Text>}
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

type WeekPageProps = {
  // 0 for this week, 1 for the next.
  week: number;
  live: boolean;
  big: boolean;
  // Place in the two weeks, 0 to 13.
  selected: number;
  openClass: { index: number; row: ClassRow } | null;
  openBoxRef: React.RefObject<View | null>;
  onSelect: (index: number) => void;
  onOpenClass: (index: number, row: ClassRow) => void;
};

// Drawn again only when something on it changes, never while it slides.
const WeekPage = memo(function WeekPage({ week, live, big, selected, openClass, openBoxRef, onSelect, onOpenClass }: WeekPageProps) {
  const days = getTwoWeekCalendar();
  const cards = (from: number, to: number) =>
    DAY_NAMES.slice(from, to).map((name, i) => {
      const index = week * 7 + from + i;
      return (
        <DayCard
          key={name}
          day={days[index]}
          live={live}
          name={name}
          big={big}
          selected={index === selected}
          openRowId={openClass?.index === index ? openClass.row.id : null}
          openBoxRef={openBoxRef}
          onSelect={() => onSelect(index)}
          onOpenClass={(row) => onOpenClass(index, row)}
        />
      );
    });
  return (
    <View style={styles.week} aria-hidden={!live} testID={`schedule-week-${week}`}>
      <View style={styles.cardRow}>{cards(0, 3)}</View>
      <View style={styles.cardRow}>{cards(3, 7)}</View>
    </View>
  );
});

// One week at a time, this one or the next: Monday to Wednesday on top,
// Thursday to Sunday below. The other week waits beside it, a swipe or an
// arrow away. Tapping a day moves the gold outline to it.
// Tapping a class opens that class, with the same SIGN UP every other screen
// uses, and booking comes back here.
export function FullScheduleScreen({ visible, onClose }: Props) {
  const [weekIndex, setWeekIndex] = useState(0);
  // Place in the two weeks, 0 to 13.
  const [selected, setSelected] = useState(() => getTwoWeekCalendar().findIndex((day) => day.isToday));
  const [openClass, setOpenClass] = useState<{ index: number; row: ClassRow } | null>(null);
  const { width } = useWindowDimensions();
  // How far the schedule moves up so the popup never covers the tapped class.
  const [lift, setLift] = useState<number | null>(null);
  const openBoxRef = useRef<View>(null);
  const bodyRef = useRef<View>(null);
  // The other week is drawn once this one is on the screen, so opening the
  // schedule never waits for it.
  const [bothWeeks, setBothWeeks] = useState(false);
  useEffect(() => afterPaint(() => setBothWeeks(true)), []);

  const showWeek = (to: number) => {
    setWeekIndex(to);
    setSelected(getTwoWeekCalendar().findIndex((day, i) => i >= to * 7 && !isPast(day)));
  };
  const { position, slideTo, isSliding } = useWeekSlide({
    areaRef: bodyRef,
    week: weekIndex,
    onLand: showWeek,
    onDragStart: () => setBothWeeks(true),
  });
  const selectDay = useStable(setSelected);
  const openClassAt = useStable((index: number, row: ClassRow) => {
    setSelected(index);
    setOpenClass({ index, row });
  });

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

  const liftAbove = (popupTop: number) => {
    if (lift !== null) return;
    openBoxRef.current?.measureInWindow((_x, y, _w, h) => setLift(Math.max(0, y + h + LIFT_GAP - popupTop)));
  };
  const closeClass = () => {
    setOpenClass(null);
    setLift(null);
  };
  const weekPage = (index: number) => (
    <WeekPage
      week={index}
      live={index === weekIndex}
      big={big}
      selected={index === weekIndex ? selected : -1}
      openClass={index === weekIndex ? openClass : null}
      openBoxRef={openBoxRef}
      onSelect={selectDay}
      onOpenClass={openClassAt}
    />
  );
  const arrow = (to: number, icon: 'chevron-back' | 'chevron-forward', label: string) => {
    const off = weekIndex === to;
    return (
      <AppPressable
        style={[styles.arrow, off && styles.arrowOff]}
        onPress={() => slideTo(to)}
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
          ref={bodyRef}
          style={[styles.body, !!lift && { transform: [{ translateY: -lift }] }]}
          onMoveShouldSetResponderCapture={isSliding}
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

          <View style={styles.weeks} testID="schedule-weeks">
            <Animated.View
              style={[
                styles.track,
                { transform: [{ translateX: position.interpolate({ inputRange: [0, 1], outputRange: ['0%', '-50%'] }) }] },
              ]}
            >
              {bothWeeks || weekIndex === 0 ? weekPage(0) : <View style={styles.week} />}
              {bothWeeks || weekIndex === 1 ? weekPage(1) : <View style={styles.week} />}
            </Animated.View>
          </View>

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

      {openClass && <ClassPopup day={days[openClass.index]} row={openClass.row} onClose={closeClass} onTop={liftAbove} />}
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
  // Edge to edge, so a week slides in from the side of the screen itself.
  weeks: {
    flexGrow: 1,
    marginHorizontal: -10,
    overflow: 'hidden',
  },
  track: {
    flexGrow: 1,
    flexDirection: 'row',
    width: '200%',
    willChange: 'transform',
  } as ViewStyle,
  week: {
    width: '50%',
    paddingHorizontal: 10,
    gap: 8,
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
  classBoxCanceled: {
    backgroundColor: colors.hairline,
  },
  classBoxStarted: {
    backgroundColor: 'transparent',
    opacity: 0.75,
  },
  crossedOut: {
    textDecorationLine: 'line-through',
  },
  canceledText: {
    color: colors.playingCardRed,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    lineHeight: 15,
    marginTop: 2,
  },
  dayCanceled: {
    marginTop: 0,
    paddingHorizontal: 2,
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

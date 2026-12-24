import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { dayHasContent, WeekDay } from '../data/content';
import { useTour } from '../context/TourContext';
import { colors, fonts } from '../theme';

type Props = {
  week: WeekDay[];
  selectedIndex: number;
  onSelect: (index: number) => void;
  isUnlocked: (index: number) => boolean;
  isCompleted: (index: number) => boolean;
  // Round 46: true for Wednesday only when a real released scheduled week
  // covers this strip's week — that cell shows "COW" instead of "REST" or
  // the ordinary blank third line (Round 111 dropped the old per-day
  // position counter that used to live there). Omitted entirely by every
  // caller that isn't a Mon-Sun week (the booking strip), where it's
  // simply never true.
  isCowDayAt?: (index: number) => boolean;
};

export function DateStrip({
  week,
  selectedIndex,
  onSelect,
  isUnlocked,
  isCompleted,
  isCowDayAt,
}: Props) {
  const { registerTarget } = useTour();

  const cells = week.map((day, index) => {
    const selected = index === selectedIndex;
    const cowDay = isCowDayAt?.(index) ?? false;
    const hasContent = dayHasContent(day) || cowDay;
    const locked = hasContent && !cowDay && !isUnlocked(index);
    const completed = hasContent && !cowDay && isCompleted(index);

    return (
      <Pressable
        key={index}
        onPress={() => onSelect(index)}
        testID={`date-strip-cell-${index}`}
        style={[
          styles.cell,
          day.isToday && !selected && styles.cellToday,
          selected && styles.cellSelected,
          !hasContent && styles.cellRest,
        ]}
      >
        <Text style={[styles.dayLabel, selected && styles.textSelected, !hasContent && !selected && styles.textDim]}>
          {day.label}
        </Text>
        <Text style={[styles.dateNumber, selected && styles.textSelected, !hasContent && !selected && styles.textDim]}>
          {day.dateNumber}
        </Text>
        {locked ? (
          <Ionicons name="lock-closed" size={11} color={selected ? colors.white : colors.textMuted} />
        ) : completed ? (
          <Ionicons name="checkmark" size={13} color={selected ? colors.white : colors.gold} />
        ) : cowDay ? (
          <Text style={[styles.cowLabel, selected && styles.textSelected]}>COW</Text>
        ) : (
          // Round 111: the old per-day position counter ("1/4", "2/4" ...)
          // is gone -- tapping a day now highlights its own THIS WEEK row
          // directly, so the count never added anything a member needed.
          // This Text still renders (empty, for an ordinary open day) so
          // the chip's own height stays exactly what it already was --
          // the same reserved line REST already rendered into, keeping
          // every chip in the row, Wednesday's COW chip included, the
          // identical height with no gap left where the counter used to be.
          <Text style={[styles.fractionLabel, selected && styles.textSelected, !hasContent && !selected && styles.textDim]}>
            {!hasContent ? 'REST' : ''}
          </Text>
        )}
      </Pressable>
    );
  });

  return (
    <View style={styles.row} ref={registerTarget('date-strip')} testID="date-strip">
      {cells}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: colors.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.hairline,
    padding: 6,
    marginBottom: 16,
  },
  cell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    marginHorizontal: 2,
    borderRadius: 8,
  },
  cellToday: {
    borderWidth: 1,
    borderColor: colors.green,
  },
  cellSelected: {
    backgroundColor: colors.green,
  },
  cellRest: {
    opacity: 0.7,
  },
  dayLabel: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 10,
    letterSpacing: 0.5,
  },
  dateNumber: {
    color: colors.text,
    fontFamily: fonts.bodyBold,
    fontSize: 15,
    marginVertical: 2,
  },
  textSelected: {
    color: colors.white,
  },
  textDim: {
    color: colors.textMuted,
  },
  fractionLabel: {
    color: colors.green,
    fontFamily: fonts.labelSemiBold,
    fontSize: 10,
  },
  cowLabel: {
    color: colors.gold,
    fontFamily: fonts.labelBold,
    fontSize: 10,
    letterSpacing: 0.3,
  },
});

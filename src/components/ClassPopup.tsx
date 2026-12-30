import React, { useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppModal } from './AppModal';
import { AppPressable } from './AppPressable';
import { SafeAreaBottomFill } from './SafeAreaBottomFill';
import { useClassBookingData } from '../context/ClassBookingContext';
import { CLASS_DESCRIPTIONS, ClassRow, classStart } from '../data/schedule';
import { formatDateKey, WeekDay } from '../data/content';
import { useRedrawAt } from '../lib/useRedrawAt';
import { useClassBooking } from '../lib/useClassBooking';
import { colors, fonts } from '../theme';

type Props = {
  day: WeekDay;
  row: ClassRow;
  onClose: () => void;
  // Where the popup's top edge is on the screen, once it is drawn.
  onTop?: (y: number) => void;
};

// One class from the Boathouse Schedule, at the bottom of the screen with the
// schedule still showing behind it. SIGN UP is the same useClassBooking() flow
// every other screen uses. The X and a tap on the dimmed schedule both only
// close it.
export function ClassPopup({ day, row, onClose, onTop }: Props) {
  const sheet = useRef<View>(null);
  const { getSession, getMyBooking } = useClassBookingData();
  const { handleSignUp, handleCancel, canCancel, isFull } = useClassBooking();

  const weekdayName = day.date.toLocaleDateString('en-US', { weekday: 'long' });
  const monthDay = day.date.toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
  const session = getSession(row.id, formatDateKey(day.date));
  const startsAt = classStart(day.date, row, session);
  useRedrawAt(startsAt);
  const inertLabel = startsAt <= Date.now()
    ? 'CLASS STARTED'
    : !session
    ? 'NOT YET AVAILABLE'
    : session.canceled
      ? 'CLASS CANCELED'
    : isFull(session)
      ? 'CLASS FULL'
      : null;
  const booked = !!session && !session.canceled && !!getMyBooking(session.id);
  const label = `${row.className} · ${weekdayName} · ${row.time}`;

  return (
    <AppModal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} testID="class-popup-backdrop">
        <Pressable
          ref={sheet}
          style={styles.sheet}
          onPress={() => {}}
          onLayout={() => sheet.current?.measureInWindow((_x, y) => onTop?.(y))}
          testID="class-popup"
        >
          <View style={styles.header}>
            <Text style={styles.heading} testID="class-popup-title">
              {weekdayName.toUpperCase()}, {monthDay.toUpperCase()}
            </Text>
            <AppPressable
              style={styles.closeButton}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close"
              testID="class-popup-close"
            >
              <Ionicons name="close" size={24} color={colors.green} />
            </AppPressable>
          </View>

          <ScrollView style={styles.details} contentContainerStyle={styles.detailsContent}>
            <View style={styles.nameRow}>
              <Text style={styles.className}>{row.className}</Text>
              <Text style={styles.classTime}>{row.time}</Text>
            </View>
            <Text style={styles.classType}>{row.classType}</Text>
            {!!CLASS_DESCRIPTIONS[row.className] && (
              <Text style={styles.classDescription}>{CLASS_DESCRIPTIONS[row.className]}</Text>
            )}
          </ScrollView>

          {session && booked ? (
            <View style={styles.bookedRow}>
              <View style={styles.bookedTag} testID="class-popup-booked">
                <Ionicons name="checkmark-circle" size={20} color={colors.green} />
                <Text style={styles.bookedText}>YOU'RE BOOKED</Text>
              </View>
              {canCancel(session) && (
                <AppPressable
                  style={styles.cancelButton}
                  onPress={() => handleCancel(session, onClose)}
                  testID="class-popup-cancel"
                >
                  <Text style={styles.cancelButtonText}>CANCEL MY SPOT</Text>
                </AppPressable>
              )}
            </View>
          ) : session && !inertLabel ? (
            <AppPressable
              style={styles.signUpButton}
              onPress={() => handleSignUp(session, label)}
              testID="class-popup-signup"
            >
              <Text style={styles.signUpButtonText}>SIGN UP</Text>
            </AppPressable>
          ) : (
            <View style={[styles.signUpButton, styles.signUpButtonInert]} testID="class-popup-inert">
              <Text style={styles.signUpButtonTextInert}>{inertLabel}</Text>
            </View>
          )}
          <SafeAreaBottomFill nativeID="class-popup-safe-area-fill" backgroundColor={colors.card} />
        </Pressable>
      </Pressable>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(18,33,28,0.55)',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  sheet: {
    width: '100%',
    maxWidth: 560,
    maxHeight: '50%',
    backgroundColor: colors.card,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 8,
    gap: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  heading: {
    flex: 1,
    color: colors.green,
    fontFamily: fonts.headline,
    fontSize: 28,
    lineHeight: 30,
    letterSpacing: 0.5,
  },
  closeButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Gives way first if large text ever needs more than half the screen.
  details: {
    flexGrow: 0,
    flexShrink: 1,
  },
  detailsContent: {
    gap: 5,
  },
  nameRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: 10,
  },
  className: {
    color: colors.text,
    fontFamily: fonts.bodyBold,
    fontSize: 19,
    flex: 1,
  },
  classTime: {
    color: colors.text,
    fontFamily: fonts.labelSemiBold,
    fontSize: 17,
  },
  classType: {
    color: colors.green,
    fontFamily: fonts.labelSemiBold,
    fontSize: 13,
    letterSpacing: 0.5,
  },
  classDescription: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 21,
  },
  bookedRow: {
    gap: 12,
  },
  bookedTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  bookedText: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 17,
    letterSpacing: 0.8,
  },
  cancelButton: {
    borderWidth: 1.5,
    borderColor: colors.scoreboardRed,
    borderRadius: 8,
    paddingVertical: 13,
    alignItems: 'center',
  },
  cancelButtonText: {
    color: colors.scoreboardRed,
    fontFamily: fonts.labelBold,
    fontSize: 15,
    letterSpacing: 1,
  },
  signUpButton: {
    backgroundColor: colors.green,
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: 'center',
  },
  signUpButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 15,
    letterSpacing: 1,
  },
  signUpButtonInert: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  signUpButtonTextInert: {
    color: colors.textMuted,
    fontFamily: fonts.labelBold,
    fontSize: 15,
    letterSpacing: 1,
  },
});

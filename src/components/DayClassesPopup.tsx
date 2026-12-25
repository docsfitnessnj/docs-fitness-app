import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppModal } from './AppModal';
import { AppPressable } from './AppPressable';
import { ClassSession, useClassBookingData } from '../context/ClassBookingContext';
import { CLASS_DESCRIPTIONS, ClassRow } from '../data/schedule';
import { formatDateKey, WeekDay } from '../data/content';
import { useClassBooking } from '../lib/useClassBooking';
import { colors, fonts } from '../theme';

type Props = {
  day: WeekDay | null;
  rows: ClassRow[];
  onClose: () => void;
};

// FIX ROUND: replaces the old "tap a day -> close this screen, jump to
// the Community tab's day view" dead end (which only ever worked at all
// for a Boathouse-trained member, and even then landed somewhere else
// entirely) with a real popup, right on the grid, listing every class
// the tapped day actually has. SIGN UP funnels into the exact same
// useClassBooking() flow DayPanel/IdentitySidebar already use -- same
// tier gating, same server-side enforcement, nothing reinvented here.
// Same nested-Pressable backdrop convention as AlertHost.tsx (Round 25):
// the X and a backdrop tap both call the identical `onClose`, neither
// ever reaches SIGN UP's own handler.
export function DayClassesPopup({ day, rows, onClose }: Props) {
  const { getSession, getMyBooking } = useClassBookingData();
  const { handleSignUp, isFull } = useClassBooking();

  if (!day) return null;

  const dateKey = formatDateKey(day.date);
  const weekdayName = day.date.toLocaleDateString('en-US', { weekday: 'long' });
  const monthDay = day.date.toLocaleDateString('en-US', { month: 'long', day: 'numeric' });

  return (
    <AppModal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} testID="day-classes-backdrop">
        <Pressable style={styles.sheet} onPress={() => {}} testID="day-classes-sheet">
          <View style={styles.header}>
            <Text style={styles.heading} testID="day-classes-title">
              {weekdayName.toUpperCase()}, {monthDay.toUpperCase()}
            </Text>
            <AppPressable
              style={styles.closeButton}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close"
              testID="day-classes-close"
            >
              <Ionicons name="close" size={24} color={colors.green} />
            </AppPressable>
          </View>

          {/* Three classes can be taller than a small phone: the list scrolls
              inside the box, under the day's name and the X. */}
          <ScrollView style={styles.list} contentContainerStyle={styles.listContent} testID="day-classes-list">
          {rows.map((row) => {
            const session: ClassSession | undefined = getSession(row.id, dateKey);
            const alreadyBooked = session ? !!getMyBooking(session.id) : false;
            const full = session ? isFull(session) : false;
            const label = `${row.className} · ${weekdayName} · ${row.time}`;
            return (
              <View key={row.id} style={styles.classRow} testID={`day-classes-row-${row.id}`}>
                <View style={styles.classRowHeader}>
                  <Text style={styles.className}>{row.className}</Text>
                  <Text style={styles.classTime}>{row.time}</Text>
                </View>
                <Text style={styles.classType}>{row.classType}</Text>
                {!!CLASS_DESCRIPTIONS[row.className] && (
                  <Text style={styles.classDescription}>{CLASS_DESCRIPTIONS[row.className]}</Text>
                )}
                {!session ? (
                  <View style={[styles.signUpButton, styles.signUpButtonInert]} testID={`day-classes-unavailable-${row.id}`}>
                    <Text style={styles.signUpButtonTextInert}>NOT YET AVAILABLE</Text>
                  </View>
                ) : alreadyBooked ? (
                  <View style={[styles.signUpButton, styles.signUpButtonInert]} testID={`day-classes-booked-${row.id}`}>
                    <Text style={styles.signUpButtonTextInert}>YOU'RE SIGNED UP</Text>
                  </View>
                ) : full ? (
                  <View style={[styles.signUpButton, styles.signUpButtonInert]} testID={`day-classes-full-${row.id}`}>
                    <Text style={styles.signUpButtonTextInert}>CLASS FULL</Text>
                  </View>
                ) : (
                  <AppPressable
                    style={styles.signUpButton}
                    onPress={() => handleSignUp(session, label)}
                    testID={`day-classes-signup-${row.id}`}
                  >
                    <Text style={styles.signUpButtonText}>SIGN UP</Text>
                  </AppPressable>
                )}
              </View>
            );
          })}
          </ScrollView>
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
    justifyContent: 'center',
    padding: 12,
  },
  // Most of the screen, whatever the day holds.
  sheet: {
    width: '100%',
    maxWidth: 560,
    height: '88%',
    backgroundColor: colors.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.hairline,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 20,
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
  list: {
    flex: 1,
  },
  listContent: {
    gap: 20,
  },
  classRow: {
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
    paddingTop: 18,
    gap: 5,
  },
  classRowHeader: {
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
    marginBottom: 8,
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

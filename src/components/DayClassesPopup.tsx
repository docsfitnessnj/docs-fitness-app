import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppModal } from './AppModal';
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
          <Pressable style={styles.closeButton} onPress={onClose} hitSlop={8} testID="day-classes-close">
            <Ionicons name="close" size={20} color={colors.textMuted} />
          </Pressable>
          <Text style={styles.heading}>
            {weekdayName.toUpperCase()}, {monthDay.toUpperCase()}
          </Text>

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
                  <Pressable
                    style={styles.signUpButton}
                    onPress={() => handleSignUp(session, label)}
                    testID={`day-classes-signup-${row.id}`}
                  >
                    <Text style={styles.signUpButtonText}>SIGN UP</Text>
                  </Pressable>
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
    padding: 24,
  },
  sheet: {
    width: '100%',
    maxWidth: 360,
    maxHeight: '92%',
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.hairline,
    padding: 22,
    paddingTop: 44,
    gap: 16,
  },
  closeButton: {
    position: 'absolute',
    top: 14,
    right: 14,
    zIndex: 1,
  },
  heading: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 20,
    letterSpacing: 0.5,
  },
  list: {
    flexGrow: 0,
    flexShrink: 1,
  },
  listContent: {
    gap: 16,
  },
  classRow: {
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
    paddingTop: 14,
    gap: 4,
  },
  classRowHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  className: {
    color: colors.text,
    fontFamily: fonts.bodyBold,
    fontSize: 16,
    flex: 1,
  },
  classTime: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 13,
  },
  classType: {
    color: colors.green,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    letterSpacing: 0.5,
  },
  classDescription: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 6,
  },
  signUpButton: {
    backgroundColor: colors.green,
    borderRadius: 8,
    paddingVertical: 11,
    alignItems: 'center',
  },
  signUpButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 13,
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
    fontSize: 13,
    letterSpacing: 1,
  },
});

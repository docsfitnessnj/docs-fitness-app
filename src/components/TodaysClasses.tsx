import { dateFormatter } from '../lib/dateFormat';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppPressable } from './AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { useClassBookingData } from '../context/ClassBookingContext';
import { useMembership } from '../context/MembershipContext';
import { formatDateKey, formatFullDate } from '../data/content';
import { classesForDate, classStart, LOCATION_NAME, rowsForDate } from '../data/schedule';
import { LOCATION_MAPS_URL } from '../lib/links';
import { ExternalLinkPressable } from './ExternalLinkPressable';
import { useIsDesktop } from '../lib/responsive';
import { openFullSchedule } from '../lib/scheduleModal';
import { useRedrawAt } from '../lib/useRedrawAt';
import { useClassBooking } from '../lib/useClassBooking';
import { colors, fonts } from '../theme';

const DAYS_TO_LOOK_AHEAD = 21;

// Today's classes with their sign up buttons, for members who book in
// person. A class leaves the card once it starts. With none left today (or on a
// Sunday, a holiday) it is the next day that has some. Any other day is booked from the full schedule.
export function TodaysClasses() {
  const { handleSignUp: signUpForClass, handleCancel: cancelClass, canCancel, isFull } = useClassBooking();
  const { sessions, loading, getMyBooking } = useClassBookingData();
  const { hasActivePack, tenPackClassesRemaining } = useMembership();
  const isDesktop = useIsDesktop();

  // Read from the real sessions, so a day the gym is closed is skipped. Until
  // they load, the weekly timetable says which day it will be.
  const today = new Date();
  const now = today.getTime();
  const startsOn = (d: Date) =>
    (loading
      ? rowsForDate(d).map((row) => classStart(d, row))
      : sessions.filter((s) => s.dateKey === formatDateKey(d)).map((s) => s.startAt)
    ).filter((start) => start > now);
  let date: Date | null = null;
  let daysAway = 0;
  for (let i = 0; i < DAYS_TO_LOOK_AHEAD; i++) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
    if (startsOn(d).length > 0) {
      date = d;
      daysAway = i;
      break;
    }
  }
  // At the next start, or at midnight, when TOMORROW becomes TODAY.
  const midnight = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1).getTime();
  useRedrawAt(Math.min(midnight, ...(date ? startsOn(date) : [])));
  const scheduleButton = (
    <AppPressable style={styles.scheduleButton} onPress={openFullSchedule} testID="see-full-schedule">
      <Ionicons name="calendar-outline" size={16} color={colors.green} />
      <Text style={styles.scheduleButtonText}>SEE FULL WEEKLY SCHEDULE</Text>
    </AppPressable>
  );
  if (!date) return <View testID="todays-classes">{scheduleButton}</View>;

  const weekdayName = dateFormatter({ weekday: 'long' }).format(date);

  return (
    <View testID="todays-classes">
      <Text style={[styles.dateHeading, isDesktop && styles.dateHeadingDesktop]} testID="todays-classes-date">
        {daysAway === 0 ? 'TODAY · ' : daysAway === 1 ? 'TOMORROW · ' : ''}
        {formatFullDate(date).toUpperCase()}
      </Text>
      <View style={styles.card} testID="todays-classes-card">
        <Text style={[styles.cardHeading, isDesktop && styles.cardHeadingDesktop]}>
          DOC'S FITNESS GROUP TRAINING (IN PERSON)
        </Text>
        {hasActivePack && (
          <Text style={styles.packClassesLeft} testID="pack-classes-left">
            <Text style={styles.packClassesLeftNumber}>{tenPackClassesRemaining ?? 0}</Text>
            <Text style={styles.packClassesLeftRest}> OF 10 CLASSES LEFT</Text>
          </Text>
        )}
        {classesForDate(date, sessions).map(({ row, session }) => {
          if (!session || session.startAt <= now) return null;
          const label = `${row.className} · ${weekdayName} · ${row.time}`;
          const canceled = session.canceled;
          const myBooking = canceled ? undefined : getMyBooking(session.id);
          const full = isFull(session);
          if (session.isGuestClass) {
            return (
              <View key={row.id} style={[styles.pilatesCard, !!myBooking && styles.bookedBox, canceled && styles.canceledBox]} testID="pilates-class-row">
                <View style={{ flex: 1 }}>
                  <Text style={[styles.pilatesTag, !!myBooking && styles.bookedWhite, canceled && styles.canceledGray]}>SEPARATE CLASS · NOT INCLUDED IN ANY DOC'S MEMBERSHIP</Text>
                  <Text style={[styles.classTime, !!myBooking && styles.bookedWhite, canceled && styles.canceledGray]}>
                    {row.time} · <Text style={canceled && styles.crossedOut}>{row.className}</Text>
                  </Text>
                  {canceled && <Text style={styles.canceledText}>CLASS CANCELED</Text>}
                  <Text style={[styles.classMeta, !!myBooking && styles.bookedWhite]}>{row.classType}</Text>
                  <ExternalLinkPressable href={LOCATION_MAPS_URL} hitSlop={4}>
                    <Text style={[styles.classLocation, !!myBooking && styles.bookedWhite]}>{LOCATION_NAME}</Text>
                  </ExternalLinkPressable>
                </View>
                {canceled ? null : myBooking ? (
                  <View style={styles.signedUpWrap}>
                    <View style={styles.signedUpBadge}>
                      <Ionicons name="checkmark-circle" size={16} color={colors.white} />
                      <Text style={styles.signedUpBadgeText}>YOU'RE BOOKED</Text>
                    </View>
                    {canCancel(session) && (
                      <AppPressable
                        style={styles.cancelPill}
                        onPress={() => cancelClass(session)}
                        testID="cancel-class-pilates"
                      >
                        <Text style={styles.cancelPillText}>CANCEL MY SPOT</Text>
                      </AppPressable>
                    )}
                  </View>
                ) : (
                  <AppPressable
                    style={styles.signUpPill}
                    pressedStyle={styles.signUpPillPressed}
                    onPress={() => signUpForClass(session, label)}
                    testID="sign-up-pilates"
                  >
                    <Text style={styles.signUpPillText}>BOOK · ${((session.priceCents ?? 2000) / 100).toFixed(0)}</Text>
                  </AppPressable>
                )}
              </View>
            );
          }
          return (
            <View
              key={row.id}
              style={[styles.classRow, !!myBooking && styles.bookedBox, canceled && styles.canceledBox]}
              testID={`class-row-${row.id}`}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.classTime, !!myBooking && styles.bookedWhite, canceled && styles.canceledGray]}>
                  {row.time} · <Text style={canceled && styles.crossedOut}>{row.className}</Text>
                </Text>
                {canceled && <Text style={styles.canceledText}>CLASS CANCELED</Text>}
                <Text style={[styles.classMeta, !!myBooking && styles.bookedWhite]}>{row.classType}</Text>
                <ExternalLinkPressable href={LOCATION_MAPS_URL} hitSlop={4}>
                  <Text style={[styles.classLocation, !!myBooking && styles.bookedWhite]}>{LOCATION_NAME}</Text>
                </ExternalLinkPressable>
              </View>
              {canceled ? null : myBooking ? (
                <View style={styles.signedUpWrap}>
                  <View style={styles.signedUpBadge}>
                    <Ionicons name="checkmark-circle" size={16} color={colors.white} />
                    <Text style={styles.signedUpBadgeText}>YOU'RE BOOKED</Text>
                  </View>
                  {canCancel(session) && (
                    <AppPressable
                      style={styles.cancelPill}
                      onPress={() => cancelClass(session)}
                      testID={`cancel-class-${row.id}`}
                    >
                      <Text style={styles.cancelPillText}>CANCEL MY SPOT</Text>
                    </AppPressable>
                  )}
                </View>
              ) : (
                // Full is a dead end, not a flow — no waitlist, no tap at
                // all once a session is at capacity. `disabled` is the
                // real enforcement (RN Pressable never fires onPress nor
                // shows a pressed state while disabled); the grayed style
                // is just what makes that legible at a glance.
                <AppPressable
                  style={[styles.signUpPill, full && styles.signUpPillFull]}
                  pressedStyle={styles.signUpPillPressed}
                  onPress={() => signUpForClass(session, label)}
                  disabled={full}
                  testID={`sign-up-${row.id}`}
                >
                  <Text style={[styles.signUpPillText, full && styles.signUpPillTextFull]}>
                    {full ? 'CLASS FULL' : 'SIGN UP'}
                  </Text>
                </AppPressable>
              )}
            </View>
          );
        })}
      </View>

      {scheduleButton}
    </View>
  );
}

const styles = StyleSheet.create({
  dateHeading: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 19,
    lineHeight: 23,
    letterSpacing: 0.5,
    marginBottom: 10,
  },
  dateHeadingDesktop: {
    fontSize: 22,
    lineHeight: 26,
  },
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    padding: 18,
    marginBottom: 18,
  },
  cardHeading: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 22,
    letterSpacing: 0.5,
    marginBottom: 12,
  },
  cardHeadingDesktop: {
    fontSize: 26,
  },
  // Quiet, condensed-caps line under the card heading — only the number is
  // gold, so it reads at a glance without competing with the heading above
  // it or the SIGN UP pills below.
  packClassesLeft: {
    marginBottom: 10,
  },
  packClassesLeftNumber: {
    color: colors.gold,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 0.8,
  },
  packClassesLeftRest: {
    color: colors.textMuted,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 0.8,
  },
  classRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.background,
  },
  // A class this member has booked.
  bookedBox: {
    backgroundColor: colors.green,
    borderColor: colors.green,
    borderBottomWidth: 0,
    borderRadius: 10,
    paddingHorizontal: 12,
    marginVertical: 6,
  },
  bookedWhite: {
    color: colors.white,
  },
  // A class the gym canceled: still here, and nothing to tap.
  canceledBox: {
    backgroundColor: colors.hairline,
    borderColor: colors.hairline,
    borderBottomWidth: 0,
    borderRadius: 10,
    paddingHorizontal: 12,
    marginVertical: 6,
  },
  canceledGray: {
    color: colors.textMuted,
  },
  crossedOut: {
    textDecorationLine: 'line-through',
  },
  canceledText: {
    color: colors.playingCardRed,
    fontFamily: fonts.labelBold,
    fontSize: 14,
    letterSpacing: 0.8,
    marginTop: 2,
  },
  classTime: {
    color: colors.text,
    fontFamily: fonts.bodyBold,
    fontSize: 15,
  },
  classMeta: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 12,
    marginTop: 2,
  },
  classLocation: {
    color: colors.green,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    letterSpacing: 0.3,
    textDecorationLine: 'underline',
    marginTop: 3,
  },
  signUpPill: {
    backgroundColor: colors.green,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  signUpPillPressed: {
    backgroundColor: colors.greenDeep,
  },
  signUpPillText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 11,
    letterSpacing: 0.8,
  },
  // Inert dead-end state — grayed, no press feedback (the `disabled` prop
  // itself is what actually blocks the tap; this is just what makes that
  // legible at a glance).
  signUpPillFull: {
    backgroundColor: colors.hairline,
  },
  signUpPillTextFull: {
    color: colors.textMuted,
  },
  signedUpWrap: {
    alignItems: 'flex-end',
    gap: 6,
  },
  signedUpBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  signedUpBadgeText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 14,
    letterSpacing: 0.8,
  },
  pilatesCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: colors.gold,
    borderRadius: 10,
    padding: 12,
    marginTop: 10,
  },
  pilatesTag: {
    color: colors.gold,
    fontFamily: fonts.labelBold,
    fontSize: 9,
    letterSpacing: 0.4,
    marginBottom: 4,
  },
  cancelPill: {
    borderWidth: 1,
    borderColor: colors.white,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  cancelPillText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 10,
    letterSpacing: 0.5,
  },
  scheduleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 46,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.green,
    backgroundColor: colors.card,
    marginBottom: 18,
  },
  scheduleButtonText: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
});

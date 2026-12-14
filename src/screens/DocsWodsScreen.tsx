import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import { ScreenContainer } from '../components/ScreenContainer';
import { DateStrip } from '../components/DateStrip';
import { LockedDayCard } from '../components/LockedDayCard';
import { ScheduledReleaseCountdown } from '../components/ScheduledReleaseCountdown';
import { LogResultsModal } from '../components/LogResultsModal';
import { WorkoutVideoBreakdown } from '../components/WorkoutVideoBreakdown';
import { MovementLookupList } from '../components/movement/MovementLookupList';
import { useMembership } from '../context/MembershipContext';
import { useScheduledContent } from '../context/ScheduledContentContext';
import { useWorkoutLog } from '../context/WorkoutLogContext';
import {
  filterWodNotesForMembers,
  formatFullDate,
  getWeekFromMonday,
  isDayWodUnlocked,
  isSameDay,
  movementAlreadyNumbered,
  shouldNumberMovements,
  STEADY_STATE_SATURDAY_KEY,
  STEADY_STATE_SATURDAY_NAME,
  SUNDAY_SETUP_NAME,
} from '../data/content';
import { openCompletionShareCard } from '../lib/completionShareCard';
import { navigateToTab } from '../lib/navigationRef';
import { openMovementVault } from '../lib/movementVaultModal';
import {
  isCowDayFor,
  releasedWeekMonday,
  revealLabelFor,
  useIsCowDay,
  useSteadyStateSaturday,
  useSundaySetup,
  useTomorrowsWorkoutHidden,
  useWeekdayWod,
} from '../lib/weekendContent';
import { colors, fonts } from '../theme';

function RestDay() {
  return (
    <View style={styles.lockedCard}>
      <Ionicons name="moon-outline" size={26} color={colors.textMuted} />
      <Text style={styles.lockedText}>Rest day. Recover up. You'll need it.</Text>
    </View>
  );
}

export default function DocsWodsScreen() {
  const { wodAccessLevel, cowsAccess } = useMembership();
  const { isCompleted, toggleCompleted, writeError, clearWriteError } = useWorkoutLog();
  const [logOpen, setLogOpen] = useState(false);

  // FIX ROUND: follow the released scheduled week's own Monday, not the
  // literal calendar week -- see weekendContent.ts's own releasedWeekMonday
  // for the full reasoning. `scheduledLoading` is this context's own
  // first-load-only flag (never true again after its first resolve, see
  // ScheduledContentContext's own hasLoadedOnceRef) -- used below to hold
  // off consuming a jumpToDate param until the real released week (not
  // whatever fallback Monday rendered before it loaded) is actually known.
  const { currentWeek: scheduledCurrentWeek, loading: scheduledLoading } = useScheduledContent();
  const monday = releasedWeekMonday(scheduledCurrentWeek);
  const mondayTime = monday.getTime();
  const week = useMemo(() => getWeekFromMonday(monday), [mondayTime]);
  const todayIndex = week.findIndex((d) => d.isToday);
  const defaultIndex = todayIndex >= 0 && isDayWodUnlocked(week[todayIndex], wodAccessLevel) ? todayIndex : 0;

  const [selectedIndex, setSelectedIndex] = useState(defaultIndex);

  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const jumpToDate: number | undefined = route.params?.jumpToDate;

  // The released week's own Monday can change identity AFTER this screen
  // has already mounted -- not just from a real Sunday 6pm ET release
  // firing mid-session (nothing refetches scheduled_weeks spontaneously for
  // that), but every ordinary cold load too: App.tsx's own loading gate
  // does NOT wait on ScheduledContentContext (see ResponsiveShell), so this
  // screen's very first render can compute `monday` from the safe fallback
  // (today's literal calendar Monday) before the real released week has
  // resolved. Re-sync the selected day to the new week's own "today" the
  // moment that identity genuinely changes -- but only when there's no
  // jumpToDate pending, since the effect below owns re-targeting a pending
  // deep link once `week` is correct, and must not be raced against.
  const mondayRef = useRef(mondayTime);
  useEffect(() => {
    if (mondayRef.current === mondayTime) return;
    mondayRef.current = mondayTime;
    if (jumpToDate != null) return;
    const idx = week.findIndex((d) => d.isToday);
    setSelectedIndex(idx >= 0 && isDayWodUnlocked(week[idx], wodAccessLevel) ? idx : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mondayTime]);

  // Mirrors CommunityScreen's own `jumpToDate` param -- a search WOD
  // result, the pinned Sunday Drop release post, or a THIS WEEK card row
  // all resolve the target day to an absolute date and navigate here with
  // it (see navigateToTab('DocsWods', { jumpToDate })) so the result lands
  // on that exact workout, not just whichever day this screen would
  // otherwise default to. Gated on `scheduledLoading` -- consuming a
  // jumpToDate against `week` before the real released week has resolved
  // would search the wrong (fallback) week and silently fail to find a day
  // that's genuinely in the new one, which is exactly the Sunday-evening
  // mismatch this round exists to fix.
  useEffect(() => {
    if (jumpToDate == null) return;
    if (scheduledLoading) return;
    const target = new Date(jumpToDate);
    const index = week.findIndex((d) => isSameDay(d.date, target));
    if (index >= 0) setSelectedIndex(index);
    navigation.setParams({ jumpToDate: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpToDate, week, scheduledLoading]);

  const isUnlocked = (index: number) => isDayWodUnlocked(week[index], wodAccessLevel);

  const selectedDay = week[selectedIndex];
  const wod = useWeekdayWod(selectedDay);
  const isCowDay = useIsCowDay(selectedDay);
  const revealedTomorrow = useTomorrowsWorkoutHidden(selectedDay);
  const isSaturday = selectedDay.weekendKind === 'saturday';
  const isSunday = selectedDay.weekendKind === 'sunday';

  // CHECKPOINT 6, item 4: landing on COW day goes straight to the DOC'S
  // COWS tab -- never the in-between "IT'S COW DAY" card. Tapping the
  // date strip's own COW cell is intercepted before selectedIndex ever
  // changes (see handleSelectDay below), but the selected day can still
  // resolve to COW day by default (e.g. "today" is Wednesday) -- this
  // effect closes that path too, so the card is unreachable either way.
  useEffect(() => {
    if (isCowDay && cowsAccess) {
      navigateToTab('DocsCows');
    }
  }, [isCowDay, cowsAccess]);
  const saturdayContent = useSteadyStateSaturday(selectedDay.date);
  const sundaySetup = useSundaySetup(selectedDay.date);
  const dayKey = wod?.key ?? (isSaturday ? STEADY_STATE_SATURDAY_KEY : `rest-${selectedIndex}`);
  const isComplete = wod ? isCompleted(dayKey) : isSaturday ? isCompleted(STEADY_STATE_SATURDAY_KEY) : false;

  // FIX ROUND item 3: the exact copy for a locked WOD day's own "[DAY] ·
  // [WORKOUT NAME]" line, real regardless of lock state (useWeekdayWod
  // never itself gates on access -- locking is a UI-only concern) and
  // real regardless of which real content type the day holds (a weekday
  // WOD, Steady State Saturday, or Sunday Setup).
  const lockedDayLabelFull = selectedDay.date.toLocaleDateString('en-US', { weekday: 'long' }).toUpperCase();
  const lockedDayName = wod?.title ?? (isSaturday ? STEADY_STATE_SATURDAY_NAME : isSunday ? SUNDAY_SETUP_NAME : '');

  const toggleComplete = () => {
    // Round 33: THE COMPLETION SHARE CARD opens only on the incomplete ->
    // complete transition, never on un-completing -- `isComplete` above
    // already reflects the PRE-toggle state.
    const wasComplete = isComplete;
    if (wod) {
      toggleCompleted(dayKey, wod.title, formatFullDate(selectedDay.date), selectedDay.date.getTime());
      if (!wasComplete) openCompletionShareCard({ kind: 'wod', title: wod.title, date: selectedDay.date });
    } else if (isSaturday) {
      toggleCompleted(dayKey, STEADY_STATE_SATURDAY_NAME, formatFullDate(selectedDay.date), selectedDay.date.getTime());
      if (!wasComplete) openCompletionShareCard({ kind: 'wod', title: STEADY_STATE_SATURDAY_NAME, date: selectedDay.date });
    }
  };

  // CHECKPOINT 6, item 4: tapping the COW day cell in the date strip goes
  // straight to the DOC'S COWS tab instead of ever selecting it here -- but
  // only for an account that actually has COW access. A Dockside/locked
  // account still needs to SELECT the day so the existing locked-day card
  // below (gated on cowsAccess, ACCESS ROUND) renders in place; navigating
  // away unconditionally would bypass that lock entirely, exactly the bug
  // the ACCESS ROUND's own `cowsAccess` gate on the card was built to close.
  // Matches the identical gating the effect above already uses for the
  // "today defaults to Wednesday" case.
  const handleSelectDay = (index: number) => {
    if (isCowDayFor(week[index], scheduledCurrentWeek) && cowsAccess) {
      navigateToTab('DocsCows');
      return;
    }
    setSelectedIndex(index);
  };

  return (
    <ScreenContainer>
      {writeError && (
        <Pressable onPress={clearWriteError} testID="wod-write-error">
          <Text style={styles.writeErrorText}>{writeError}</Text>
        </Pressable>
      )}
      <DateStrip
        week={week}
        selectedIndex={selectedIndex}
        onSelect={handleSelectDay}
        isUnlocked={isUnlocked}
        isCompleted={(index) => {
          const d = week[index];
          if (d.wod) return isCompleted(d.wod.key);
          if (d.weekendKind === 'saturday') return isCompleted(STEADY_STATE_SATURDAY_KEY);
          return false;
        }}
        isCowDayAt={(index) => isCowDayFor(week[index], scheduledCurrentWeek)}
      />

      <ScheduledReleaseCountdown />

      {isCowDay ? (
        cowsAccess ? null : (
          <LockedDayCard
            line="WEDNESDAY · DOC'S COW"
            body="One challenge. One leaderboard. Every week."
            testIDPrefix="wods-locked-wed"
          />
        )
      ) : !wod && !isSaturday && !isSunday ? (
        <RestDay />
      ) : !isUnlocked(selectedIndex) ? (
        <LockedDayCard
          line={`${lockedDayLabelFull} · ${lockedDayName}`}
          body="Every workout, every week, plus the COW, the Deck of WODs, and Doc's Stories."
          testIDPrefix="wods-locked-day"
        />
      ) : wod ? (
        <View style={styles.card}>
          <View style={styles.cardBody}>
            <Text style={styles.cardLabel}>{formatFullDate(selectedDay.date).toUpperCase()}</Text>
            {revealedTomorrow ? (
              <>
                <View style={styles.divider} />
                <Text style={styles.comingSoonText}>{revealLabelFor(selectedDay)}</Text>
              </>
            ) : (
              <>
                <WorkoutVideoBreakdown videoUrl={wod.videoUrl} name={wod.title} />

                <Text style={styles.cardHeadline}>{wod.title}</Text>

                <View style={styles.divider} />

                {(!!wod.format || wod.moves.length > 0) && (
                  <View style={styles.bodySection}>
                    <Text style={styles.sectionHeading}>WORKOUT</Text>
                    {!!wod.format && <Text style={[styles.bodyText, styles.bodyTextBold]}>{wod.format}</Text>}
                    {wod.moves.length > 0 && (
                      <View style={styles.moveList}>
                        {wod.moves.map((move, index) => {
                          const numbered = shouldNumberMovements(wod.format, wod.numberedList);
                          return (
                            <View key={index} style={styles.moveLineRow} testID={`move-line-${index}`}>
                              {numbered ? (
                                movementAlreadyNumbered(move) ? (
                                  <Text style={styles.moveLineNumber} testID={`move-marker-${index}`} />
                                ) : (
                                  <Text style={styles.moveLineNumber} testID={`move-marker-${index}`}>{index + 1}.</Text>
                                )
                              ) : (
                                <View style={styles.moveLineDot} testID={`move-marker-${index}`} />
                              )}
                              <Text style={styles.moveLineText}>{move}</Text>
                            </View>
                          );
                        })}
                      </View>
                    )}
                  </View>
                )}

                {(!!wod.formatDescription || !!filterWodNotesForMembers(wod.notes)) && (
                  <View style={styles.bodySection}>
                    <Text style={styles.sectionHeading}>HOW TO DO IT</Text>
                    {!!wod.formatDescription && <Text style={styles.bodyText}>{wod.formatDescription}</Text>}
                    {!!filterWodNotesForMembers(wod.notes) && (
                      <Text style={[styles.bodyText, !!wod.formatDescription && styles.bodyTextSpaced]}>
                        {filterWodNotesForMembers(wod.notes)}
                      </Text>
                    )}
                  </View>
                )}

                <View style={styles.buttonRow}>
                  <Pressable
                    style={[styles.completeButton, isComplete && styles.completeButtonDone]}
                    onPress={toggleComplete}
                    testID="complete-circle"
                  >
                    <Text style={[styles.completeButtonText, isComplete && styles.completeButtonTextDone]}>
                      {isComplete ? 'COMPLETED ✓' : 'MARK COMPLETE'}
                    </Text>
                  </Pressable>
                  <Pressable style={styles.logButton} onPress={() => setLogOpen(true)}>
                    <Text style={styles.logButtonText}>LOG RESULTS</Text>
                  </Pressable>
                </View>

                <MovementLookupList movements={wod.moves} returnLabel="WORKOUT" testIDPrefix="wods-lookup" />

                <Pressable
                  style={styles.lookupButton}
                  onPress={() => openMovementVault()}
                  testID="lookup-movement"
                >
                  <Ionicons name="play-circle-outline" size={16} color={colors.textMuted} />
                  <Text style={styles.lookupButtonText}>LOOK UP A MOVEMENT</Text>
                </Pressable>
              </>
            )}
          </View>
        </View>
      ) : isSaturday ? (
        <View style={styles.card}>
          <View style={styles.cardBody}>
            <Text style={styles.cardLabel}>{STEADY_STATE_SATURDAY_NAME}</Text>
            {revealedTomorrow ? (
              <>
                <View style={styles.divider} />
                <Text style={styles.comingSoonText}>{revealLabelFor(selectedDay)}</Text>
              </>
            ) : saturdayContent ? (
              <>
                <WorkoutVideoBreakdown videoUrl={saturdayContent.videoUrl} name={saturdayContent.title} />
                <Text style={styles.cardHeadline}>{saturdayContent.title}</Text>
                <View style={styles.divider} />

                {(!!saturdayContent.format || saturdayContent.movements.length > 0) && (
                  <View style={styles.bodySection}>
                    <Text style={styles.sectionHeading}>WORKOUT</Text>
                    {!!saturdayContent.format && (
                      <Text style={[styles.bodyText, styles.bodyTextBold]}>{saturdayContent.format}</Text>
                    )}
                    {saturdayContent.movements.length > 0 && (
                      <View style={styles.moveList}>
                        {saturdayContent.movements.map((move, index) => {
                          const numbered = shouldNumberMovements(saturdayContent.format, saturdayContent.numberedList);
                          return (
                            <View key={index} style={styles.moveLineRow} testID={`move-line-${index}`}>
                              {numbered ? (
                                movementAlreadyNumbered(move) ? (
                                  <Text style={styles.moveLineNumber} testID={`move-marker-${index}`} />
                                ) : (
                                  <Text style={styles.moveLineNumber} testID={`move-marker-${index}`}>{index + 1}.</Text>
                                )
                              ) : (
                                <View style={styles.moveLineDot} testID={`move-marker-${index}`} />
                              )}
                              <Text style={styles.moveLineText}>{move}</Text>
                            </View>
                          );
                        })}
                      </View>
                    )}
                  </View>
                )}

                {(!!saturdayContent.description || !!filterWodNotesForMembers(saturdayContent.notes)) && (
                  <View style={styles.bodySection}>
                    <Text style={styles.sectionHeading}>HOW TO DO IT</Text>
                    {!!saturdayContent.description && <Text style={styles.bodyText}>{saturdayContent.description}</Text>}
                    {!!filterWodNotesForMembers(saturdayContent.notes) && (
                      <Text style={[styles.bodyText, !!saturdayContent.description && styles.bodyTextSpaced]}>
                        {filterWodNotesForMembers(saturdayContent.notes)}
                      </Text>
                    )}
                  </View>
                )}

                <View style={styles.buttonRow}>
                  <Pressable
                    style={[styles.completeButton, isComplete && styles.completeButtonDone]}
                    onPress={toggleComplete}
                    testID="complete-circle"
                  >
                    <Text style={[styles.completeButtonText, isComplete && styles.completeButtonTextDone]}>
                      {isComplete ? 'COMPLETED ✓' : 'MARK COMPLETE'}
                    </Text>
                  </Pressable>
                  <Pressable style={styles.logButton} onPress={() => setLogOpen(true)}>
                    <Text style={styles.logButtonText}>LOG RESULTS</Text>
                  </Pressable>
                </View>

                <MovementLookupList
                  movements={saturdayContent.movements}
                  returnLabel="WORKOUT"
                  testIDPrefix="wods-lookup-sat"
                />

                <Pressable
                  style={styles.lookupButton}
                  onPress={() => openMovementVault()}
                  testID="lookup-movement-sat"
                >
                  <Ionicons name="play-circle-outline" size={16} color={colors.textMuted} />
                  <Text style={styles.lookupButtonText}>LOOK UP A MOVEMENT</Text>
                </Pressable>
              </>
            ) : (
              <>
                <View style={styles.divider} />
                <Text style={styles.comingSoonText}>Coming this week.</Text>
              </>
            )}
          </View>
        </View>
      ) : (
        <View style={styles.card}>
          <View style={styles.cardBody}>
            <Text style={styles.cardLabel}>{SUNDAY_SETUP_NAME}</Text>
            <View style={styles.divider} />
            {sundaySetup.prepFocus ? (
              <Text style={styles.weekendDescription}>{sundaySetup.prepFocus}</Text>
            ) : (
              <Text style={styles.comingSoonText}>Coming this week.</Text>
            )}
            <View style={styles.quoteBlock}>
              <Text style={styles.quoteText}>"{sundaySetup.quote.text}"</Text>
              <Text style={styles.quoteAttribution}>· {sundaySetup.quote.attribution}</Text>
            </View>
          </View>
        </View>
      )}

      {(wod || (isSaturday && saturdayContent)) && (
        <LogResultsModal
          visible={logOpen}
          onClose={() => setLogOpen(false)}
          dayKey={dayKey}
          workoutTitle={wod ? wod.title : STEADY_STATE_SATURDAY_NAME}
          dateLabel={formatFullDate(selectedDay.date)}
          date={selectedDay.date}
          movements={wod ? wod.moves : saturdayContent!.movements}
        />
      )}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  writeErrorText: {
    color: colors.scoreboardRed,
    fontFamily: fonts.body,
    fontSize: 12,
    marginBottom: 10,
  },
  lockedCard: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    paddingVertical: 48,
    alignItems: 'center',
  },
  lockedText: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 15,
    marginTop: 10,
    textAlign: 'center',
    paddingHorizontal: 24,
  },
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    overflow: 'hidden',
    marginBottom: 24,
  },
  cardBody: {
    padding: 20,
  },
  cardLabel: {
    color: colors.green,
    fontFamily: fonts.labelSemiBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  cardHeadline: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 34,
    letterSpacing: 0.5,
    marginTop: 2,
  },
  divider: {
    height: 1,
    backgroundColor: colors.hairline,
    marginVertical: 14,
  },
  weekendDescription: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 16,
    lineHeight: 22,
    marginBottom: 14,
  },
  comingSoonText: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 16,
  },
  quoteBlock: {
    backgroundColor: colors.background,
    borderLeftWidth: 3,
    borderLeftColor: colors.gold,
    borderRadius: 8,
    padding: 16,
    marginTop: 16,
    marginBottom: 18,
  },
  quoteText: {
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 16,
    lineHeight: 22,
    fontStyle: 'italic',
  },
  quoteAttribution: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 0.3,
    marginTop: 8,
  },
  // CHECKPOINT 6: the WORKOUT/HOW TO DO IT body sections, matching the
  // COW card's own sectionHeading/bodyText visual language exactly (see
  // DocsCowsScreen's ChallengeHero) -- a bold caps green label, then plain
  // body text, no right side reps column and no inline tappable links.
  bodySection: {
    marginTop: 16,
  },
  sectionHeading: {
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
    marginBottom: 8,
  },
  bodyText: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 16,
    lineHeight: 22,
  },
  bodyTextBold: {
    fontFamily: fonts.bodyBold,
  },
  bodyTextSpaced: {
    marginTop: 4,
  },
  moveList: {
    marginTop: 10,
    gap: 6,
  },
  moveLineRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  moveLineDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    marginTop: 9,
    backgroundColor: colors.textMuted,
  },
  // CHECKPOINT 6 TUNE UP 1: a plain "1." style number, same column width
  // regardless of digit count, replacing the bullet dot for a timed
  // interval workout (see shouldNumberMovements()).
  moveLineNumber: {
    width: 22,
    color: colors.textMuted,
    fontFamily: fonts.bodyMedium,
    fontSize: 16,
    lineHeight: 22,
  },
  moveLineText: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 16,
    lineHeight: 22,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 18,
  },
  completeButton: {
    flex: 1,
    backgroundColor: colors.green,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  completeButtonDone: {
    backgroundColor: colors.greenDeep,
  },
  completeButtonText: {
    color: colors.goldBright,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  completeButtonTextDone: {
    color: colors.goldBright,
  },
  logButton: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: colors.green,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  logButtonText: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  lookupButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 10,
    paddingVertical: 10,
  },
  lookupButtonText: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 1,
  },
});

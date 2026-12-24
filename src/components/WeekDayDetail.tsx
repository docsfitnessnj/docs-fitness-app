import { dateFormatter } from '../lib/dateFormat';
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LockedDayCard } from './LockedDayCard';
import { LogResultsModal } from './LogResultsModal';
import { WorkoutVideoBreakdown } from './WorkoutVideoBreakdown';
import { MovementLookupList } from './movement/MovementLookupList';
import { useWorkoutLog } from '../context/WorkoutLogContext';
import {
  combineHowToText,
  filterWodNotesForMembers,
  formatFullDate,
  movementAlreadyNumbered,
  shouldNumberMovements,
  STEADY_STATE_SATURDAY_KEY,
  STEADY_STATE_SATURDAY_NAME,
  SUNDAY_SETUP_NAME,
  WeekDay,
} from '../data/content';
import { openCompletionShareCard } from '../lib/completionShareCard';
import { openMovementVault } from '../lib/movementVaultModal';
import { revealLabelFor, useIsCowDay, useSteadyStateSaturday, useSundaySetup, useTomorrowsWorkoutHidden, useWeekdayWod } from '../lib/weekendContent';
import { DocsCowsContent } from '../screens/DocsCowsScreen';
import { colors, fonts } from '../theme';

function RestDay() {
  return (
    <View style={styles.lockedCard}>
      <Ionicons name="moon-outline" size={26} color={colors.textMuted} />
      <Text style={styles.lockedText}>Rest day. Recover up. You'll need it.</Text>
    </View>
  );
}

type Props = {
  day: WeekDay;
  wodUnlocked: boolean;
};

// CHECKPOINT 6 TUNE UP 2, item 2d / item 3: the real "opened" workout or
// COW view, reached by tapping a THIS WEEK list row (on Community or Your
// Workouts) -- the content itself is a straight copy of what
// DocsWodsScreen.tsx already rendered inline for a selected day before
// this round, with exactly one change: Wednesday/COW no longer navigates
// away or shows a bare locked card here -- it renders the real,
// unmodified DocsCowsContent (exported from DocsCowsScreen.tsx), which
// already handles its own cowsAccess lock, kettlebells, how to score,
// score entry, and leaderboard on its own. DocsWodsScreen itself now
// renders this exact component for its own "opened" state instead of
// duplicating this logic a third time.
export function WeekDayDetail({ day, wodUnlocked }: Props) {
  const { isCompleted, toggleCompleted } = useWorkoutLog();
  const [logOpen, setLogOpen] = useState(false);

  const wod = useWeekdayWod(day);
  const isCowDay = useIsCowDay(day);
  const revealedTomorrow = useTomorrowsWorkoutHidden(day);
  const saturdayContent = useSteadyStateSaturday(day.date);
  const sundaySetup = useSundaySetup(day.date);
  const isSaturday = day.weekendKind === 'saturday';
  const isSunday = day.weekendKind === 'sunday';
  const dayKey = wod?.key ?? (isSaturday ? STEADY_STATE_SATURDAY_KEY : `rest-${day.label}`);
  const isComplete = wod ? isCompleted(dayKey) : isSaturday ? isCompleted(STEADY_STATE_SATURDAY_KEY) : false;

  const lockedDayLabelFull = dateFormatter({ weekday: 'long' }).format(day.date).toUpperCase();
  const lockedDayName = wod?.title ?? (isSaturday ? STEADY_STATE_SATURDAY_NAME : isSunday ? SUNDAY_SETUP_NAME : '');

  const toggleComplete = () => {
    const wasComplete = isComplete;
    if (wod) {
      toggleCompleted(dayKey, wod.title, formatFullDate(day.date), day.date.getTime());
      if (!wasComplete) openCompletionShareCard({ kind: 'wod', title: wod.title, date: day.date, dayKey });
    } else if (isSaturday) {
      toggleCompleted(dayKey, STEADY_STATE_SATURDAY_NAME, formatFullDate(day.date), day.date.getTime());
      if (!wasComplete) openCompletionShareCard({ kind: 'wod', title: STEADY_STATE_SATURDAY_NAME, date: day.date, dayKey });
    }
  };

  if (isCowDay) {
    return <DocsCowsContent />;
  }

  return (
    <View>
      {!wod && !isSaturday && !isSunday ? (
        <RestDay />
      ) : !wodUnlocked ? (
        <LockedDayCard
          line={`${lockedDayLabelFull} · ${lockedDayName}`}
          body="Every workout, every week, plus the COW, the Deck of WODs, and Doc's Stories."
          testIDPrefix="week-day-detail-locked"
        />
      ) : wod ? (
        <View style={styles.card}>
          <View style={styles.cardBody}>
            <Text style={styles.cardLabel}>{formatFullDate(day.date).toUpperCase()}</Text>
            {revealedTomorrow ? (
              <>
                <View style={styles.divider} />
                <Text style={styles.comingSoonText}>{revealLabelFor(day)}</Text>
              </>
            ) : (
              <>
                <WorkoutVideoBreakdown videoUrl={wod.videoUrl} name={wod.title} />

                <Text style={styles.cardHeadline} testID="week-day-detail-wod-title">
                  {wod.title}
                </Text>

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

                <MovementLookupList movements={wod.moves} returnLabel="WORKOUT" testIDPrefix="week-day-detail-lookup" />

                <Pressable style={styles.lookupButton} onPress={() => openMovementVault()} testID="lookup-movement">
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
                <Text style={styles.comingSoonText}>{revealLabelFor(day)}</Text>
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
                  testIDPrefix="week-day-detail-lookup-sat"
                />

                <Pressable style={styles.lookupButton} onPress={() => openMovementVault()} testID="lookup-movement-sat">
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
          dateLabel={formatFullDate(day.date)}
          date={day.date}
          movements={wod ? wod.moves : saturdayContent!.movements}
          format={wod ? wod.format : saturdayContent?.format}
          howToText={
            wod
              ? combineHowToText(wod.formatDescription, wod.notes)
              : combineHowToText(saturdayContent?.description, saturdayContent?.notes)
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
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

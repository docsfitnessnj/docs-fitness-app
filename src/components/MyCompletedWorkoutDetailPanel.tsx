import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BackButton } from './BackButton';
import { AppModal } from './AppModal';
import { AppPressable } from './AppPressable';
import { CompletionCardPreview } from './CompletionCardPreview';
import { FeedMediaThumbnail } from './FeedMediaThumbnail';
import { LogResultsModal } from './LogResultsModal';
import { MovementLookupList } from './movement/MovementLookupList';
import { TappableMovementText } from './movement/TappableMovementText';
import { Attempt, formatLogSummary, hasLoggedResults } from '../context/WorkoutLogContext';
import { useScheduledContent } from '../context/ScheduledContentContext';
import { useContentLibrary } from '../context/ContentLibraryContext';
import { ARCHIVED_WORKOUTS } from '../data/contentLibrarySeed';
import { combineHowToText, movementAlreadyNumbered, shouldNumberMovements } from '../data/content';
import { DECK_CARDS, deckCardLabel } from '../data/deckCards';
import { showAlert } from '../lib/alert';
import { formatChallengeResultsLine } from '../lib/challengeResultsLine';
import { findHistoricalCow, findHistoricalWod } from '../lib/historicalWorkoutLookup';
import { formatHistoryDate } from '../lib/historyDateFormat';
import { ViewableMedia } from '../lib/media';
import { formatWeek } from '../lib/workoutWeek';
import { openMovementVault } from '../lib/movementVaultModal';
import { FirstLineBoldText, FirstSentenceBoldText, KettlebellLine, splitKettlebellsText } from '../screens/DocsCowsScreen';
import { colors, fonts } from '../theme';

export type PanelSource =
  | {
      kind: 'wod';
      id: string;
      attempt: Attempt;
      title: string;
      timestamp: number;
      isPb: boolean;
      edited: boolean;
      onRemove: () => void;
    }
  | {
      kind: 'cow';
      id: string;
      title: string;
      timestamp: number;
      time: string;
      rounds: string;
      reps?: string;
      kettlebell: string;
      isPb: boolean;
      edited: boolean;
      onRemove: () => void;
    }
  | {
      kind: 'deck';
      id: string;
      attempt: Attempt;
      title: string;
      timestamp: number;
      isPb: boolean;
      edited: boolean;
      onRemove: () => void;
    };

type Props = {
  source: PanelSource | null;
  onClose: () => void;
};

const SHEET_TOP_GAP = 64;
const HIDDEN_OFFSET = 1200;
const SWIPE_CLOSE_THRESHOLD = 120;

function PbEditedTags({ isPb, edited }: { isPb: boolean; edited: boolean }) {
  if (!isPb && !edited) return null;
  return (
    <View style={styles.tagRow}>
      {isPb && (
        <View style={styles.pbTag} testID="detail-panel-pb">
          <Text style={styles.pbTagText}>PB</Text>
        </View>
      )}
      {edited && (
        <Text style={styles.editedTag} testID="detail-panel-edited">
          EDITED
        </Text>
      )}
    </View>
  );
}

function ResultsBlock({ line, hasAny }: { line: string; hasAny: boolean }) {
  return (
    <View style={styles.bodySection}>
      <Text style={styles.sectionHeading}>RESULTS</Text>
      {hasAny ? (
        <Text style={styles.resultsLine} testID="detail-panel-results">
          {line}
        </Text>
      ) : (
        <Text style={styles.noResultsLine} testID="detail-panel-no-results">
          No results logged.
        </Text>
      )}
    </View>
  );
}

function MovementsList({ moves, format, numberedList }: { moves: string[]; format?: string; numberedList?: boolean | null }) {
  if (moves.length === 0) return null;
  const numbered = shouldNumberMovements(format, numberedList);
  return (
    <View style={styles.moveList}>
      {moves.map((move, index) => (
        <View key={index} style={styles.moveLineRow} testID={`detail-panel-move-line-${index}`}>
          {numbered ? (
            movementAlreadyNumbered(move) ? (
              <Text style={styles.moveLineNumber} />
            ) : (
              <Text style={styles.moveLineNumber}>{index + 1}.</Text>
            )
          ) : (
            <View style={styles.moveLineDot} />
          )}
          <Text style={styles.moveLineText}>{move}</Text>
        </View>
      ))}
    </View>
  );
}

// CHECKPOINT 7, Part C. The one read-only history panel for MY COMPLETED
// WORKOUTS -- a slide-up sheet covering most, never all, of the screen
// (SHEET_TOP_GAP leaves a visible, tappable backdrop strip above it), with
// a close X and a real swipe-down-to-dismiss, resolving the workout's own
// full content for the day it actually happened via historicalWorkoutLookup
// (never a stored snapshot, since neither wod_completions nor
// challenge_entries keeps one) and showing it in the exact same layout the
// live workout/COW screens already use. "Remove this workout" sits alone
// at the very bottom, behind its own confirm -- this is the only delete
// path left anywhere on this screen (the row-level trash cans are gone),
// and it calls the exact same deleteCompletion/deleteEntry function the
// trash can used to, with every one of its existing badge/count/leaderboard
// side effects untouched.
export function MyCompletedWorkoutDetailPanel({ source, onClose }: Props) {
  const { weeks: scheduledWeeks } = useScheduledContent();
  const { workouts: weekendWorkouts } = useContentLibrary();
  const contentWorkouts = useMemo(() => [...ARCHIVED_WORKOUTS, ...weekendWorkouts], [weekendWorkouts]);

  const [bodyWidth, setBodyWidth] = useState(0);
  const [editOpen, setEditOpen] = useState(false);
  const translateY = useRef(new Animated.Value(HIDDEN_OFFSET)).current;
  const dragY = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    setEditOpen(false);
    if (!source) return;
    translateY.setValue(HIDDEN_OFFSET);
    dragY.setValue(0);
    Animated.timing(translateY, { toValue: 0, duration: 220, useNativeDriver: true }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source?.id]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_evt, gesture) => gesture.dy > 6 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
        onPanResponderMove: (_evt, gesture) => {
          if (gesture.dy > 0) dragY.setValue(gesture.dy);
        },
        onPanResponderRelease: (_evt, gesture) => {
          if (gesture.dy > SWIPE_CLOSE_THRESHOLD) {
            onClose();
          } else {
            Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start();
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start();
        },
      }),
    [dragY, onClose]
  );

  if (!source) return null;

  const dateLabel = formatHistoryDate(source.timestamp);

  const handleRemove = () => {
    showAlert('Remove this workout from your history?', undefined, [
      { text: 'CANCEL', style: 'cancel' },
      {
        text: 'REMOVE',
        style: 'destructive',
        onPress: () => {
          source.onRemove();
          onClose();
        },
      },
    ]);
  };

  let resultsLine = '';
  let hasAnyResult = false;
  let notes: string | undefined;
  let media: ViewableMedia | null = null;
  // A log that is all notes or a GIF has no numbers to head up, so it skips
  // the RESULTS block instead of claiming nothing was logged.
  let showResults = true;
  let body: React.ReactNode = null;
  let cardPreview: React.ReactNode = null;
  // What LOG RESULTS shows above the form when this attempt is edited.
  let setup: { title: string; movements: string[]; format?: string; howToText?: string } | null = null;

  if (source.kind === 'wod') {
    resultsLine = formatLogSummary(source.attempt.log);
    hasAnyResult = !!resultsLine;
    notes = source.attempt.log.notes?.trim() || undefined;
    media = source.attempt.log.media;
    showResults = !!resultsLine || !hasLoggedResults(source.attempt.log);
    const historical = findHistoricalWod(source.attempt.key, source.attempt.week, source.title, scheduledWeeks, contentWorkouts);
    setup = {
      title: source.title,
      movements: historical?.moves ?? [],
      format: historical?.format,
      howToText: combineHowToText(historical?.formatDescription, historical?.notes),
    };
    cardPreview = (
      <CompletionCardPreview
        variant="standard"
        title={source.title}
        date={new Date(source.timestamp)}
        completionKey={source.attempt.key}
      />
    );
    body = historical ? (
      <>
        {(!!historical.format || historical.moves.length > 0) && (
          <View style={styles.bodySection}>
            <Text style={styles.sectionHeading}>WORKOUT</Text>
            {!!historical.format && <Text style={[styles.bodyText, styles.bodyTextBold]}>{historical.format}</Text>}
            <MovementsList moves={historical.moves} format={historical.format} numberedList={historical.numberedList} />
          </View>
        )}
        {(!!historical.formatDescription || !!historical.notes) && (
          <View style={styles.bodySection}>
            <Text style={styles.sectionHeading}>HOW TO DO IT</Text>
            {!!historical.formatDescription && <Text style={styles.bodyText}>{historical.formatDescription}</Text>}
            {!!historical.notes && (
              <Text style={[styles.bodyText, !!historical.formatDescription && styles.bodyTextSpaced]}>{historical.notes}</Text>
            )}
          </View>
        )}
      </>
    ) : (
      <Text style={styles.unavailableText} testID="detail-panel-content-unavailable">
        The full workout is no longer available.
      </Text>
    );
  } else if (source.kind === 'cow') {
    const historical = findHistoricalCow(source.timestamp, scheduledWeeks, contentWorkouts);
    resultsLine = formatChallengeResultsLine(
      { time: source.time, rounds: source.rounds, reps: source.reps, kettlebell: source.kettlebell },
      historical?.scoringType ?? null
    );
    hasAnyResult = !!resultsLine;
    // COW score entries carry no notes field in this app's data model at
    // all -- confirmed directly, no COW scoring form has ever had a notes
    // input -- so there's nothing to show here, never a fabricated line.
    const hasRichBody = !!(
      historical &&
      (historical.theWork ||
        historical.catchIntro ||
        historical.kettlebellsDudes ||
        historical.kettlebellsFemales ||
        historical.kettlebells ||
        historical.catchText)
    );
    body = !historical ? (
      <Text style={styles.unavailableText} testID="detail-panel-content-unavailable">
        The full workout is no longer available.
      </Text>
    ) : hasRichBody ? (
      <>
        {!!historical.theWork && (
          <View style={styles.bodySection}>
            <Text style={styles.sectionHeading}>WORKOUT</Text>
            <FirstLineBoldText text={historical.theWork} style={styles.bodyText} boldStyle={styles.bodyTextBold} />
          </View>
        )}
        {(historical.kettlebellsDudes || historical.kettlebellsFemales) && (
          <View style={styles.kettlebellBox} testID="detail-panel-kettlebells-box">
            <Text style={styles.sectionHeading}>DOC'S PRESCRIBED KETTLEBELLS</Text>
            {historical.kettlebellsDudes && (
              <View style={styles.kettlebellRow}>
                <KettlebellLine label="DUDES" levels={historical.kettlebellsDudes} />
              </View>
            )}
            {historical.kettlebellsFemales && (
              <View style={styles.kettlebellRow}>
                <KettlebellLine label="FEMALES" levels={historical.kettlebellsFemales} />
              </View>
            )}
          </View>
        )}
        {!!historical.kettlebells && (
          <View style={styles.kettlebellBox} testID="detail-panel-kettlebells-box">
            <Text style={styles.sectionHeading}>DOC'S PRESCRIBED KETTLEBELLS</Text>
            {splitKettlebellsText(historical.kettlebells).map((line, i) => (
              <Text key={i} style={[styles.bodyText, i > 0 && styles.kettlebellRow]}>
                {line}
              </Text>
            ))}
          </View>
        )}
        {!!historical.catchIntro && (
          <View style={styles.bodySection}>
            <Text style={styles.sectionHeading}>HOW TO SCORE</Text>
            <Text style={styles.bodyText}>{historical.catchIntro}</Text>
            {historical.catchPenalties && historical.catchPenalties.length > 0 && (
              <View style={styles.catchBox} testID="detail-panel-catch-box">
                {historical.catchPenalties.map((line, i) => (
                  <TappableMovementText
                    key={i}
                    style={styles.catchLine}
                    linkStyle={styles.catchLineLink}
                    text={line}
                    onOpenMovement={(movementId) => openMovementVault(movementId, 'CHALLENGE')}
                  />
                ))}
              </View>
            )}
            {!!historical.catchFollowUp && <Text style={styles.followUpLine}>{historical.catchFollowUp}</Text>}
          </View>
        )}
        {!!historical.catchText && (
          <View style={styles.bodySection}>
            <Text style={styles.sectionHeading}>HOW TO SCORE</Text>
            <View style={styles.catchBox} testID="detail-panel-catch-box">
              <TappableMovementText
                style={styles.catchLine}
                linkStyle={styles.catchLineLink}
                text={historical.catchText}
                onOpenMovement={(movementId) => openMovementVault(movementId, 'CHALLENGE')}
              />
            </View>
          </View>
        )}
        {!!historical.finishNote && (
          <View style={styles.finishNoteBox} testID="detail-panel-finish-note">
            <FirstSentenceBoldText text={historical.finishNote} style={styles.bodyText} boldStyle={styles.bodyTextBold} />
          </View>
        )}
      </>
    ) : (
      <>
        {!!historical.formatDescription && (
          <View style={styles.bodySection}>
            <Text style={styles.sectionHeading}>HOW TO DO IT</Text>
            <Text style={styles.bodyText}>{historical.formatDescription}</Text>
          </View>
        )}
        {historical.movements.length > 0 && (
          <View style={styles.bodySection}>
            <Text style={styles.sectionHeading}>WORKOUT</Text>
            <MovementsList moves={historical.movements} />
          </View>
        )}
      </>
    );
  } else {
    const card = DECK_CARDS.find((c) => c.id === source.attempt.key);
    resultsLine = formatLogSummary(source.attempt.log);
    hasAnyResult = !!resultsLine;
    notes = source.attempt.log.notes?.trim() || undefined;
    media = source.attempt.log.media;
    showResults = !!resultsLine || !hasLoggedResults(source.attempt.log);
    setup = { title: card?.title ?? source.title, movements: card?.movements ?? [], format: card?.format, howToText: card?.note || undefined };
    cardPreview = card ? (
      <CompletionCardPreview
        variant="deck"
        title={source.title}
        date={new Date(source.timestamp)}
        deckCard={card}
        completionKey={source.attempt.key}
      />
    ) : null;
    body = card ? (
      <View style={styles.bodySection}>
        <Text style={styles.sectionHeading}>WORKOUT</Text>
        {!!card.format && <Text style={[styles.bodyText, styles.bodyTextBold]}>{card.format}</Text>}
        <MovementsList moves={card.movements} format={card.format} />
        <MovementLookupList
          movements={card.movements}
          returnLabel="DECK CARD"
          testIDPrefix="detail-panel-deck-lookup"
          onBeforeOpen={onClose}
        />
        {!!card.note && <Text style={styles.deckNote}>"{card.note}"</Text>}
      </View>
    ) : (
      <Text style={styles.unavailableText} testID="detail-panel-content-unavailable">
        The full workout is no longer available.
      </Text>
    );
  }

  return (
    <AppModal visible transparent animationType="none" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} testID="detail-panel-backdrop" />
      <Animated.View
        style={[styles.sheet, { transform: [{ translateY: Animated.add(translateY, dragY) }] }]}
        testID="my-completed-workout-detail-panel"
      >
        <View {...panResponder.panHandlers} style={styles.header}>
          <View style={styles.handle} />
          <BackButton onPress={onClose} testID="detail-panel-close" style={styles.back} />
        </View>

        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          <Text style={styles.titleText} testID="detail-panel-title">
            {source.title}
          </Text>
          <View style={styles.dateRow} onLayout={(e) => setBodyWidth(e.nativeEvent.layout.width)}>
            <Text style={styles.dateText} testID="detail-panel-date">
              {dateLabel}
            </Text>
            <PbEditedTags isPb={source.isPb} edited={source.edited} />
          </View>
          {source.kind !== 'cow' && (
            <Text style={styles.weekText} testID="detail-panel-week">
              {formatWeek(source.attempt.week)}
            </Text>
          )}

          {cardPreview && <View style={styles.cardPreviewWrap}>{cardPreview}</View>}

          {showResults && <ResultsBlock line={resultsLine} hasAny={hasAnyResult} />}

          {!!notes && (
            <View style={styles.bodySection}>
              <Text style={styles.sectionHeading}>NOTES</Text>
              <Text style={styles.bodyText} testID="detail-panel-notes">
                {notes}
              </Text>
            </View>
          )}

          {/* A blob: address only ever worked on the page that picked the
              file, so there is nothing left to show for one. */}
          {media && !media.uri.startsWith('blob:') && (
            <FeedMediaThumbnail media={media} containerWidth={bodyWidth} testID="detail-panel-media" />
          )}

          <View style={styles.divider} />

          {body}

          {setup && (
            <AppPressable onPress={() => setEditOpen(true)} style={styles.editButton} testID="detail-panel-edit">
              <Text style={styles.editButtonText}>EDIT NOTES OR PHOTO</Text>
            </AppPressable>
          )}
          <AppPressable onPress={handleRemove} style={styles.removeLink} testID="detail-panel-remove">
            <Text style={styles.removeLinkText}>Remove this workout</Text>
          </AppPressable>
        </ScrollView>
      </Animated.View>
      {setup && source.kind !== 'cow' && (
        <LogResultsModal
          visible={editOpen}
          onClose={() => setEditOpen(false)}
          editing={source.attempt}
          logSource={source.kind}
          dayKey={source.attempt.key}
          workoutTitle={setup.title}
          dateLabel={dateLabel}
          date={new Date(source.timestamp)}
          movements={setup.movements}
          format={setup.format}
          howToText={setup.howToText}
        />
      )}
    </AppModal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...(StyleSheet.absoluteFill as object),
    backgroundColor: 'rgba(5,76,61,0.55)',
  },
  sheet: {
    position: 'absolute',
    top: SHEET_TOP_GAP,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.background,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    overflow: 'hidden',
  },
  header: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 4,
    // The close button below pokes a few pixels past this row's own
    // natural bottom edge (its own hit area is taller than the row is),
    // and the ScrollView sibling right after it in the JSX would otherwise
    // paint over that overflow and win the tap -- the same "give the
    // control an explicit zIndex higher than any sibling it can overlap"
    // fix this house's own AGENTS.md already documents for StoryViewer's
    // close button, applied here for the identical reason.
    zIndex: 10,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.hairline,
  },
  back: {
    position: 'absolute',
    top: 0,
    left: 10,
  },
  body: {
    paddingHorizontal: 20,
    paddingBottom: 40,
  },
  titleText: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 30,
    letterSpacing: 0.5,
    marginTop: 8,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
  },
  weekText: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 0.8,
    marginTop: 2,
  },
  dateText: {
    color: colors.text,
    fontFamily: fonts.labelBold,
    fontSize: 17,
    letterSpacing: 0.4,
  },
  // TUNE UP 1, item 1: a real, explicit gap between the date row and the
  // completion card preview below it, so a Deck card's own top corner
  // never touches or overlaps the date text above it -- only renders at
  // all when there's a real card preview to make room for (never for a
  // COW, which has none).
  cardPreviewWrap: {
    marginTop: 20,
  },
  tagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pbTag: {
    backgroundColor: colors.gold,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  pbTagText: {
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 10,
    letterSpacing: 0.5,
  },
  editedTag: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 10,
    letterSpacing: 0.5,
  },
  divider: {
    height: 1,
    backgroundColor: colors.hairline,
    marginVertical: 14,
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
  resultsLine: {
    color: colors.text,
    fontFamily: fonts.bodySemiBold,
    fontSize: 17,
  },
  noResultsLine: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 16,
  },
  unavailableText: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 15,
    marginTop: 16,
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
  kettlebellBox: {
    backgroundColor: '#F3F2EE',
    borderRadius: 12,
    padding: 14,
    marginTop: 16,
  },
  kettlebellRow: {
    marginTop: 8,
  },
  catchBox: {
    borderLeftWidth: 3,
    borderLeftColor: colors.gold,
    backgroundColor: '#FDF8E7',
    borderRadius: 8,
    padding: 12,
    marginTop: 8,
    gap: 6,
  },
  catchLine: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 21,
  },
  catchLineLink: {
    color: colors.green,
    textDecorationLine: 'underline',
  },
  followUpLine: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 16,
    lineHeight: 22,
    marginTop: 8,
  },
  finishNoteBox: {
    backgroundColor: '#EAF3F0',
    borderRadius: 12,
    padding: 14,
    marginTop: 16,
  },
  deckNote: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 15,
    fontStyle: 'italic',
    marginTop: 10,
  },
  editButton: {
    marginTop: 28,
    borderWidth: 1.5,
    borderColor: colors.green,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  editButtonText: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  removeLink: {
    alignSelf: 'center',
    marginTop: 18,
    padding: 8,
  },
  removeLinkText: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 13,
    textDecorationLine: 'underline',
  },
});

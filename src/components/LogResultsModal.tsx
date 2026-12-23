import React, { useEffect, useState } from 'react';
import { Keyboard, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppPressable } from './AppPressable';
import { AppModal } from './AppModal';
import { MediaAttachmentPicker } from './MediaAttachmentPicker';
import { ModalHeader } from './ModalHeader';
import { TappableMovementText } from './movement/TappableMovementText';
import { useCommunity } from '../context/CommunityContext';
import { useDeckProgress } from '../context/DeckProgressContext';
import { useDisplayName } from '../context/ProfileContext';
import { formatResultsLine, useWorkoutLog, WorkoutLog } from '../context/WorkoutLogContext';
import { formatDateKey, formatShortDate, parseMoveRow } from '../data/content';
import { showAlert } from '../lib/alert';
import { preventBlurOnPress } from '../lib/preventBlurOnPress';
import { MentionPicker } from './MentionPicker';
import { useMentionPicker } from '../lib/useMentionPicker';
import { syncAutoGrowHeight } from '../lib/autoGrowTextInput';
import { openMovementVault } from '../lib/movementVaultModal';
import { useActionCompletion } from '../lib/useActionCompletion';
import { colors, fonts } from '../theme';

// Free text ("2x24", "16/20 kg", pounds, or several movement+weight pairs
// like "Swings 24kg, Snatches 16kg, TGU 12kg") — no format validation, just
// a generous ceiling (Checkpoint 8 Tune Up 13: raised from 40 so a member
// can actually write more than one movement's own weight here).
const KETTLEBELL_SIZE_MAX_LENGTH = 160;
// The kettlebell field grows from one line up to roughly three as a member
// types, the exact [min, max] clamped auto-grow pattern PostDetailModal.tsx's
// comment box already uses (syncAutoGrowHeight) — sized against styles.input's
// own fontSize 16 / paddingVertical 10 baseline (one line ≈ 44px).
const KETTLEBELL_MIN_HEIGHT = 44;
const KETTLEBELL_MAX_HEIGHT = 96;

type Props = {
  visible: boolean;
  onClose: () => void;
  dayKey: string;
  workoutTitle: string;
  dateLabel: string;
  date: Date;
  // The workout's movement list, shown read-only above the entry fields so
  // the member never has to leave this screen to remember what it was.
  movements: string[];
  // CHECKPOINT 8 TUNE UP 12, item 4 -- the workout's own bold format line
  // ("30 Minute AMQRAP"), shown directly under the title/date exactly as it
  // appears on the live workout screen, so a member never has to leave this
  // screen to remember what they were going for.
  format?: string;
  // CHECKPOINT 8 TUNE UP 12, item 4 -- the workout's own "how to do it"
  // text, shown collapsed behind a small toggle row directly under the
  // format line. For a weekly workout this is built from the format
  // description plus Doc's own notes via combineHowToText (content.ts), the
  // exact same text the live workout screen already shows under its own
  // "HOW TO DO IT" heading. For a deck card, which has no long form how-to
  // field of its own, this is that card's short italic note instead -- the
  // only "how to do this" text a deck card carries at all.
  howToText?: string;
  // Round 44 — which context actually owns this log. 'deck' reuses this
  // exact same form for a deck card's Log Results (see DeckCardDetailModal)
  // — deck cards had no results-logging flow of any kind before this
  // round, only a binary MARK COMPLETE; this is the first time they get
  // the richer form the WOD path already had.
  logSource?: 'wod' | 'deck';
};

export function LogResultsModal({
  visible,
  onClose,
  dayKey,
  workoutTitle,
  dateLabel,
  date,
  movements,
  format,
  howToText,
  logSource = 'wod',
}: Props) {
  const [howToOpen, setHowToOpen] = useState(false);
  const displayName = useDisplayName();
  const { addWodResultPost } = useCommunity();
  const wodSource = useWorkoutLog();
  const deckSource = useDeckProgress();
  const isDeck = logSource === 'deck';

  // Round 44 — WorkoutLogContext and DeckProgressContext expose the same
  // *shape* of log data (getLog/updateLog/setLogMedia) but different method
  // names for isCompleted/toggleCompleted (deck's own toggle takes no
  // workoutTitle/dateLabel/timestamp, since a deck completion's identity is
  // just the card id) — this is the one place that difference is bridged,
  // so the rest of this component never has to branch on `isDeck` again
  // below.
  const getLog = isDeck ? deckSource.getLog : wodSource.getLog;
  const updateLogEntry = isDeck ? deckSource.updateLog : wodSource.updateLog;
  const setLogMedia = isDeck ? deckSource.setLogMedia : wodSource.setLogMedia;
  const isCompleted = isDeck ? deckSource.isComplete : wodSource.isCompleted;
  const isPbNow = isDeck
    ? !!deckSource.pbCardIds[dayKey]
    : !!wodSource.completedWorkouts.find((w) => w.dayKey === dayKey)?.isPb;
  const toggleCompletedForSource = () => {
    if (isDeck) deckSource.toggleComplete(dayKey);
    else wodSource.toggleCompleted(dayKey, workoutTitle, dateLabel, Date.now());
  };

  const log = getLog(dayKey);

  // CHECKPOINT 8 TUNE UP 10, item 1 -- the real identity of this exact
  // logged occurrence, so CommunityContext.addWodResultPost can find and
  // update a community post it already created for it instead of always
  // inserting a brand-new one (the confirmed root cause of Casey's own
  // duplicate FULL BODY BASICS 7.0 post: POST TO COMMUNITY was a plain,
  // unconditional insert, with nothing recording "a post for this
  // completion already exists," on every tap, including a second one from
  // reopening this exact same screen). A WOD's own dayKey ('mon'..'fri') is
  // reused every single week (wod_completions is a true singleton per
  // (user, day_key), overwritten weekly), so the real calendar date has to
  // ride along too, or a brand-new week's own Monday workout would
  // incorrectly overwrite last week's already-posted one instead of
  // creating its own post.
  //
  // CHECKPOINT 8 TUNE UP 11, item 2 -- a deck card's own dayKey ('A-spade')
  // is a permanent, never-reused card id, but that alone turned out not to
  // be a safe key either: a member can un-complete a deck card and
  // complete it again on a LATER date, and that second completion is a
  // genuinely new occurrence that must get its own new post, never
  // silently overwrite the first one's. The fix mirrors the WOD key's own
  // shape exactly -- a real calendar date rides along here too. The real
  // date to use is deckSource.completedAt[dayKey], the already-persisted
  // completed_at this exact completion was saved under (set the instant
  // toggleComplete() first marks the card complete, read back here on
  // every later open/edit of that same completion) -- never the `date`
  // prop, which is only ever "right now" at this modal's own mount time
  // and would silently mismatch across a midnight boundary (complete the
  // card at 11:59pm, reopen later to edit notes and re-post at 12:05am the
  // next calendar day -- the completion itself never changed, but a
  // mount-time "now" would read as a different day and wrongly create a
  // second post). Falls back to `date` only for the one case completedAt
  // can't cover yet: a brand-new completion, logged and posted in the same
  // tap, before markCompleteIfNeeded() (called a moment later, inside this
  // same POST TO COMMUNITY handler below) has had any chance to actually
  // set it -- at that exact instant `date` (this modal's own mount time)
  // and the real completed_at toggleComplete() is about to write are, for
  // all practical purposes, the same moment, so there's nothing for this
  // fallback to get wrong. Existing, already-posted deck posts that used
  // the old, dateless 'deck:CARD' key keep working untouched: they simply
  // no longer match ANY new key this screen can ever produce (every one
  // now carries a real date), so re-editing one of them can only ever
  // create a fresh post going forward, never silently corrupt the old
  // row -- the old post itself is never read, written, or deleted by this
  // change.
  const occurrenceKey = isDeck
    ? `deck:${dayKey}:${formatDateKey(
        deckSource.completedAt[dayKey] != null ? new Date(deckSource.completedAt[dayKey]) : date
      )}`
    : `wod:${dayKey}:${formatDateKey(date)}`;

  // Auto-fills as "WORKOUT NAME · DATE" but stays fully editable so the
  // member can append their own note before posting to the community.
  const defaultTitle = `${workoutTitle} · ${formatShortDate(date)}`;
  const [title, setTitle] = useState(defaultTitle);

  // Round 35: SAVE RESULTS/POST TO COMMUNITY are now IN-PLACE
  // confirmations -- the button itself transforms to SAVED/POSTED and the
  // member stays on this screen (no onClose(), no navigation), exactly
  // the house's own COMPLETED button pattern (DayPanel.tsx's
  // completeButtonDone/completeButtonTextDone). These are plain local
  // state, not persisted anywhere, and reset the instant any field
  // changes (including switching to a different day's log while this
  // same modal instance stays mounted) -- the member re-saves/re-posts
  // the same way they always have, there's just no longer a forced exit.
  const [saved, setSaved] = useState(false);
  const [posted, setPosted] = useState(false);

  // Checkpoint 8 Tune Up 13, item 4: the kettlebell field's own measured
  // height, grown/shrunk live as the member types (syncAutoGrowHeight),
  // reset back to one line whenever this modal switches to a different
  // day's log, the same way every other per-day field above already resets.
  const [kettlebellContentHeight, setKettlebellContentHeight] = useState(KETTLEBELL_MIN_HEIGHT);

  useEffect(() => {
    setTitle(defaultTitle);
    setSaved(false);
    setPosted(false);
    setHowToOpen(false);
    setKettlebellContentHeight(KETTLEBELL_MIN_HEIGHT);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayKey]);

  const handleTitleChange = (value: string) => {
    setTitle(value);
    setSaved(false);
    setPosted(false);
  };

  const updateLog = (field: 'rounds' | 'reps' | 'time' | 'kettlebell' | 'notes', value: string) => {
    updateLogEntry(dayKey, field, value);
    setSaved(false);
    setPosted(false);
  };

  const mentions = useMentionPicker('log-results-notes-input', log.notes, (next) => updateLog('notes', next));

  const handleMediaChange = (media: Parameters<typeof setLogMedia>[1]) => {
    setLogMedia(dayKey, media);
    setSaved(false);
    setPosted(false);
  };

  // The Trophy Case counts a workout the moment it's logged, not only when
  // MARK COMPLETE is tapped separately — so logging results for a day that
  // isn't already marked complete quietly marks it complete too (toggle is
  // a flip, so this only ever fires when it's not already done).
  const markCompleteIfNeeded = () => {
    if (!isCompleted(dayKey)) {
      toggleCompletedForSource();
    }
  };

  const { status: saveStatus, run: runSave } = useActionCompletion();
  const { status: postStatus, run: runPost } = useActionCompletion();

  // Round 36 (owner decision, final, supersedes Round 34's transition
  // rule): THE COMPLETION SHARE CARD fires ONLY from a real MARK COMPLETE
  // button press (a Doc's WOD or a deck card) -- never from SAVE RESULTS,
  // POST TO COMMUNITY, or a COW entry, even on a genuine first completion.
  // markCompleteIfNeeded() below calls WorkoutLogContext's own
  // toggleCompleted() directly, which has never itself opened the card --
  // the card trigger has always lived in DayPanel.tsx's/DocsWodsScreen.tsx's
  // own toggleComplete() wrapper around that same function, not inside it
  // -- so this screen marking a day complete as a side effect of saving/
  // posting results was never going to open the card on its own; the only
  // thing this round removes is the explicit openCompletionShareCard()
  // calls that used to sit alongside markCompleteIfNeeded() here.

  // Round 36: SAVE RESULTS is a toggle, by owner decision -- tapping it a
  // second time (while `saved` is true) UNSAVES: it flips straight back to
  // the editable SAVE RESULTS state with no network call, since nothing
  // server-side needs undoing (the day's own completion status is left
  // alone; only the "saved this exact version" UI flag reverts). The member
  // edits whatever they like (which also resets `saved`, same as any other
  // field edit) and re-saves, and the latest save simply overwrites the
  // previous one -- there is only ever one saved log per workout.
  const handleSaveResults = () => {
    // The tap has landed (preventBlurOnPress), so typing is over: put the
    // keyboard away now, before anything it would shift can be tapped.
    Keyboard.dismiss();
    if (saved) {
      setSaved(false);
      return;
    }
    runSave(() => {
      markCompleteIfNeeded();
    }, () => {
      setSaved(true);
    });
  };

  // Round 36: the pre-post confirmation is back, by owner decision -- one
  // more tap than Round 35 shipped, with reassurance copy so nobody feels
  // trapped by a mistaken or unfinished post. Cancel/X leave everything
  // untouched (AlertHost's own standing escape-hatch guarantee -- neither
  // ever calls a button's own onPress); only POST IT actually runs the
  // post and transforms the button to the in-place POSTED confirmation.
  const handlePostToCommunity = () => {
    Keyboard.dismiss();
    showAlert(
      'POST TO THE COMMUNITY?',
      'Your results will post to the community board for the crew to see. You can always edit or delete your post later.',
      [
        { text: 'CANCEL', style: 'cancel' },
        {
          text: 'POST IT',
          onPress: () => {
            runPost(() => {
              markCompleteIfNeeded();
              // Round 44 — `isPbNow` (above) already reads whatever is_pb
              // the row currently carries. Every path that can set it
              // (toggleCompleted's own first-completion write, or a field
              // edit's syncCompletedRow write) runs and settles into a
              // fresh render BEFORE this button can be tapped -- a live
              // edit already persists its own correct is_pb the instant it
              // changes (LogResultsModal never holds score fields back
              // until a separate save step), so there is no "stale" value
              // left to recompute here; reading the same flag My Workouts
              // reads is both correct and the simplest answer. A brand-new
              // completion (markCompleteIfNeeded just above) is always
              // is_pb: false by construction, which is exactly what a
              // not-yet-rendered isPbNow already reads too.
              const isPb = isPbNow;
              // Awaited by useActionCompletion's own run() -- see
              // CommunityContext.tsx's addWodResultPost, which now uploads
              // a locally-picked photo/video to real Storage before writing
              // the post, so POSTED waits for that to actually finish.
              return addWodResultPost(
                displayName,
                title,
                { workoutTitle, dateLabel, notes: log.notes.trim(), resultsLine: formatResultsLine(log), occurrenceKey, mentionedIds: mentions.mentionedIds(log.notes) },
                log.media,
                isPb
              );
            }, () => {
              setPosted(true);
            });
          },
        },
      ]
    );
  };

  return (
    <AppModal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.container} nativeID="log-results-safe-top">
        <ModalHeader title="LOG RESULTS" onBack={onClose} backTestID="close-log-results" />

        <ScrollView contentContainerStyle={styles.body}>
          <Text style={styles.workoutTitle}>{workoutTitle}</Text>
          <Text style={styles.dateLabel}>{dateLabel}</Text>

          {!!format && (
            <Text style={styles.formatLine} testID="log-results-format">
              {format}
            </Text>
          )}

          {!!howToText && (
            <View style={styles.howToSection}>
              <AppPressable
                style={styles.howToToggle}
                onPress={() => setHowToOpen((open) => !open)}
                testID="log-results-how-to-toggle"
              >
                <Text style={styles.howToToggleText}>HOW TO DO IT</Text>
                <Ionicons
                  name={howToOpen ? 'chevron-up' : 'chevron-down'}
                  size={16}
                  color={colors.textMuted}
                />
              </AppPressable>
              {howToOpen && (
                <Text style={styles.howToText} testID="log-results-how-to-text">
                  {howToText}
                </Text>
              )}
            </View>
          )}

          {movements.length > 0 && (
            <View style={styles.movementsBlock} testID="log-results-movements">
              {movements.map((move, index) => {
                const parsed = parseMoveRow(move);
                return (
                  <View key={index} style={styles.movementRow}>
                    <View style={styles.movementNameCol}>
                      <TappableMovementText
                        style={styles.movementName}
                        text={parsed.name}
                        onOpenMovement={(movementId) => openMovementVault(movementId, 'WORKOUT')}
                      />
                      {parsed.reps ? <Text style={styles.movementReps}>{parsed.reps}</Text> : null}
                    </View>
                  </View>
                );
              })}
            </View>
          )}

          <Text nativeID="log-results-title-label" style={styles.label}>POST TITLE</Text>
          <TextInput
            style={styles.input}
            value={title}
            onChangeText={handleTitleChange}
            placeholder="Post title"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="sentences"
            autoCorrect
            spellCheck
            nativeID="log-results-title-input"
            aria-label="Post title"
            testID="log-results-title"
          />

          <View style={styles.logRow}>
            <View style={styles.logField}>
              <Text nativeID="log-results-rounds-label" style={styles.label}>ROUNDS</Text>
              <TextInput
                style={styles.input}
                value={log.rounds}
                onChangeText={(v) => updateLog('rounds', v)}
                placeholder="e.g. 5"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                spellCheck={false}
                nativeID="log-results-rounds-input"
                aria-label="Rounds"
              />
            </View>
            {/* Round 44 — an AMRAP's partial-round reps, alongside Rounds.
                Always shown, same "no WOD/deck scoring-type exists to gate
                on" reasoning the overall ROUNDS/TIME fields already use —
                see AGENTS.md's Round 44 writeup. */}
            <View style={styles.logField}>
              <Text nativeID="log-results-reps-label" style={styles.label}>+ REPS</Text>
              <TextInput
                style={styles.input}
                value={log.reps}
                onChangeText={(v) => updateLog('reps', v)}
                placeholder="e.g. 8"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                spellCheck={false}
                nativeID="log-results-reps-input"
                aria-label="Partial-round reps"
                testID="log-results-reps"
              />
            </View>
            <View style={styles.logField}>
              <Text nativeID="log-results-time-label" style={styles.label}>TIME</Text>
              <TextInput
                style={styles.input}
                value={log.time}
                onChangeText={(v) => updateLog('time', v)}
                placeholder="e.g. 9:42"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                spellCheck={false}
                nativeID="log-results-time-input"
                aria-label="Time"
              />
            </View>
          </View>

          <Text nativeID="log-results-kettlebell-label" style={styles.label}>KETTLEBELL SIZE</Text>
          <TextInput
            style={[
              styles.input,
              {
                height: Math.min(KETTLEBELL_MAX_HEIGHT, Math.max(KETTLEBELL_MIN_HEIGHT, kettlebellContentHeight)),
                textAlignVertical: 'top',
              },
            ]}
            value={log.kettlebell}
            onChangeText={(v) => {
              updateLog('kettlebell', v);
              syncAutoGrowHeight(
                'log-results-kettlebell-input',
                KETTLEBELL_MIN_HEIGHT,
                KETTLEBELL_MAX_HEIGHT,
                setKettlebellContentHeight
              );
            }}
            placeholder="e.g. 16 or 2x12"
            placeholderTextColor={colors.textMuted}
            multiline
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            maxLength={KETTLEBELL_SIZE_MAX_LENGTH}
            nativeID="log-results-kettlebell-input"
            aria-label="Kettlebell size"
          />

          <Text nativeID="log-results-notes-label" style={styles.label}>NOTES</Text>
          <TextInput
            style={[styles.input, styles.notesInput]}
            value={log.notes}
            onChangeText={(v) => {
              updateLog('notes', v);
              mentions.track(v);
            }}
            onBlur={mentions.close}
            placeholder="How'd it go? Wins, struggles, weights, time?"
            placeholderTextColor={colors.textMuted}
            multiline
            autoCapitalize="sentences"
            autoCorrect
            spellCheck
            nativeID="log-results-notes-input"
            aria-label="Notes"
          />

          <Text style={styles.label}>PHOTO / VIDEO</Text>
          <View style={styles.mediaWrap}>
            {/* POLISH ROUND, item 3 -- only POST TO COMMUNITY (runPost,
                via addWodResultPost -> resolveMedia) genuinely re-uploads
                this attachment; SAVE RESULTS writes wod_completions
                directly with no Storage upload at all (a real, separate,
                pre-existing gap -- see AGENTS.md's Round 28 writeup), so
                `uploading` is deliberately scoped to postStatus alone. */}
            <MediaAttachmentPicker media={log.media} onChange={handleMediaChange} uploading={postStatus === 'busy' && !!log.media} />
          </View>

          <View style={styles.actionRow}>
            <AppPressable
              {...preventBlurOnPress}
              style={[styles.saveButton, (saveStatus === 'completed' || saved) && styles.saveButtonDone]}
              pressedStyle={styles.saveButtonPressed}
              onPress={handleSaveResults}
              testID="save-results"
            >
              <Text style={[styles.saveButtonText, (saveStatus === 'completed' || saved) && styles.saveButtonTextDone]}>
                {saveStatus === 'completed' || saved ? 'SAVED ✓' : 'SAVE RESULTS'}
              </Text>
            </AppPressable>
            <AppPressable
              {...preventBlurOnPress}
              style={[styles.postButton, (postStatus === 'completed' || posted) && styles.postButtonDone]}
              pressedStyle={styles.postButtonPressed}
              onPress={handlePostToCommunity}
              testID="post-to-community"
            >
              <Text style={[styles.postButtonText, (postStatus === 'completed' || posted) && styles.postButtonTextDone]}>
                {postStatus === 'completed' || posted ? 'POSTED ✓' : 'POST TO COMMUNITY'}
              </Text>
            </AppPressable>
          </View>
        </ScrollView>
        <MentionPicker matches={mentions.matches} onSelect={mentions.select} />
      </View>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  // paddingTop here is the ordinary-browser-chrome value; index.html's
  // #log-results-safe-top rule adds the real env(safe-area-inset-top) on
  // top of it in standalone mode -- a single additive source. See
  // AGENTS.md's "Web safe-area insets always report zero" writeup.
  container: {
    flex: 1,
    backgroundColor: colors.background,
    paddingTop: 60,
  },
  body: {
    paddingHorizontal: 20,
    paddingBottom: 40,
  },
  workoutTitle: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 28,
    letterSpacing: 0.5,
  },
  dateLabel: {
    color: colors.green,
    fontFamily: fonts.labelSemiBold,
    fontSize: 13,
    letterSpacing: 1,
    marginTop: 2,
    marginBottom: 20,
  },
  // CHECKPOINT 8 TUNE UP 12, item 4 -- the bold format line and the
  // collapsible HOW TO DO IT row, matching the live workout screen's own
  // bodyText/bodyTextBold/sectionHeading visual language exactly (see
  // DayPanel.tsx's WORKOUT/HOW TO DO IT body sections).
  formatLine: {
    color: colors.text,
    fontFamily: fonts.bodyBold,
    fontSize: 15,
    lineHeight: 21,
    marginBottom: 14,
  },
  howToSection: {
    marginBottom: 20,
  },
  howToToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  howToToggleText: {
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  howToText: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 21,
    marginTop: 10,
  },
  movementsBlock: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 4,
    marginBottom: 20,
  },
  movementRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairline,
    gap: 10,
  },
  movementNameCol: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  movementName: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 14,
  },
  movementReps: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 0.5,
    marginLeft: 12,
  },
  logRow: {
    flexDirection: 'row',
    gap: 12,
  },
  logField: {
    flex: 1,
  },
  label: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 1,
    marginBottom: 6,
  },
  input: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 16,
    marginBottom: 14,
  },
  notesInput: {
    minHeight: 70,
    textAlignVertical: 'top',
  },
  mediaWrap: {
    marginBottom: 8,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  saveButton: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: colors.green,
    borderRadius: 10,
    paddingVertical: 15,
    alignItems: 'center',
  },
  saveButtonPressed: {
    backgroundColor: 'rgba(7,102,82,0.1)',
  },
  saveButtonText: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  // Round 35: the in-place SAVED confirmation -- a filled gold button,
  // deliberately a different fill color from POSTED's own filled deep
  // green (postButtonDone below), so the two confirmations read as
  // distinct at a glance per the owner's own instruction. The same
  // "mirrors the house COMPLETED pattern" structure (filled button + a
  // past-tense label + a checkmark glyph) as DayPanel.tsx's own
  // completeButtonDone/completeButtonTextDone, just its own color.
  saveButtonDone: {
    backgroundColor: colors.gold,
    borderColor: colors.gold,
  },
  saveButtonTextDone: {
    color: colors.greenDeep,
  },
  postButton: {
    flex: 1,
    backgroundColor: colors.green,
    borderRadius: 10,
    paddingVertical: 15,
    alignItems: 'center',
  },
  postButtonPressed: {
    backgroundColor: colors.greenDeep,
  },
  postButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  // The in-place POSTED confirmation -- the exact same filled-deep-green
  // + gold-text combination DayPanel.tsx's own completeButtonDone/
  // completeButtonTextDone already uses for COMPLETED, reused verbatim
  // rather than invented fresh, since this is the same "a result is now
  // permanently recorded" moment.
  postButtonDone: {
    backgroundColor: colors.greenDeep,
  },
  postButtonTextDone: {
    color: colors.goldBright,
  },
});

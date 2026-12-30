import { attemptPostRef, findAttemptPost, workoutDay } from '../lib/attemptPost';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppPressable } from './AppPressable';
import { AppModal } from './AppModal';
import { GifPicker } from './GifPicker';
import { LastTimeBox } from './LastTimeBox';
import { MediaAttachmentPicker } from './MediaAttachmentPicker';
import { ModalHeader } from './ModalHeader';
import { useAuth } from '../context/AuthContext';
import { useCommunity } from '../context/CommunityContext';
import { useDeckProgress } from '../context/DeckProgressContext';
import { useDisplayName } from '../context/ProfileContext';
import { Attempt, formatResultsLine, hasLoggedResults, isSameOccurrence, isSameWorkout, useWorkoutLog } from '../context/WorkoutLogContext';
import { formatShortDate, isSameDay, parseMoveRow } from '../data/content';
import { showAlert } from '../lib/alert';
import { focusOnTap } from '../lib/focusOnTap';
import { preventBlurOnPress } from '../lib/preventBlurOnPress';
import { MentionPicker } from './MentionPicker';
import { useMentionPicker } from '../lib/useMentionPicker';
import { clearDraft, getDraft, setDraft } from '../lib/logDrafts';
import { ViewableMedia } from '../lib/media';
import { syncAutoGrowHeight } from '../lib/autoGrowTextInput';
import { useActionCompletion } from '../lib/useActionCompletion';
import { colors, fonts } from '../theme';

// The main box on this screen: about eight lines on open, growing with the
// text and never scrolling inside itself.
const NOTES_LINE_HEIGHT = 22;
const NOTES_MIN_HEIGHT = NOTES_LINE_HEIGHT * 8 + 22;
// Light enough to read as a prompt, not as something already written. Its
// lighter weight is the #log-results-notes-input rule in index.html.
const NOTES_PLACEHOLDER_COLOR = '#A3ADA8';
const NOTES_PLACEHOLDER = [
  'What kettlebells did you use, and for what moves? Did you go up or down in weight?',
  'How did you feel?',
  'Modify or change any moves?',
  'Favorite move? Most challenging move?',
  'What GIF sums up this workout? Add it below.',
].join('\n');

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
  // Set to change one saved attempt (from My Completed Workouts). Without it,
  // this screen always starts a new one.
  editing?: Attempt;
  // DO THIS ONE AGAIN: always a new attempt, even right after a bare MARK
  // COMPLETE, which then shows as LAST TIME.
  again?: boolean;
};

// The form itself only exists while it is open, so every open starts fresh.
export function LogResultsModal(props: Props) {
  return props.visible ? <LogResultsForm {...props} /> : null;
}

function LogResultsForm({
  onClose,
  dayKey,
  workoutTitle,
  dateLabel,
  date,
  movements,
  format,
  howToText,
  logSource = 'wod',
  editing: editingAtOpen,
  again = false,
}: Props) {
  const [howToOpen, setHowToOpen] = useState(false);
  const [gifPickerOpen, setGifPickerOpen] = useState(false);
  const displayName = useDisplayName();
  const { posts, addWodResultPost, updateWodPostFor } = useCommunity();
  const { user } = useAuth();
  const wodSource = useWorkoutLog();
  const deckSource = useDeckProgress();
  const isDeck = logSource === 'deck';

  // Every other time this same workout or card was logged, newest first.
  const attempts: Attempt[] = isDeck
    ? deckSource.attempts.filter((a) => a.key === dayKey)
    : wodSource.completedWorkouts.filter((w) => isSameWorkout(w, dayKey, workoutTitle));

  const [openedAt] = useState(() => Date.now());
  const [editing, setEditing] = useState(editingAtOpen);

  // The attempt SAVE and POST write to. Nothing yet on a fresh open, so the
  // first save adds a new row and any later save on this same visit updates
  // that one. The exception is a bare MARK COMPLETE from this same session:
  // logging right after tapping it is one workout, not two, so the notes go
  // on that checkmark.
  const [current, setCurrent] = useState<Attempt | undefined>(() => {
    if (editingAtOpen) return editingAtOpen;
    if (again) return undefined;
    const bare = isDeck
      ? attempts.find((a) => isSameDay(new Date(a.completedAt), new Date()))
      : wodSource.completedWorkouts.find((w) => isSameOccurrence(w, dayKey, date));
    return bare && !hasLoggedResults(bare.log) ? bare : undefined;
  });

  const lastTime = editing ? undefined : attempts.find((a) => a.id !== current?.id && a.completedAt < openedAt);

  // Unsaved typing is kept on the device: under the workout until there is a
  // saved attempt to belong to, under that attempt from then on.
  const [draftKey, setDraftKey] = useState(editingAtOpen?.id ?? dayKey);
  const [start] = useState(() => {
    const draft = getDraft(logSource, draftKey, editingAtOpen?.log.media);
    return { draft, log: draft ?? { notes: editingAtOpen?.log.notes ?? '', media: editingAtOpen?.log.media ?? null } };
  });
  const [notes, setNotes] = useState(start.log.notes);
  const [media, setMedia] = useState<ViewableMedia | null>(start.log.media);
  // Counts changes, so a save knows whether anything moved since the last one.
  const version = useRef(0);
  const savedVersion = useRef(start.draft ? -1 : 0);

  // Auto-fills as "WORKOUT NAME · DATE" but stays fully editable so the
  // member can append their own note before posting to the community.
  // A workout that already has a post shows that post's own title.
  const [autoTitle] = useState(() => {
    const saved = editingAtOpen && wodSource.completedWorkouts.find((w) => w.id === editingAtOpen.id);
    return `${workoutTitle} · ${formatShortDate(saved ? workoutDay(saved) : date)}`;
  });
  const [typedTitle, setTypedTitle] = useState<string | null>(null);

  // The post this workout already has, wherever and however it was filed.
  // While there is one the button says POSTED, and SAVE updates it.
  const postRef = (row: Attempt) => {
    const full = isDeck ? row : (wodSource.completedWorkouts.find((w) => w.id === row.id) ?? { ...row, dateLabel, timestamp: date.getTime() });
    return attemptPostRef(full, workoutTitle, attempts);
  };
  const post = useMemo(() => {
    if (!current) return undefined;
    const own = posts
      .filter((p) => p.kind === 'wod' && p.authorId === user?.id)
      .map((p) => ({ id: p.id, key: p.workoutKey ?? null, title: p.title, workoutTitle: p.meta?.workoutTitle ?? p.title, createdAt: p.createdAt }));
    return findAttemptPost(own, postRef(current));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posts, current, user, isDeck ? deckSource.attempts : wodSource.completedWorkouts]);
  const title = typedTitle ?? post?.title ?? autoTitle;

  // SAVED stays on its button, and the member stays on this screen, until
  // something is changed. POSTED stays for good.
  const [saved, setSaved] = useState(false);
  const [justPosted, setJustPosted] = useState(false);
  const posted = justPosted || !!post;

  const handleTitleChange = (value: string) => {
    setTypedTitle(value);
    setSaved(false);
  };

  const changeLog = (next: { notes: string; media: ViewableMedia | null }) => {
    version.current += 1;
    setNotes(next.notes);
    setMedia(next.media);
    setDraft(logSource, draftKey, next);
    setSaved(false);
  };
  const updateNotes = (value: string) => changeLog({ notes: value, media });
  const handleMediaChange = (value: ViewableMedia | null) => changeLog({ notes, media: value });

  const mentions = useMentionPicker('log-results-notes-input', notes, updateNotes);

  // For a member who came back only to add to what they logged earlier today.
  const editLastTimeInstead =
    lastTime && !current && !notes && !media && isSameDay(new Date(lastTime.completedAt), new Date())
      ? () => {
          const draft = getDraft(logSource, lastTime.id, lastTime.log.media);
          const log = draft ?? { notes: lastTime.log.notes, media: lastTime.log.media };
          savedVersion.current = draft ? -1 : version.current;
          onPost.current = lastTime.log;
          setEditing(lastTime);
          setCurrent(lastTime);
          setDraftKey(lastTime.id);
          setNotes(log.notes);
          setMedia(log.media);
        }
      : undefined;

  // Saves this attempt, uploading its photo or video first, and resolves to
  // the saved row. SAVE and POST share one save if both are tapped.
  const saving = useRef<Promise<Attempt> | null>(null);
  const saveLog = (): Promise<Attempt> => {
    if (saving.current) return saving.current;
    if (current && savedVersion.current === version.current) return Promise.resolve(current);
    const savingVersion = version.current;
    const log = { notes, media };
    const write = current
      ? (isDeck ? deckSource : wodSource).updateAttempt(current.id, log, !!editing)
      : isDeck
        ? deckSource.saveAttempt(dayKey, log)
        : wodSource.saveAttempt(dayKey, log, { workout_title: workoutTitle, date_label: dateLabel, workout_timestamp: date.getTime() });
    saving.current = write
      .then((row) => {
        savedVersion.current = savingVersion;
        setCurrent(row);
        if (version.current === savingVersion) clearDraft(logSource, draftKey);
        setDraftKey(row.id);
        return row;
      })
      .catch((e: Error) => {
        showAlert("Didn't Save", e.message);
        throw e;
      })
      .finally(() => {
        saving.current = null;
      });
    return saving.current;
  };

  // The log as its community post last had it, so a save after that also
  // changes the post, and only what was changed here. Nothing yet for a
  // workout that is not saved.
  const onPost = useRef(current?.log);
  const updatePost = async (row: Attempt) => {
    const before = onPost.current;
    const notesChanged = !!before && before.notes !== row.log.notes;
    const mediaChanged = !!before && before.media?.uri !== row.log.media?.uri;
    const newTitle = typedTitle?.trim();
    const titleChanged = !!newTitle && newTitle !== post?.title;
    if (notesChanged || mediaChanged || titleChanged) {
      try {
        await updateWodPostFor(postRef(row), {
          ...(notesChanged && { notes: row.log.notes.trim() }),
          ...(mediaChanged && { media: row.log.media }),
          ...(titleChanged && { title: newTitle }),
        });
      } catch (e) {
        showAlert('Post Not Updated', 'Your workout is saved, but your community post still shows the old version. Try again.');
        throw e;
      }
    }
    onPost.current = row.log;
  };

  // Sized from the text itself after every change, so a saved note, a picked
  // mention and ordinary typing all end up at the right height.
  const [notesHeight, setNotesHeight] = useState(NOTES_MIN_HEIGHT);
  useEffect(() => {
    syncAutoGrowHeight('log-results-notes-input', NOTES_MIN_HEIGHT, Infinity, setNotesHeight);
  }, [notes]);

  const { status: saveStatus, run: runSave } = useActionCompletion();
  const { status: postStatus, run: runPost } = useActionCompletion();

  // Tapping SAVED again just makes it editable; the row stays saved, and the
  // next save updates it. The share card never opens from this screen.
  const handleSaveResults = () => {
    // The tap has landed (preventBlurOnPress), so typing is over: put the
    // keyboard away now, before anything it would shift can be tapped.
    Keyboard.dismiss();
    if (saved) {
      setSaved(false);
      return;
    }
    const savingVersion = version.current;
    runSave(async () => {
      await updatePost(await saveLog());
    }, () => {
      if (version.current === savingVersion) setSaved(true);
    });
  };

  // CANCEL and X leave everything untouched; only POST IT posts.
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
            runPost(async () => {
              // The log is saved first, so the post uses the photo or video
              // that is already uploaded with it.
              const row = await saveLog();
              try {
                await addWodResultPost(
                  displayName,
                  title,
                  {
                    workoutTitle,
                    dateLabel,
                    notes: notes.trim(),
                    // This screen asks for no numbers, so a post only carries
                    // ones an older log was already saved with.
                    resultsLine: formatResultsLine(row.log),
                    attempt: postRef(row),
                    mentionedIds: mentions.mentionedIds(notes),
                  },
                  row.log.media,
                  row.isPb
                );
              } catch (e) {
                showAlert("Didn't Post", 'Your workout is saved, but it did not post. Try again.');
                throw e;
              }
              onPost.current = row.log;
              setJustPosted(true);
            });
          },
        },
      ]
    );
  };

  return (
    <AppModal visible animationType="slide" onRequestClose={onClose}>
      <View style={styles.container} nativeID="log-results-safe-top">
        <ModalHeader title="LOG RESULTS" onBack={onClose} backTestID="close-log-results" />

        <ScrollView style={styles.scroll} contentContainerStyle={styles.body}>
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

          {lastTime && <LastTimeBox attempt={lastTime} onEdit={editLastTimeInstead} />}

          {movements.length > 0 && (
            <Text style={styles.label} testID="log-results-movements-label">THE MOVES YOU JUST FINISHED</Text>
          )}
          {movements.length > 0 && (
            <View style={styles.movementsBlock} testID="log-results-movements">
              {movements.map((move, index) => {
                const parsed = parseMoveRow(move);
                return (
                  <View key={index} style={styles.movementRow}>
                    <View style={styles.movementNameCol}>
                      <Text style={styles.movementName}>{parsed.name}</Text>
                      {parsed.reps ? <Text style={styles.movementReps}>{parsed.reps}</Text> : null}
                    </View>
                  </View>
                );
              })}
            </View>
          )}

          <Text nativeID="log-results-title-label" style={styles.label}>POST TITLE</Text>
          <TextInput
            {...focusOnTap}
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

          <Text nativeID="log-results-notes-label" style={styles.label}>NOTES</Text>
          <TextInput
            {...focusOnTap}
            style={[styles.input, styles.notesInput, { height: notesHeight }]}
            value={notes}
            onChangeText={(v) => {
              updateNotes(v);
              mentions.track(v);
            }}
            onBlur={mentions.close}
            placeholder={NOTES_PLACEHOLDER}
            placeholderTextColor={NOTES_PLACEHOLDER_COLOR}
            multiline
            autoCapitalize="sentences"
            autoCorrect
            spellCheck
            nativeID="log-results-notes-input"
            aria-label="Notes"
          />

          <Text style={styles.label}>PHOTO / VIDEO / GIF</Text>
          <View style={styles.mediaWrap}>
            <MediaAttachmentPicker
              media={media}
              onChange={handleMediaChange}
              uploading={(saveStatus === 'busy' || postStatus === 'busy') && !!media}
              onAddGif={() => setGifPickerOpen(true)}
            />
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
                {saveStatus === 'busy' ? 'SAVING' : saveStatus === 'completed' || saved ? 'SAVED ✓' : 'SAVE RESULTS'}
              </Text>
            </AppPressable>
            <AppPressable
              {...preventBlurOnPress}
              style={[styles.postButton, (postStatus === 'completed' || posted) && styles.postButtonDone]}
              pressedStyle={styles.postButtonPressed}
              onPress={handlePostToCommunity}
              disabled={posted || postStatus === 'busy'}
              testID="post-to-community"
            >
              <Text style={[styles.postButtonText, (postStatus === 'completed' || posted) && styles.postButtonTextDone]}>
                {postStatus === 'completed' || posted ? 'POSTED ✓' : 'POST TO COMMUNITY'}
              </Text>
            </AppPressable>
          </View>
        </ScrollView>
        {gifPickerOpen && (
          <View style={styles.gifPanel} nativeID="log-results-gif-panel">
            <GifPicker
              style={styles.gifPicker}
              onClose={() => setGifPickerOpen(false)}
              onSelect={(gif) => {
                handleMediaChange({ uri: gif.sendUrl, type: 'gif' });
                setGifPickerOpen(false);
              }}
            />
          </View>
        )}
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
  scroll: {
    flex: 1,
  },
  // Docked under the form, where the group chat docks it above its message
  // box, so searching never puts it behind the keyboard. It only gives up
  // height when the keyboard leaves too little room.
  gifPanel: {
    flexShrink: 1,
    minHeight: 0,
    paddingHorizontal: 12,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
  },
  gifPicker: {
    flexShrink: 1,
    minHeight: 0,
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
    lineHeight: NOTES_LINE_HEIGHT,
    overflow: 'hidden',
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

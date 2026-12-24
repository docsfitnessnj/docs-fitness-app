import { useStable } from '../lib/afterPaint';
import { dateFormatter } from '../lib/dateFormat';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Linking, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { AppPressable } from './AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackendErrorNotice } from './BackendErrorNotice';
import { LoadingImage } from './LoadingImage';
import { MediaLoadingOverlay } from './MediaLoadingOverlay';
import { MediaViewer } from './MediaViewer';
import { SafeAreaBottomFill } from './SafeAreaBottomFill';
import { VideoThumbnailBox } from './VideoThumbnailBox';
import { VoiceNotePlayer } from './VoiceNotePlayer';
import { DocMessage, SendMessageInput, VoiceNote } from '../lib/docsInboxCache';
import { syncAutoGrowHeight } from '../lib/autoGrowTextInput';
import { formatVoiceClock } from '../lib/voiceNotePlayback';
import { MediaAttachment } from '../lib/media';
import { useMediaPicker } from '../lib/useMediaPicker';
import { useFocusRing } from '../lib/useFocusRing';
import { useKeyboardVisible } from '../lib/useKeyboardVisible';
import { showAlert } from '../lib/alert';
import { closeKeyboard } from '../lib/closeKeyboard';
import { preventBlurOnPress } from '../lib/preventBlurOnPress';
import { noTextSelect } from '../lib/noTextSelect';
import { REACTION_EMOJIS } from '../context/CommunityContext';
import { colors, fonts } from '../theme';

// TUNE UP 14, item 5 -- the exact same local-time formatter
// DocsGroupChatScreen.tsx's own timeLabel already uses, duplicated here
// rather than cross-imported (this app's own established convention --
// groupChatCache.ts/docsInboxCache.ts never cross-import either).
function timeLabel(ms: number) {
  return dateFormatter({ hour: 'numeric', minute: '2-digit', hour12: true }).format(ms);
}

// TUNE UP 14, item 2 -- the exact same "only what's active" reaction pill
// row DocsGroupChatScreen.tsx's own ActiveReactionRow already uses for a
// text-only message: tap-revealed, small counts only for reactions that
// are actually there.
function ActiveReactionRowDoc({
  message,
  onReact,
}: {
  message: DocMessage;
  onReact: (emoji: string) => void;
}) {
  const activeEmojis = REACTION_EMOJIS.filter((emoji) => message.reactions[emoji] > 0);
  if (activeEmojis.length === 0) return null;
  return (
    <View style={styles.reactionRow}>
      {activeEmojis.map((emoji) => (
        <AppPressable
          key={emoji}
          style={[styles.reactionPill, message.myReactions.includes(emoji) && styles.reactionPillActive]}
          onPress={() => onReact(emoji)}
          hitSlop={6}
          testID={`message-reaction-${message.id}-${emoji}`}
        >
          <Text style={styles.reactionEmoji}>{emoji}</Text>
          <Text style={[styles.reactionCountText, message.myReactions.includes(emoji) && styles.reactionCountTextActive]}>
            {message.reactions[emoji]}
          </Text>
        </AppPressable>
      ))}
    </View>
  );
}

// A message with a photo, video, or voice note gets this instead -- all
// five emoji, always visible, one tap to react, no reveal step. Mirrors
// DocsGroupChatScreen.tsx's own MediaReactionRow exactly; the reason media
// gets this treatment there (reacting shouldn't cost an extra tap, and the
// media itself already owns the tap) applies just as much to a voice note
// here, whose own player (VoiceNotePlayer, below) already owns play/
// scrub/speed taps of its own -- wrapping it in a tap-to-reveal picker the
// way a plain text message gets would fight that player for the same tap.
function MediaReactionRowDoc({
  message,
  onReact,
}: {
  message: DocMessage;
  onReact: (emoji: string) => void;
}) {
  return (
    <View style={styles.reactionRow} testID={`message-media-reactions-${message.id}`}>
      {REACTION_EMOJIS.map((emoji) => {
        const myReaction = message.myReactions.includes(emoji);
        return (
          <AppPressable
            key={emoji}
            style={[styles.reactionPill, myReaction && styles.reactionPillActive]}
            onPress={() => onReact(emoji)}
            hitSlop={6}
            testID={`message-reaction-${message.id}-${emoji}`}
          >
            <Text style={styles.reactionEmoji}>{emoji}</Text>
            {message.reactions[emoji] > 0 && (
              <Text style={[styles.reactionCountText, myReaction && styles.reactionCountTextActive]}>{message.reactions[emoji]}</Text>
            )}
          </AppPressable>
        );
      })}
    </View>
  );
}

// Measured directly off the (unpadded) TextInput's own content box — the
// pill around it supplies the visible padding separately, so this is just
// line-height in, line-height out with no manual padding math (mixing the
// two turned out to double-count padding on web; see the PR description).
// One line settles at 20px; the cap below (~4 lines) lets a longer message
// grow the input without ever pushing the conversation off screen.
const MIN_INPUT_HEIGHT = 20;
const MAX_INPUT_HEIGHT = 80;

// Below this, a recording is almost certainly an accidental tap-and-release
// rather than an intended voice note.
const MIN_VOICE_NOTE_MS = 300;

type Props = {
  messages: DocMessage[];
  onSend: (input: SendMessageInput) => Promise<boolean>;
  onUnsend: (id: string) => void;
  // TUNE UP 12, item 3 -- edits the message's own text in place (sender
  // only; useDocThread.ts's editMessage already checks this, and RLS/the
  // doc_messages_edit_rules trigger, migration_061, enforce it for real).
  onEdit: (id: string, newBody: string) => boolean;
  // Prefills the draft and surfaces a photo attachment prompt above the
  // input — used by THE JOKER's VERIFY OWNERSHIP flow, which needs Doc to
  // see a photo of the physical deck.
  initialDraft?: string;
  emptyStateText: string;
  // MESSAGE DOC ROUND, JOB 1 — owned by useDocThread.ts (the caller),
  // threaded straight through so this view can show the real state rather
  // than assume everything's already loaded.
  loading: boolean;
  loadingOlder: boolean;
  hasMoreOlder: boolean;
  onLoadOlder: () => void;
  error: string | null;
  // Whether a photo/video/voice note is currently uploading — drives the
  // shared loading overlay on whatever's being sent, same rule every other
  // upload surface in this app already follows (no blank/white flash
  // while real content is on its way).
  sending: boolean;
  // EDIT EVERYTHING ROUND, item 3 — the database's own DELETE policy on
  // doc_messages has always let the sender OR an admin unsend a message
  // (see setup.sql's "the sender or admin can unsend a message" policy) —
  // this UI simply never offered that reach to admin before. Threaded
  // through from DocsInboxScreen (useCanModerate()); MessagesScreen's own
  // member-side usage never passes it, so a member's own long-press still
  // only ever reaches their own messages, exactly as before.
  isAdmin?: boolean;
  // TUNE UP 14, item 2 -- useDocThread.ts's own toggleReaction, the exact
  // same optimistic-update-then-real-write shape useGroupChat.ts's own
  // toggleReaction already uses for group chat. Never raises a
  // notification of any kind, per the brief.
  toggleReaction: (message: DocMessage, emoji: string) => void;
};

// SPEED ROUND: its own memoized piece, so typing, recording or reacting only
// draws the one message that changed, never the whole conversation.
const MessageBubble = React.memo(function MessageBubble({
  message,
  isAdmin,
  pickerOpen,
  onOpenMenu,
  onOpenMedia,
  onTogglePicker,
  onReact,
  onPick,
}: {
  message: DocMessage;
  isAdmin: boolean;
  pickerOpen: boolean;
  onOpenMenu: (message: DocMessage) => void;
  onOpenMedia: (message: DocMessage) => void;
  onTogglePicker: (id: string) => void;
  onReact: (message: DocMessage, emoji: string) => void;
  onPick: (message: DocMessage, emoji: string) => void;
}) {
  const hasMediaOrVoice = !!message.media || !!message.voice;
  const canOpenMenu = !message.pending && (message.mine || isAdmin);
  return (
    <View style={[styles.bubble, message.mine ? styles.bubbleMe : styles.bubbleDoc]} testID={`message-bubble-${message.id}`}>
      <View style={styles.bubbleHeaderRow}>
        {!message.pending && (
          <Text style={[styles.bubbleTimeText, message.mine && styles.bubbleTimeTextMe]} testID={`message-time-${message.id}`}>
            {timeLabel(message.createdAt)}
          </Text>
        )}
        {canOpenMenu && (
          <AppPressable
            {...preventBlurOnPress}
            onPress={() => onOpenMenu(message)}
            hitSlop={8}
            testID={`message-menu-${message.id}`}
          >
            <Ionicons name="ellipsis-horizontal" size={16} color={message.mine ? 'rgba(255,255,255,0.7)' : colors.textMuted} />
          </AppPressable>
        )}
      </View>
      {hasMediaOrVoice ? (
        <>
          {message.media && (
            <AppPressable onPress={() => onOpenMedia(message)} testID={`message-media-${message.id}`}>
              {message.media.type === 'image' ? (
                <LoadingImage uri={message.media.uri} style={styles.bubbleImage} />
              ) : (
                <VideoThumbnailBox
                  uri={message.media.uri}
                  width={200}
                  maxHeight={260}
                  borderRadius={10}
                  playIconSize={40}
                  testID={`message-media-${message.id}-video`}
                  style={styles.bubbleVideoMargin}
                />
              )}
            </AppPressable>
          )}
          {message.voice && (
            <VoiceNotePlayer
              uri={message.voice.uri}
              durationMs={message.voice.durationMs}
              variant={message.mine ? 'bubbleMine' : 'bubbleDoc'}
              testIDPrefix={`message-voice-${message.id}`}
            />
          )}
          {message.text.length > 0 && (
            <Text style={[styles.bubbleText, message.mine && styles.bubbleTextMe, noTextSelect]}>{message.text}</Text>
          )}
          {message.editedAt != null && (
            <Text style={[styles.editedTag, message.mine && styles.editedTagMe, noTextSelect]} testID={`message-edited-${message.id}`}>
              Edited
            </Text>
          )}
          <MediaReactionRowDoc message={message} onReact={(emoji) => onReact(message, emoji)} />
        </>
      ) : (
        <>
          <AppPressable
            onPress={() => onTogglePicker(message.id)}
            testID={`message-body-${message.id}`}
          >
            {message.text.length > 0 && (
              <Text style={[styles.bubbleText, message.mine && styles.bubbleTextMe, noTextSelect]}>{message.text}</Text>
            )}
            {message.editedAt != null && (
              <Text style={[styles.editedTag, message.mine && styles.editedTagMe, noTextSelect]} testID={`message-edited-${message.id}`}>
                Edited
              </Text>
            )}
          </AppPressable>
          <ActiveReactionRowDoc message={message} onReact={(emoji) => onReact(message, emoji)} />
          {pickerOpen && (
            <View style={styles.reactionPicker} testID={`message-reaction-picker-${message.id}`}>
              {REACTION_EMOJIS.map((emoji) => (
                <AppPressable
                  key={emoji}
                  style={styles.reactionPickerOption}
                  onPress={() => onPick(message, emoji)}
                  hitSlop={6}
                  testID={`message-reaction-picker-${message.id}-${emoji}`}
                >
                  <Text style={styles.reactionPickerEmoji}>{emoji}</Text>
                </AppPressable>
              ))}
            </View>
          )}
        </>
      )}
    </View>
  );
});

// The shared thread UI for a member <-> Doc conversation — bubbles, auto-
// grow input, voice notes, media attach/preview, unsend. Used both by
// MessagesScreen (a member's own thread) and DocsInboxScreen's thread
// detail (Doc replying to a specific member) — the data (which messages,
// how to send/unsend, what's currently loading) is entirely the caller's,
// via props, so this component itself has no idea whether it's showing the
// member's or the admin's side of the same conversation.
//
// MESSAGE DOC ROUND, JOB 1 — rendered as a bottom-anchored (inverted) list,
// the exact same PERFORMANCE ROUND fix DOC'S GROUP CHAT already proved:
// FlatList's own `inverted` prop draws the newest message at the visual
// bottom with zero scrolling, and loadOlder (useDocThread.ts) APPENDS
// older pages to the far (oldest) end of this same newest-first array —
// far from wherever the member is currently reading, which never moves
// anything already on screen. This is what makes "page older messages
// without the view jumping" hold with no scroll-position correction of
// any kind, exactly the same reasoning DocsGroupChatScreen's own comment
// already documents.
export function DocThreadView({
  messages,
  onSend,
  onUnsend,
  onEdit,
  initialDraft,
  emptyStateText,
  loading,
  loadingOlder,
  hasMoreOlder,
  onLoadOlder,
  error,
  sending,
  isAdmin = false,
  toggleReaction,
}: Props) {
  const [draft, setDraft] = useState('');
  const [draftHeight, setDraftHeight] = useState(MIN_INPUT_HEIGHT);
  const draftFocusRing = useFocusRing();
  const [media, setMedia] = useState<MediaAttachment | null>(null);
  // POLISH ROUND, item 3 -- this screen's own send() used to clear `media`
  // immediately, before the real upload (uploadMessageFile,
  // docsInboxCache.ts) even started, so there was never anything left to
  // show a sending state ON. `sendingMedia` now gates both when `media`
  // actually clears (only on a genuine success) and the dark overlay
  // rendered over the still-visible local preview below. It's set locally
  // here (rather than reading the shared `sending` prop directly) because
  // `sending` also covers a voice-note upload, which has no `media`
  // preview to gate at all.
  const [sendingMedia, setSendingMedia] = useState(false);
  const [photoPromptVisible, setPhotoPromptVisible] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordedVoice, setRecordedVoice] = useState<VoiceNote | null>(null);
  const [viewerMedia, setViewerMedia] = useState<MediaAttachment | null>(null);
  // TUNE UP 12, item 3 -- the message currently being re-typed, if any;
  // send() routes to onEdit instead of onSend while this is set.
  const [editingId, setEditingId] = useState<string | null>(null);
  // TUNE UP 14, item 2 -- the exact same "which text-only message's own
  // reaction picker is open" state DocsGroupChatScreen.tsx's own
  // pickerMessageId already uses, kept local to this component rather than
  // lifted to the two parent screens (MessagesScreen/DocsInboxScreen),
  // since this component already owns comparable local state (editingId).
  const [pickerMessageId, setPickerMessageId] = useState<string | null>(null);

  const listRef = useRef<FlatList<DocMessage>>(null);
  const insets = useSafeAreaInsets();
  const keyboardVisible = useKeyboardVisible();
  const { pick } = useMediaPicker(setMedia);

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder, 200);

  // Newest first — see this file's own top comment for why.
  const items = useMemo(() => [...messages].reverse(), [messages]);

  useEffect(() => {
    if (initialDraft) {
      setDraft(initialDraft);
      setPhotoPromptVisible(true);
    }
    // Only meant to run once, off the initial mount's initialDraft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cancelEditing = () => {
    setEditingId(null);
    setDraft('');
    setDraftHeight(MIN_INPUT_HEIGHT);
  };

  const send = async () => {
    if (!draft.trim() && !media) return;
    const text = draft.trim();
    // The keyboard closes so the message is seen landing.
    closeKeyboard();
    if (editingId) {
      const id = editingId;
      setEditingId(null);
      setDraft('');
      setDraftHeight(MIN_INPUT_HEIGHT);
      if (!onEdit(id, text)) showAlert("Couldn't Save", "That edit didn't go through. Check your connection and try again.");
      return;
    }
    const mediaToSend = media;
    setDraft('');
    setDraftHeight(MIN_INPUT_HEIGHT);
    setPhotoPromptVisible(false);
    // `media` stays visible (now under the sending overlay, below) for the
    // whole real upload -- only cleared on a genuine success, so a
    // failure never has to "restore" anything it never actually lost.
    setSendingMedia(true);
    // Not animated: iPhone drops a smooth scroll when the list changes at the
    // same moment, which is exactly what sending does.
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
    const ok = await onSend({ text, media: mediaToSend });
    setSendingMedia(false);
    if (ok) {
      setMedia(null);
    } else {
      showAlert("Couldn't Send", "That message didn't go through. Check your connection and try again.");
      setDraft(text);
    }
  };

  // TUNE UP 12, item 3 -- the long-press menu, and the existing three-dot
  // menu (openMenu in DocsGroupChatScreen's own case; here the same
  // openMessageMenu is reached both ways, see the renderItem onLongPress
  // below) both land here. Unsend now asks once first, per the brief
  // ("Unsend message?" / Unsend / Cancel) -- a deliberate step back from
  // the EDIT EVERYTHING ROUND's own no-confirm-at-all design, kept as a
  // judgment call: the confirm the brief asks for sits in FRONT of the
  // exact same undo-toast-backed onUnsend that round already built, so the
  // safety net underneath is unchanged, only the one extra tap in front of
  // it is new. Edit only ever shows for the sender's own message -- never
  // for admin on someone else's, matching "Members can only edit or unsend
  // their own messages" exactly (admin's own unsend-anyone reach is
  // untouched below).
  //
  // Only messages with something to do in it get the three dots (see
  // canOpenMenu in renderItem): your own, or any message for Doc.
  const openMessageMenu = (message: DocMessage) => {
    const options: { text: string; style?: 'default' | 'cancel' | 'destructive'; onPress?: () => void }[] = [];
    if (message.mine) {
      options.push({
        text: 'Edit',
        onPress: () => {
          setEditingId(message.id);
          setDraft(message.text);
        },
      });
    }
    options.push({
      text: 'Unsend',
      style: 'destructive',
      onPress: () => {
        showAlert('Unsend message?', undefined, [
          { text: 'Unsend', style: 'destructive', onPress: () => onUnsend(message.id) },
          { text: 'Cancel', style: 'cancel' },
        ]);
      },
    });
    options.push({ text: 'Cancel', style: 'cancel' });
    showAlert('Message', undefined, options);
  };

  const startRecording = async () => {
    const permission = await requestRecordingPermissionsAsync();
    if (!permission.granted) {
      showAlert(
        'Permission Needed',
        "Doc's Fitness uses your microphone to let you send voice notes to Doc. Turn on microphone access in Settings to continue.",
        [
          { text: 'Not Now', style: 'cancel' },
          { text: 'Open Settings', onPress: () => Linking.openSettings().catch(() => {}) },
        ]
      );
      return;
    }
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await recorder.prepareToRecordAsync();
    recorder.record();
    setIsRecording(true);
  };

  const cancelRecording = async () => {
    await recorder.stop();
    setIsRecording(false);
  };

  const stopRecording = async () => {
    // recorder.currentTime only updates on pause/stop events, not live while
    // recording — recorderState.durationMillis (from the polling hook below)
    // is the one that's actually kept current during an active recording.
    const durationMs = recorderState.durationMillis;
    await recorder.stop();
    setIsRecording(false);
    // Too short to be an intentional recording — silently back to idle
    // rather than surfacing a review row for what was almost certainly an
    // accidental tap.
    if (!recorder.uri || durationMs < MIN_VOICE_NOTE_MS) return;
    setRecordedVoice({ uri: recorder.uri, durationMs });
  };

  const discardRecordedVoice = () => setRecordedVoice(null);

  const [sendingVoice, setSendingVoice] = useState(false);
  const sendRecordedVoice = async () => {
    if (!recordedVoice) return;
    const voice = recordedVoice;
    setSendingVoice(true);
    const ok = await onSend({ text: '', voice });
    setSendingVoice(false);
    if (ok) {
      setRecordedVoice(null);
    } else {
      showAlert("Couldn't Send", "That voice note didn't go through. Check your connection and try again.");
    }
  };

  const hasDraftContent = draft.trim().length > 0 || media != null;
  const inputAreaBottomPadding = 16 + (keyboardVisible ? 0 : insets.bottom);

  // TUNE UP 14, item 1 -- no onLongPress anywhere on the bubble itself; the
  // header row's own three dot button (below) is the one, only way to reach
  // this message's menu now. A media or voice message gets the always
  // visible MediaReactionRowDoc (its own player/viewer already owns the
  // tap); a plain text message gets the tap to reveal ActiveReactionRowDoc
  // plus the full picker, via pickerMessageId, exactly mirroring
  // DocsGroupChatScreen.tsx's own text only branch.
  const openMenu = useStable(openMessageMenu);
  const openMedia = useStable((message: DocMessage) => setViewerMedia(message.media!));
  const togglePicker = useStable((id: string) => setPickerMessageId((cur) => (cur === id ? null : id)));
  const react = useStable(toggleReaction);
  const pickReaction = useStable((message: DocMessage, emoji: string) => {
    toggleReaction(message, emoji);
    setPickerMessageId(null);
  });
  const renderItem = ({ item: message }: { item: DocMessage }) => (
    <MessageBubble
      message={message}
      isAdmin={isAdmin}
      pickerOpen={pickerMessageId === message.id}
      onOpenMenu={openMenu}
      onOpenMedia={openMedia}
      onTogglePicker={togglePicker}
      onReact={react}
      onPick={pickReaction}
    />
  );

  // JOB 1, item 3 -- this sandbox has no way to genuinely reproduce a real-
  // device crash from inside the thread view (that's a process-level
  // event, not a JS exception -- see ScreenErrorBoundary's own comment on
  // this). This forces a real, ordinary render-phase throw instead, so a
  // check can prove App.tsx's wrapping ScreenErrorBoundary (with its own
  // BACK button) genuinely catches whatever DOES throw here, without
  // taking down the rest of the app -- the exact same "force what the real
  // mechanism would produce" convention DocsGroupChatScreen's own
  // __groupChatTestForceCrash already established. Real app code never
  // reads or writes this global.
  if (typeof window !== 'undefined' && (window as unknown as { __docThreadTestForceCrash?: boolean }).__docThreadTestForceCrash) {
    throw new Error('forced test crash (window.__docThreadTestForceCrash)');
  }

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {error ? (
        <BackendErrorNotice message={error} />
      ) : (
        <View style={styles.listWrap}>
          <FlatList
            ref={listRef}
            testID="doc-thread-list"
            data={items}
            // SPEED ROUND: enough for one screen comes with the tap. Fewer
            // than that and the list drew itself twice before it settled.
            initialNumToRender={14}
            maxToRenderPerBatch={6}
            updateCellsBatchingPeriod={150}
            renderItem={renderItem}
            keyExtractor={(item) => item.id}
            inverted
            style={styles.thread}
            // CHECKPOINT 8 TUNE UP 4, item 2 -- the empty state used to
            // land near the bottom of the screen, the same shape of bug
            // DocsGroupChatScreen's own welcome card had: a single flex
            // child with no flexGrow sizes to its own content at the
            // start of the (inverted, so visually bottom-anchored) flex
            // column. threadContentEmpty centers it in the whole
            // available area instead, scoped to exactly the one real
            // case (items.length === 0) that can ever render this empty
            // state at all -- a populated thread's own ordinary layout
            // is never touched.
            contentContainerStyle={items.length === 0 ? [styles.threadContent, styles.threadContentEmpty] : [styles.threadContent]}
            alwaysBounceVertical
            onEndReached={() => {
              if (hasMoreOlder && !loadingOlder) onLoadOlder();
            }}
            onEndReachedThreshold={2}
            // In inverted mode, a ListFooterComponent renders AFTER the
            // last data item — the OLDEST end, visually the TOP of the
            // screen: exactly where "loading earlier messages" belongs.
            ListFooterComponent={loadingOlder ? <Text style={styles.loadingOlderText}>Loading earlier messages…</Text> : null}
            ListEmptyComponent={
              !loading ? (
                <Text style={styles.emptyState} testID="thread-empty-state">
                  {emptyStateText}
                </Text>
              ) : null
            }
          />
          {/* JOB 1, item 2 — the shared loading state, shown only while
              genuinely nothing is cached yet (a first-ever open this
              session) — a cached reopen never sees this at all, since
              `loading` starts false the instant there's real cached
              content to show immediately. */}
          {loading && (
            <View style={styles.listLoadingOverlay} pointerEvents="none" testID="doc-thread-initial-loading">
              <MediaLoadingOverlay />
            </View>
          )}
        </View>
      )}

      <View nativeID="doc-thread-composer-keyboard-rise" style={[styles.bottomArea, { paddingBottom: inputAreaBottomPadding }]}>
        {editingId != null && (
          <View style={styles.editingBanner} testID="editing-message-banner">
            <Text style={styles.editingBannerText}>Editing message</Text>
            <AppPressable {...preventBlurOnPress} onPress={cancelEditing} hitSlop={8} testID="editing-message-cancel">
              <Ionicons name="close" size={16} color={colors.textMuted} />
            </AppPressable>
          </View>
        )}

        {photoPromptVisible && (
          <Text style={styles.photoHint} testID="verify-photo-prompt">
            ADD A PHOTO OF YOUR DECK OF WODS
          </Text>
        )}

        {media && (
          <View style={styles.mediaPreviewWrap} testID="message-media-preview">
            {media.type === 'image' ? (
              <LoadingImage uri={media.uri} style={styles.mediaPreviewThumb} uploading={sendingMedia} />
            ) : (
              <View style={[styles.mediaPreviewThumb, styles.mediaPreviewVideo]}>
                <Ionicons name="videocam" size={16} color={colors.white} />
                {/* POLISH ROUND, item 3 -- no real upload progress is
                    tracked for this send path (plain supabase.storage
                    .upload(), docsInboxCache.ts), so this is the honest
                    indeterminate spin, same as a video send anywhere else
                    in the app that has no progress-tracked path either. */}
                {sendingMedia && <MediaLoadingOverlay tone="dark" testID="message-media-preview-uploading" />}
              </View>
            )}
            {!sendingMedia && (
              <AppPressable {...preventBlurOnPress} style={styles.mediaPreviewRemove} onPress={() => setMedia(null)} testID="message-media-remove">
                <Ionicons name="close" size={12} color={colors.white} />
              </AppPressable>
            )}
          </View>
        )}

        {isRecording ? (
          <View style={styles.recordingRow} testID="voice-recording-row">
            <AppPressable {...preventBlurOnPress} onPress={cancelRecording} hitSlop={8} style={styles.recordingCancelButton} testID="voice-cancel-button">
              <Ionicons name="trash-outline" size={20} color={colors.textMuted} />
            </AppPressable>
            <View style={styles.recordingIndicator}>
              <View style={styles.recordingDot} />
              <Text style={styles.recordingTime}>{formatVoiceClock((recorderState.durationMillis ?? 0) / 1000)}</Text>
            </View>
            <AppPressable {...preventBlurOnPress} onPress={stopRecording} hitSlop={8} style={styles.sendButton} pressedStyle={styles.sendButtonPressed} testID="voice-stop-button">
              <Ionicons name="stop" size={18} color={colors.white} />
            </AppPressable>
          </View>
        ) : recordedVoice ? (
          <View style={styles.recordingRow} testID="voice-review-row">
            {!sendingVoice && (
              <AppPressable {...preventBlurOnPress} onPress={discardRecordedVoice} hitSlop={8} style={styles.recordingCancelButton} testID="voice-review-discard">
                <Ionicons name="trash-outline" size={20} color={colors.textMuted} />
              </AppPressable>
            )}
            <View style={styles.voiceReviewWrap}>
              <VoiceNotePlayer uri={recordedVoice.uri} durationMs={recordedVoice.durationMs} variant="review" testIDPrefix="voice-review" />
              {sendingVoice && <MediaLoadingOverlay testID="voice-review-sending" size={20} />}
            </View>
            {!sendingVoice && (
              <AppPressable {...preventBlurOnPress} onPress={sendRecordedVoice} hitSlop={8} style={styles.sendButton} pressedStyle={styles.sendButtonPressed} testID="voice-review-send">
                <Ionicons name="send" size={18} color={colors.white} />
              </AppPressable>
            )}
          </View>
        ) : (
          <View style={styles.inputRow}>
            <AppPressable {...preventBlurOnPress} onPress={pick} hitSlop={8} style={styles.attachButton} testID="attach-media-button">
              <Ionicons name="camera-outline" size={20} color={colors.text} />
            </AppPressable>
            <View style={[styles.inputPill, { borderColor: draftFocusRing.borderColor }]}>
              <TextInput
                style={[styles.input, { height: Math.min(MAX_INPUT_HEIGHT, Math.max(MIN_INPUT_HEIGHT, draftHeight)) }]}
                value={draft}
                onChangeText={(v) => {
                  setDraft(v);
                  syncAutoGrowHeight('message-draft-input', MIN_INPUT_HEIGHT, MAX_INPUT_HEIGHT, setDraftHeight);
                }}
                onFocus={draftFocusRing.onFocus}
                onBlur={draftFocusRing.onBlur}
                placeholder="Type a message..."
                placeholderTextColor={colors.textMuted}
                multiline
                autoCapitalize="sentences"
                autoCorrect
                spellCheck
                // `rows` isn't in TextInputProps' cross-platform typing, but
                // react-native-web supports it directly (it maps straight to
                // the underlying <textarea rows>) — without it, the browser's
                // own default of rows="2" inflates the very first
                // onContentSizeChange reading before any text is typed.
                {...({ rows: 1 } as { rows?: number })}
                // SPEED ROUND: an empty box is one line. Measuring it anyway held up
            // opening the screen.
            onContentSizeChange={!draft ? undefined : (e) => setDraftHeight(e.nativeEvent.contentSize.height)}
                nativeID="message-draft-input"
                aria-label="Message"
              />
            </View>
            {hasDraftContent ? (
              <AppPressable {...preventBlurOnPress} onPress={send} hitSlop={8} style={styles.sendButton} pressedStyle={styles.sendButtonPressed} testID="send-message-button">
                <Ionicons name="send" size={18} color={colors.white} />
              </AppPressable>
            ) : (
              <AppPressable {...preventBlurOnPress} onPress={startRecording} hitSlop={8} style={styles.micButton} testID="voice-note-button">
                <Ionicons name="mic-outline" size={20} color={colors.text} />
              </AppPressable>
            )}
          </View>
        )}
      </View>
      {/* inputAreaBottomPadding's insets.bottom is always 0 on web (no OS
          bridge feeds react-native-web's useSafeAreaInsets) -- this covers
          the real home-indicator gap in an installed, standalone iPhone PWA
          via a CSS env(safe-area-inset-bottom) rule, same fix as the tab
          bar and the group chat composer. Skipped while the keyboard is
          up, same as insets.bottom itself. */}
      {!keyboardVisible && (
        <SafeAreaBottomFill nativeID="doc-thread-composer-safe-area-fill" backgroundColor={colors.background} />
      )}

      <MediaViewer media={viewerMedia} onClose={() => setViewerMedia(null)} filenameHint="docs-fitness-message" />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  listWrap: {
    flex: 1,
  },
  thread: {
    flex: 1,
    paddingHorizontal: 20,
  },
  threadContent: {
    // `inverted` flips this whole content container (scaleY(-1),
    // confirmed in VirtualizedList's own source — the same DocsGroupChat
    // Screen comment documents it) — paddingTop is what actually lands at
    // the real, visual BOTTOM edge after that flip: the gap between the
    // newest message and the composer above it the original ScrollView's
    // own plain paddingBottom used to provide.
    paddingTop: 20,
  },
  // CHECKPOINT 8 TUNE UP 4, item 2 -- applied ONLY when the thread is
  // genuinely empty (data.length === 0), never merged onto threadContent
  // for an ordinary, populated thread: flexGrow fills the whole
  // available height (listWrap is flex:1) and justifyContent:'center'
  // then centers the single ListEmptyComponent cell inside it. A real
  // message list's own normal "bottom anchored, oldest-first scroll-up"
  // layout is completely untouched, since this style is never merged in
  // once itemCount > 0.
  threadContentEmpty: {
    flexGrow: 1,
    justifyContent: 'center',
    // threadContent's own paddingTop: 20 (the real, visual bottom-edge
    // gap after the scaleY(-1) flip, see that style's own comment) is
    // real but asymmetric -- merged underneath justifyContent:'center'
    // it would still shift the centered empty state by half that
    // padding (10px, confirmed directly by measuring against the real
    // list box's own midpoint before this line existed). paddingTop: 0
    // here overrides it for exactly the empty case, so the empty area
    // is genuinely symmetric and the text centers with zero offset.
    paddingTop: 0,
  },
  listLoadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingOlderText: {
    color: colors.textMuted,
    fontFamily: fonts.label,
    fontSize: 12,
    textAlign: 'center',
    paddingVertical: 10,
  },
  emptyState: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 14,
    textAlign: 'center',
    // CHECKPOINT 8 TUNE UP 4, item 2 -- no marginTop here on purpose, the
    // same reasoning as DocsGroupChatScreen's own welcomeCard: vertical
    // position is handled entirely by threadContentEmpty's own
    // flexGrow+justifyContent:'center' above.
    marginHorizontal: 24,
    lineHeight: 20,
  },
  bubble: {
    maxWidth: '80%',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 10,
  },
  bubbleDoc: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    alignSelf: 'flex-start',
  },
  bubbleMe: {
    backgroundColor: colors.green,
    alignSelf: 'flex-end',
  },
  bubbleText: {
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 15,
    lineHeight: 20,
  },
  bubbleTextMe: {
    color: colors.white,
  },
  // TUNE UP 12, item 3 -- a small, quiet tag under an edited message's own
  // text, matching the group chat's identical treatment.
  editedTag: {
    color: colors.textMuted,
    fontFamily: fonts.bodyMedium,
    fontSize: 11,
    marginTop: 2,
  },
  editedTagMe: {
    color: 'rgba(255,255,255,0.7)',
  },
  // TUNE UP 12, item 3 -- the "Editing message" banner above the composer,
  // shown only while editingId is set; its own cancel X calls
  // cancelEditing(), which clears both editingId and the draft text.
  editingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.background,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 8,
  },
  editingBannerText: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 0.5,
  },
  bubbleImage: {
    // A fixed width rather than '100%' — a media-only bubble (no caption)
    // has nothing else to size itself against, so a percentage width here
    // collapses the whole bubble down to its rounded corners.
    width: 200,
    aspectRatio: 1,
    borderRadius: 10,
    marginBottom: 8,
    backgroundColor: colors.background,
  },
  // CHECKPOINT 8 TUNE UP 10 item 2: VideoThumbnailBox already computes its
  // own width/aspectRatio/colors from the real video's own shape -- this
  // style only ever adds the matching marginBottom the photo bubble's own
  // bubbleImage style already carries, never a fixed box that would
  // clobber it.
  bubbleVideoMargin: {
    marginBottom: 8,
  },
  // TUNE UP 14, items 1/2/5 -- the three dot button and timestamp sit in
  // their own small row above the bubble's own content, mirroring
  // DocsGroupChatScreen.tsx's own messageHeaderRow/timeText layout.
  bubbleHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 4,
  },
  bubbleTimeText: {
    marginLeft: 'auto',
    color: colors.textMuted,
    fontFamily: fonts.label,
    fontSize: 11,
  },
  bubbleTimeTextMe: {
    color: 'rgba(255,255,255,0.7)',
  },
  // TUNE UP 14, item 2 -- the exact same reaction pill/picker styles
  // DocsGroupChatScreen.tsx already uses, copied here since this file has
  // its own, separate StyleSheet.
  reactionRow: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 6,
  },
  reactionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.card,
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  reactionPillActive: {
    backgroundColor: colors.greenDeep,
  },
  reactionEmoji: {
    fontSize: 13,
  },
  reactionCountText: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
  },
  reactionCountTextActive: {
    color: colors.gold,
  },
  reactionPicker: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
    alignSelf: 'flex-start',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  reactionPickerOption: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  reactionPickerEmoji: {
    fontSize: 20,
  },
  photoHint: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    letterSpacing: 1,
    marginBottom: 8,
  },
  mediaPreviewWrap: {
    position: 'relative',
    alignSelf: 'flex-start',
    marginBottom: 10,
  },
  mediaPreviewThumb: {
    width: 64,
    height: 64,
    borderRadius: 10,
    backgroundColor: colors.card,
  },
  mediaPreviewVideo: {
    backgroundColor: colors.greenDeep,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mediaPreviewRemove: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(18,33,28,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomArea: {
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
  },
  inputPill: {
    flex: 1,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  input: {
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 16,
    lineHeight: 21,
  },
  attachButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButtonPressed: {
    backgroundColor: colors.greenDeep,
  },
  recordingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  recordingCancelButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordingIndicator: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 40,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 20,
  },
  voiceReviewWrap: {
    flex: 1,
    position: 'relative',
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 20,
  },
  recordingDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: colors.scoreboardRed,
  },
  recordingTime: {
    color: colors.text,
    fontFamily: fonts.labelSemiBold,
    fontSize: 14,
    letterSpacing: 0.5,
    fontVariant: ['tabular-nums'],
  },
});

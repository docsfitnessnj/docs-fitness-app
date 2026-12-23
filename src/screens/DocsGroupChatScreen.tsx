import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  View,
  ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppPressable } from '../components/AppPressable';
import { Avatar } from '../components/Avatar';
import { DocsBadge } from '../components/brand/DocsBadge';
import { BackendErrorNotice } from '../components/BackendErrorNotice';
import { GifPicker } from '../components/GifPicker';
import { LoadingImage } from '../components/LoadingImage';
import { MediaLoadingOverlay } from '../components/MediaLoadingOverlay';
import { MediaViewer } from '../components/MediaViewer';
import { ModalHeader } from '../components/ModalHeader';
import { PostAuthorBadges } from '../components/PostAuthorBadges';
import { SafeAreaBottomFill } from '../components/SafeAreaBottomFill';
import { REACTION_EMOJIS } from '../context/CommunityContext';
import { useMembership } from '../context/MembershipContext';
import { useCanModerate, useDisplayName, useProfile } from '../context/ProfileContext';
import { GroupChatMessage, useGroupChat } from '../lib/useGroupChat';
import { MentionPicker } from '../components/MentionPicker';
import { MentionText } from '../components/MentionText';
import { useMentionPicker } from '../lib/useMentionPicker';
import { syncAutoGrowHeight } from '../lib/autoGrowTextInput';
import { MediaAttachment, ViewableMedia } from '../lib/media';
import { useIsDesktop } from '../lib/responsive';
import { useFocusRing } from '../lib/useFocusRing';
import { useKeyboardVisible } from '../lib/useKeyboardVisible';
import { useMediaPicker } from '../lib/useMediaPicker';
import { showAlert } from '../lib/alert';
import { noTextSelect } from '../lib/noTextSelect';
import { openMemberships } from '../lib/membershipsModal';
import { alwaysScrolls } from '../lib/alwaysScrolls';
import { preventBlurOnPress } from '../lib/preventBlurOnPress';
import { colors, fonts } from '../theme';

type Props = {
  visible: boolean;
  onClose: () => void;
};

// Round 115 dropped this screen's paddingTop from a flat 60 to just
// `insets.top`, chasing "dead space above the header" — but overshot:
// with no safe-area inset at all (every desktop browser, and some phones),
// that left literally zero gap, so BACK/title/ellipsis sat flush against
// the very top edge. This is the comfortable middle: real breathing room
// on top of whatever the safe area already accounts for, well short of
// the old screen's worth of dead space, never flush with the edge on any
// device — phone or desktop alike, since insets.top is 0 on desktop and
// this still applies on top of that.
const HEADER_TOP_BREATHING_ROOM = 14;

// PERFORMANCE ROUND, requirement 5 — a photo/video bubble's own real
// aspect ratio (message.mediaWidth/mediaHeight, migration_045.sql),
// clamped between a sensible min/max height so a pathologically wide or
// tall photo still reads as a chat bubble rather than taking over the
// screen (the same category of cap MediaAttachmentPicker.tsx already
// applies to the composer's own photo preview, via its own
// MAX_PREVIEW_HEIGHT_FRACTION — same idea, this file's own constants).
// Falls back to the app's original flat 180x180 square for a GIF (never
// measured — see useGroupChat.ts) or any message sent before these
// columns existed — zero shift either way, since neither case ever
// depended on the real image's own size to begin with.
const MEDIA_BOX_WIDTH = 180;
const MEDIA_BOX_MIN_HEIGHT = 120;
const MEDIA_BOX_MAX_HEIGHT = 260;

function mediaBoxSize(message: GroupChatMessage): { width: number; height: number } {
  if (message.mediaWidth && message.mediaHeight && message.mediaWidth > 0 && message.mediaHeight > 0) {
    const ratio = message.mediaWidth / message.mediaHeight;
    const rawHeight = MEDIA_BOX_WIDTH / ratio;
    const height = Math.min(MEDIA_BOX_MAX_HEIGHT, Math.max(MEDIA_BOX_MIN_HEIGHT, Math.round(rawHeight)));
    return { width: MEDIA_BOX_WIDTH, height };
  }
  return { width: MEDIA_BOX_WIDTH, height: MEDIA_BOX_WIDTH };
}

// Requirement 7 — "near the bottom" (in an inverted list's own scroll
// coordinates, contentOffset.y === 0 IS the true newest message) is a
// small tolerance, not a literal zero, since an ordinary scroll bounce or
// a sub-pixel rounding shouldn't flip this. Anything scrolled further than
// this is "reading history" — a new live message arriving there shows the
// NEW MESSAGES pill (below) instead of silently appearing where the
// member can't see it, and never auto-scrolls them down to it.
const NEAR_BOTTOM_THRESHOLD = 80;

function LockedView({ onClose }: { onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.container, { paddingTop: insets.top + HEADER_TOP_BREATHING_ROOM }]}>
      <ModalHeader title="DOC'S GROUP CHAT" onBack={onClose} backTestID="close-group-chat" />
      <View style={styles.lockedBody}>
        <DocsBadge variant="white" size={96} />
        <Text style={styles.lockedText} testID="group-chat-locked-text">
          Members only.
        </Text>
        <AppPressable
          style={styles.lockedButton}
          onPress={() => openMemberships('all')}
          testID="group-chat-view-memberships"
        >
          <Text style={styles.lockedButtonText}>VIEW MEMBERSHIPS</Text>
        </AppPressable>
      </View>
    </View>
  );
}

function dayLabel(ms: number): string {
  const date = new Date(ms);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const isSameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (isSameDay(date, today)) return 'TODAY';
  if (isSameDay(date, yesterday)) return 'YESTERDAY';
  return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).toUpperCase();
}

function timeLabel(ms: number): string {
  // hour12 explicit, not just relying on the en-US locale's own default --
  // see AGENTS.md's "12 hour clock everywhere" writeup.
  return new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
}

// TUNE UP 14, item 1 -- the shared Copy action every message's own menu now
// carries, web-only (this app's one real deployment target), the same
// navigator.clipboard.writeText pattern already established elsewhere in
// this app (PushSetupScreen.tsx's own copyToClipboard). Best-effort: no
// clipboard support, or a user who never granted the permission, just does
// nothing rather than throwing.
function copyMessageText(text: string) {
  if (typeof navigator !== 'undefined' && navigator.clipboard) {
    navigator.clipboard.writeText(text ?? '').catch(() => {});
  }
}

type ListItem = { kind: 'divider'; key: string; label: string } | { kind: 'message'; key: string; message: GroupChatMessage };

function buildListItems(messages: GroupChatMessage[]): ListItem[] {
  const items: ListItem[] = [];
  let lastDay: string | null = null;
  for (const message of messages) {
    const label = dayLabel(message.createdAt);
    if (label !== lastDay) {
      items.push({ kind: 'divider', key: `divider-${label}-${message.id}`, label });
      lastDay = label;
    }
    items.push({ kind: 'message', key: message.id, message });
  }
  return items;
}

function DateDivider({ label }: { label: string }) {
  return (
    <View style={styles.dateDivider} testID={`group-chat-date-divider-${label}`}>
      <View style={styles.dateDividerLine} />
      <Text style={styles.dateDividerText}>{label}</Text>
      <View style={styles.dateDividerLine} />
    </View>
  );
}

// The condensed, "only what's active" reaction pill row — text messages'
// tap-or-long-press-revealed summary.
function ActiveReactionRow({
  message,
  onReact,
}: {
  message: GroupChatMessage;
  onReact: (message: GroupChatMessage, emoji: string) => void;
}) {
  const activeEmojis = REACTION_EMOJIS.filter((emoji) => message.reactions[emoji] > 0);
  if (activeEmojis.length === 0) return null;
  return (
    <View style={styles.reactionRow}>
      {activeEmojis.map((emoji) => (
        <AppPressable
          key={emoji}
          style={[styles.reactionPill, message.myReactions.includes(emoji) && styles.reactionPillActive]}
          onPress={() => onReact(message, emoji)}
          hitSlop={6}
          testID={`group-chat-reaction-${message.id}-${emoji}`}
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

// Every message with a photo or video gets this instead — all four emoji,
// always visible, one tap to react (no reveal step). See the FIX 4 note on
// DocsGroupChatScreen below for why media and text behave differently here.
function MediaReactionRow({
  message,
  onReact,
}: {
  message: GroupChatMessage;
  onReact: (message: GroupChatMessage, emoji: string) => void;
}) {
  return (
    <View style={styles.reactionRow} testID={`group-chat-media-reactions-${message.id}`}>
      {REACTION_EMOJIS.map((emoji) => {
        const mine = message.myReactions.includes(emoji);
        return (
          <AppPressable
            key={emoji}
            style={[styles.reactionPill, mine && styles.reactionPillActive]}
            onPress={() => onReact(message, emoji)}
            hitSlop={6}
            testID={`group-chat-reaction-${message.id}-${emoji}`}
          >
            <Text style={styles.reactionEmoji}>{emoji}</Text>
            {message.reactions[emoji] > 0 && (
              <Text style={[styles.reactionCountText, mine && styles.reactionCountTextActive]}>{message.reactions[emoji]}</Text>
            )}
          </AppPressable>
        );
      })}
    </View>
  );
}

// POLISH ROUND, item 3 -- replaces the old gold horizontal bar + "SENDING"
// label with the one shared sending overlay (MediaLoadingOverlay, dark
// tone) every other upload surface in this app now uses: a real progress
// sweep when useGroupChat.ts's own uploadGroupChatFile has a progress-
// tracked upload underway (a photo, or a video on a path with a session
// token for the progress-tracked XHR), or an honest indeterminate spin
// when it doesn't -- the same real-progress-or-honest-spin rule this file
// already followed before this round, just reusing the shared ring
// mechanism (Doc's Stories own pattern, Round 67) instead of a bespoke bar.
function UploadProgressOverlay({ progress }: { progress: number | 'indeterminate' | undefined }) {
  return (
    <MediaLoadingOverlay
      tone="dark"
      size={32}
      progress={typeof progress === 'number' ? progress : undefined}
      indeterminate={typeof progress !== 'number'}
      testID="group-chat-upload-progress"
    />
  );
}

// Memoized so a Realtime event touching ONE message (a new reaction, a new
// message appended) only re-renders that message's own row, not all 50 —
// see the perf note on the FlatList itself in DocsGroupChatScreen for why
// this matters for "open, scroll, send, react, back out, all feeling
// immediate" with a media-heavy thread.
const MessageRow = React.memo(function MessageRow({
  message,
  canModerate,
  myName,
  pickerOpen,
  onDelete,
  onStartEdit,
  onTogglePicker,
  onReact,
  onOpenViewer,
}: {
  message: GroupChatMessage;
  canModerate: boolean;
  myName: string;
  pickerOpen: boolean;
  onDelete: (id: string) => void;
  // TUNE UP 12, item 3 -- opens the composer in edit mode for this exact
  // message (mine only; useGroupChat.ts's editMessage, and the real
  // group_chat_messages_edit_rules trigger, migration_061, both enforce
  // this server side regardless of what this screen offers).
  onStartEdit: (message: GroupChatMessage) => void;
  onTogglePicker: (id: string) => void;
  onReact: (message: GroupChatMessage, emoji: string) => void;
  onOpenViewer: (message: GroupChatMessage) => void;
}) {
  const isMine = message.senderName === myName;
  const canShowMenu = isMine || canModerate;
  const hasMedia = !!message.mediaUrl;
  // PERFORMANCE ROUND, requirement 5 — computed once per message, from
  // data already on the message object (never from the image itself), so
  // the box is exactly the right size on the very first render, before
  // anything has loaded. See mediaBoxSize's own comment above.
  const mediaBox = mediaBoxSize(message);
  const mediaBoxDims: StyleProp<ViewStyle> = { width: mediaBox.width, height: mediaBox.height };

  // FIX ROUND: the real cause of "a photo renders as a blank white box"
  // -- confirmed by reading sendMessage directly, not guessed at. Today's
  // send path already uploads the real file to Supabase Storage and
  // writes the real public URL (uploadGroupChatMedia, see useGroupChat.ts)
  // before the insert ever happens; the one deliberate exception is a GIF,
  // which sends GIPHY's own CDN URL as-is. A message with a dead/blob:
  // media_url is therefore stale DATA from before that upload mechanism
  // existed (the exact "logged landmine" this house's own AGENTS.md
  // already documents for the Community feed's older addTextPost bug) --
  // nothing in this round's send path can produce one today. What WAS
  // missing is any rendering-side signal for when that old data (or any
  // other dead URL) fails to load at all: the <Image> had no onError, so
  // a failed load painted nothing but messagePhotoWrap's own flat
  // background -- indistinguishable from "still loading." These two flags
  // (one per message instance, since a FlatList row remounts fresh per
  // distinct key) just track that and swap in an honest fallback instead.
  const [photoFailed, setPhotoFailed] = useState(false);
  const [thumbFailed, setThumbFailed] = useState(false);
  // POLISH ROUND, item 2 -- tracks whether the real bytes have actually
  // decoded and painted yet, so the shared MediaLoadingOverlay (below) can
  // cover the box until then instead of the blank "under a second of
  // white" a real device reported. Reset isn't needed per-message here --
  // each FlatList row remounts fresh per distinct message id (see the
  // comment on photoFailed/thumbFailed above), so these always start
  // false for a genuinely new message.
  const [photoLoaded, setPhotoLoaded] = useState(false);
  const [thumbLoaded, setThumbLoaded] = useState(false);

  // EDIT EVERYTHING ROUND, item 3/4 -- deleteMessage is the shared
  // undo-bar flow (useGroupChat.ts, undoToast.ts): Unsend below still
  // routes to it, with the undo bar as the only safety net underneath.
  //
  // TUNE UP 12, item 3 -- Edit and Unsend, the same long-press menu shape
  // DocThreadView.tsx's own openMessageMenu already established for
  // Message Doc (this is the identical function, reached here by the
  // three-dot ellipsis next to the timestamp -- see renderItem below).
  // Unsend asks once first ("Unsend message?" / Unsend / Cancel), sitting
  // in FRONT of the existing undo-bar deleteMessage call, never replacing
  // it. Edit only ever shows for the sender's own message -- never for
  // admin on someone else's, matching "Members can only edit or unsend
  // their own messages" exactly.
  //
  // TUNE UP 14, item 1 -- every message now gets the three-dot button
  // (not just a message canShowMenu already governed), so this menu is
  // reachable on ANY message, mine or someone else's. Copy is
  // unconditional either way. Unsend is gated inside the menu itself now
  // (isMine, or canModerate -- Doc, in the group chat only) rather than
  // by whether the button rendered at all; on someone else's message for
  // an ordinary member this menu is just Copy/Cancel.
  const openMenu = () => {
    const buttons: { text: string; style?: 'default' | 'cancel' | 'destructive'; onPress?: () => void }[] = [];
    if (isMine) {
      buttons.push({ text: 'Edit', onPress: () => onStartEdit(message) });
    }
    buttons.push({ text: 'Copy', onPress: () => copyMessageText(message.text) });
    if (canShowMenu) {
      buttons.push({
        text: 'Unsend',
        style: 'destructive',
        onPress: () => {
          showAlert('Unsend message?', undefined, [
            { text: 'Unsend', style: 'destructive', onPress: () => onDelete(message.id) },
            { text: 'Cancel', style: 'cancel' },
          ]);
        },
      });
    }
    buttons.push({ text: 'Cancel', style: 'cancel' });
    showAlert(message.senderName, undefined, buttons);
  };

  return (
    <View style={[styles.messageRow, message.pending && styles.messageRowPending]} testID={`group-chat-message-${message.id}`}>
      <Avatar name={message.senderName} uri={message.senderAvatarUrl} size={32} />
      <View style={styles.messageBody}>
        <View style={styles.messageHeaderRow}>
          <Text style={styles.senderName} numberOfLines={1}>
            {message.senderName}
          </Text>
          <PostAuthorBadges author={message.senderName} authorId={message.senderId} />
          {message.pending ? (
            <Ionicons name="time-outline" size={12} color={colors.textMuted} testID={`group-chat-message-pending-${message.id}`} />
          ) : (
            <Text style={styles.timeText}>{timeLabel(message.createdAt)}</Text>
          )}
          {/* TUNE UP 14, item 1 -- every message gets the dots now, not
              just one canShowMenu already governed; Copy alone is always
              reachable, with Edit/Unsend layered in by openMenu itself
              based on ownership/admin. */}
          {!message.pending && (
            <AppPressable onPress={openMenu} hitSlop={8} testID={`group-chat-message-menu-${message.id}`}>
              <Ionicons name="ellipsis-horizontal" size={16} color={colors.textMuted} />
            </AppPressable>
          )}
        </View>

        {/* Text alone keeps the original light-touch interaction: tap or
            long-press the message to reveal a picker, small counts only
            for reactions that are actually there. A photo or video instead
            gets the reaction row below it immediately (FIX 4) — reacting
            to it shouldn't cost an extra tap — and tapping the media
            itself opens it full screen (FIX 5) instead of toggling a
            picker, so the two affordances don't fight over the same tap. */}
        {hasMedia ? (
          <>
            {!!message.text && <Text style={[styles.messageText, noTextSelect]}><MentionText text={message.text} /></Text>}
            {message.editedAt != null && (
              <Text style={[styles.editedTag, noTextSelect]} testID={`group-chat-message-edited-${message.id}`}>
                Edited
              </Text>
            )}
            {/* TUNE UP 14, item 1 -- holding a message does nothing at all
                now; the three-dot button above is the one way to reach
                this menu, for every message. */}
            <AppPressable onPress={() => onOpenViewer(message)} testID={`group-chat-message-media-${message.id}`}>
              {message.mediaType === 'video' ? (
                // The list NEVER loads the actual video file (FIX 3) — only
                // this lightweight poster frame, captured client-side at
                // send time (see videoThumbnail.ts). The real file is only
                // fetched once the viewer taps through to MediaViewer. No
                // thumbnail (capture failed, or an older message sent
                // before this fix) falls back to the plain placeholder --
                // same treatment now for a thumbnail that EXISTS but fails
                // to actually load.
                <View style={[styles.messageVideo, mediaBoxDims]} testID={`group-chat-message-media-box-${message.id}`}>
                  {message.thumbnailUrl && !thumbFailed && (
                    <Image
                      source={{ uri: message.thumbnailUrl }}
                      style={styles.messageVideoThumb}
                      onLoad={() => setThumbLoaded(true)}
                      onError={() => setThumbFailed(true)}
                    />
                  )}
                  <Ionicons name="play-circle" size={40} color={colors.white} style={styles.messageVideoPlayIcon} />
                  {/* POLISH ROUND, item 2 -- only a real thumbnail that's
                      actually still loading gets the spinner; no
                      thumbnail at all (capture failed, or an older
                      message) is the intentional green-placeholder-plus-
                      play-icon state, never "loading." */}
                  {!!message.thumbnailUrl && !thumbFailed && !thumbLoaded && (
                    <MediaLoadingOverlay tone="dark" testID="group-chat-video-thumb-loading" />
                  )}
                  {message.pending && <UploadProgressOverlay progress={message.uploadProgress} />}
                </View>
              ) : photoFailed ? (
                <View
                  style={[styles.messagePhotoWrap, mediaBoxDims, styles.messagePhotoFailed]}
                  testID={`group-chat-message-media-failed-${message.id}`}
                >
                  <Ionicons name="image-outline" size={28} color={colors.textMuted} />
                  <Text style={styles.messagePhotoFailedText}>Photo unavailable</Text>
                </View>
              ) : (
                <View style={[styles.messagePhotoWrap, mediaBoxDims]} testID={`group-chat-message-media-box-${message.id}`}>
                  <Image
                    source={{ uri: message.mediaUrl! }}
                    style={styles.messagePhoto}
                    onLoad={() => setPhotoLoaded(true)}
                    onError={() => setPhotoFailed(true)}
                  />
                  {/* POLISH ROUND, item 1 -- the real "blank white box for
                      under a second" bug: never a bare background while
                      the photo (a real remote URL, or the Round 82
                      downscaled local blob preview for a still-pending
                      send) decodes. */}
                  {!photoLoaded && <MediaLoadingOverlay tone="light" testID="group-chat-photo-loading" />}
                  {message.pending && <UploadProgressOverlay progress={message.uploadProgress} />}
                </View>
              )}
            </AppPressable>
            <MediaReactionRow message={message} onReact={onReact} />
          </>
        ) : (
          <>
            {/* TUNE UP 14, item 1 -- holding a message does nothing at all
                now; tapping it still toggles the reaction picker exactly
                as before, and the three-dot button above is the one way
                to reach Edit/Copy/Unsend. */}
            <AppPressable onPress={() => onTogglePicker(message.id)} testID={`group-chat-message-body-${message.id}`}>
              {!!message.text && <Text style={[styles.messageText, noTextSelect]}><MentionText text={message.text} /></Text>}
              {message.editedAt != null && (
                <Text style={[styles.editedTag, noTextSelect]} testID={`group-chat-message-edited-${message.id}`}>
                  Edited
                </Text>
              )}
            </AppPressable>
            <ActiveReactionRow message={message} onReact={onReact} />
            {pickerOpen && (
              <View style={styles.reactionPicker} testID={`group-chat-reaction-picker-${message.id}`}>
                {REACTION_EMOJIS.map((emoji) => (
                  <AppPressable
                    key={emoji}
                    style={styles.reactionPickerOption}
                    onPress={() => onReact(message, emoji)}
                    hitSlop={6}
                    testID={`group-chat-reaction-picker-${message.id}-${emoji}`}
                  >
                    <Text style={styles.reactionPickerEmoji}>{emoji}</Text>
                  </AppPressable>
                ))}
              </View>
            )}
          </>
        )}
      </View>
    </View>
  );
});

function PinnedPromptCard({ prompt }: { prompt: string }) {
  return (
    <View style={styles.promptCard} testID="group-chat-pinned-prompt">
      <Text style={styles.promptEyebrow}>PINNED</Text>
      <Text style={styles.promptText}>{prompt}</Text>
    </View>
  );
}

// FIX 4 (round 115): a quiet, one-time orientation for an empty thread with
// no admin pinned prompt set — deliberately lighter-weight than
// PinnedPromptCard (no gold border/eyebrow) so it never competes with a
// real pinned prompt for attention; it only ever renders in the ONE
// condition a pinned prompt can't already cover that role (see
// DocsGroupChatScreen's own render below — pinned prompt set always wins,
// whether or not the thread has messages yet). Disappears for good the
// moment either becomes true: a pinned prompt gets set, or anyone sends
// the first message.
function WelcomeCard() {
  return (
    <View style={styles.welcomeCard} testID="group-chat-welcome-card">
      <Text style={styles.welcomeText}>Welcome to Doc's Group Chat. The whole crew is in here. Say something.</Text>
    </View>
  );
}

function PinnedPromptEditor({
  initialValue,
  onSave,
  onCancel,
}: {
  initialValue: string;
  onSave: (text: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initialValue);
  return (
    <View style={styles.promptEditor} testID="group-chat-pinned-prompt-editor">
      <Text style={styles.promptEyebrow}>PINNED PROMPT</Text>
      <TextInput
        style={styles.promptInput}
        value={value}
        onChangeText={setValue}
        placeholder="Say something to the whole chat"
        placeholderTextColor={colors.textMuted}
        multiline
        testID="group-chat-pinned-prompt-input"
      />
      <View style={styles.promptEditorRow}>
        <AppPressable
          {...preventBlurOnPress}
          style={styles.promptEditorCancel}
          onPress={onCancel}
          testID="group-chat-pinned-prompt-cancel"
        >
          <Text style={styles.promptEditorCancelText}>CANCEL</Text>
        </AppPressable>
        <AppPressable
          {...preventBlurOnPress}
          style={styles.promptEditorSave}
          onPress={() => onSave(value.trim())}
          testID="group-chat-pinned-prompt-save"
        >
          <Text style={styles.promptEditorSaveText}>SAVE</Text>
        </AppPressable>
      </View>
    </View>
  );
}

// One line at rest, grows with content up to ~5 lines, then scrolls
// internally — measured directly off the (unpadded) TextInput's own content
// box, same pattern as DocThreadView's MESSAGE DOC DIRECTLY composer, which
// already gets this right. Desktop uses its own larger line height.
const MIN_INPUT_HEIGHT = 21;
const MAX_INPUT_HEIGHT = 105; // 5 lines at 21px
const MIN_INPUT_HEIGHT_DESKTOP = 23;
const MAX_INPUT_HEIGHT_DESKTOP = 115; // 5 lines at 23px

function Composer({
  muted,
  sendError,
  isDesktop,
  onSend,
  onDismissSendError,
  editingMessage,
  onCancelEdit,
  onEditSave,
}: {
  muted: boolean;
  sendError: string | null;
  isDesktop: boolean;
  onSend: (text: string, media: ViewableMedia | null, mentionedIds?: string[]) => Promise<boolean>;
  onDismissSendError: () => void;
  // TUNE UP 12, item 3 -- while editingMessage is set, this composer shows
  // the "Editing message" banner, prefills its own text from the message
  // being edited, and its own send button calls onEditSave instead of the
  // normal onSend flow. Mirrors DocThreadView's own editingId/cancelEditing
  // shape exactly, just owned here by the parent (DocsGroupChatScreen)
  // rather than by this component, since the long-press menu that starts an
  // edit lives on MessageRow, a sibling of this component, not inside it.
  editingMessage: GroupChatMessage | null;
  onCancelEdit: () => void;
  onEditSave: (id: string, newBody: string) => boolean;
}) {
  const [text, setText] = useState('');
  const [media, setMedia] = useState<MediaAttachment | null>(null);
  const [sending, setSending] = useState(false);
  const [inputContentHeight, setInputContentHeight] = useState(MIN_INPUT_HEIGHT);
  const [gifPickerOpen, setGifPickerOpen] = useState(false);
  // A tap in the grid only stages a GIF here -- same "pick, then review,
  // then actually send" shape as a photo/video (media, above) and as the
  // comment composer's own GIF flow (PostDetailModal.tsx), which already
  // separates picking a GIF from posting it via its own SEND button. A tap
  // in a real chat app often just means "let me look at it," so the grid
  // never sends on its own; only this panel's SEND button does.
  const [selectedGifUrl, setSelectedGifUrl] = useState<string | null>(null);
  const focusRing = useFocusRing();
  const inputRef = useRef<TextInput>(null);
  const growInput = () =>
    syncAutoGrowHeight(
      'group-chat-input-field',
      isDesktop ? MIN_INPUT_HEIGHT_DESKTOP : MIN_INPUT_HEIGHT,
      isDesktop ? MAX_INPUT_HEIGHT_DESKTOP : MAX_INPUT_HEIGHT,
      setInputContentHeight
    );
  const mentions = useMentionPicker('group-chat-input-field', text, (next) => {
    setText(next);
    requestAnimationFrame(growInput);
  });
  const { pick } = useMediaPicker((picked) => {
    setMedia(picked);
    onDismissSendError();
  });

  // TUNE UP 12, item 3 -- the moment a long-press's own Edit tap sets
  // editingMessage (DocsGroupChatScreen's own state, passed down as a
  // prop), prefill this composer's text with that exact message's current
  // body and focus the input, same as DocThreadView's own
  // setEditingId/setDraft pair does inline from its menu handler -- done
  // here, in an effect, rather than there, because the menu that starts an
  // edit lives on a sibling component (MessageRow), not this one.
  useEffect(() => {
    if (!editingMessage) return;
    setText(editingMessage.text);
    syncAutoGrowHeight(
      'group-chat-input-field',
      isDesktop ? MIN_INPUT_HEIGHT_DESKTOP : MIN_INPUT_HEIGHT,
      isDesktop ? MAX_INPUT_HEIGHT_DESKTOP : MAX_INPUT_HEIGHT,
      setInputContentHeight
    );
    inputRef.current?.focus();
    // editingMessage.id, not the whole object, as the dep -- a Realtime echo
    // of this exact edit (useGroupChat's own UPDATE listener) replaces the
    // message object in place with a new reference carrying the same id,
    // which must never re-trigger this effect and stomp whatever the
    // member has typed since.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingMessage?.id]);

  const cancelEditing = () => {
    onCancelEdit();
    setText('');
    setInputContentHeight(MIN_INPUT_HEIGHT);
  };

  const closeGifFlow = () => {
    setGifPickerOpen(false);
    setSelectedGifUrl(null);
  };

  const handleSendSelectedGif = () => {
    if (!selectedGifUrl) return;
    const url = selectedGifUrl;
    Keyboard.dismiss();
    closeGifFlow();
    void onSend('', { uri: url, type: 'gif' });
  };

  if (muted) {
    return (
      <View style={styles.mutedComposer} testID="group-chat-muted-composer">
        <Text style={styles.mutedText}>Posting is turned off for your account.</Text>
      </View>
    );
  }

  const canSend = (text.trim().length > 0 || !!media) && !sending;

  const handleSend = async () => {
    if (!canSend) return;
    // The keyboard closes so the message is seen landing.
    Keyboard.dismiss();
    // TUNE UP 12, item 3 -- while editing, this button saves the edit in
    // place instead of sending a new message. onEditSave is synchronous
    // (useGroupChat's own editMessage applies the optimistic update and
    // fires the real write itself, matching deleteMessage's own shape) so
    // there's nothing to await here; a false return (a trimmed-empty body,
    // or the sender check failing -- it never should, since this composer
    // only ever enters edit mode via the sender's own long-press) just
    // leaves the text in place rather than silently clearing it.
    if (editingMessage) {
      const id = editingMessage.id;
      const newBody = text;
      if (onEditSave(id, newBody)) {
        cancelEditing();
      }
      return;
    }
    // Optimistic (FIX 2): clear immediately rather than waiting on the
    // send to resolve — the message already appears in the list via
    // useGroupChat's own optimistic update the instant onSend is called.
    // A failure removes it there and shows a quiet note (sendError,
    // rendered below) instead of this composer re-populating the text or
    // blocking on an alert.
    const sentText = text;
    const sentMedia = media;
    const mentionedIds = mentions.mentionedIds(sentText);
    mentions.reset();
    setText('');
    setMedia(null);
    setInputContentHeight(MIN_INPUT_HEIGHT);
    setSending(true);
    await onSend(sentText, sentMedia, mentionedIds);
    setSending(false);
  };

  // Desktop convention: Enter sends, Shift+Enter inserts a newline. Phone
  // keyboards don't have a physical Enter key in the same sense (mobile
  // messaging apps universally treat it as "new line," with a dedicated
  // send button instead) so this is desktop-only.
  const handleKeyPress = (e: { nativeEvent: { key?: string; shiftKey?: boolean }; preventDefault?: () => void }) => {
    if (!isDesktop) return;
    if (e.nativeEvent.key === 'Enter' && !e.nativeEvent.shiftKey) {
      e.preventDefault?.();
      handleSend();
    }
  };

  return (
    <View style={[styles.composerWrap, isDesktop && styles.composerWrapDesktop]}>
      <MentionPicker matches={mentions.matches} onSelect={mentions.select} floating />
      {editingMessage != null && (
        <View style={styles.editingBanner} testID="editing-message-banner">
          <Text style={styles.editingBannerText}>Editing message</Text>
          <AppPressable {...preventBlurOnPress} onPress={cancelEditing} hitSlop={8} testID="editing-message-cancel">
            <Ionicons name="close" size={16} color={colors.textMuted} />
          </AppPressable>
        </View>
      )}
      {sendError && (
        <AppPressable {...preventBlurOnPress} onPress={onDismissSendError} testID="group-chat-send-error">
          <Text style={styles.sendErrorText}>{sendError}</Text>
        </AppPressable>
      )}
      {media && (
        <View style={styles.composerMediaPreview} testID="group-chat-photo-preview">
          {media.type === 'video' ? (
            <View style={[styles.composerMediaImage, styles.composerMediaVideo]}>
              <Ionicons name="videocam" size={16} color={colors.white} />
            </View>
          ) : (
            <LoadingImage uri={media.uri} style={styles.composerMediaImage} />
          )}
          <AppPressable
            {...preventBlurOnPress}
            style={styles.composerMediaRemove}
            onPress={() => setMedia(null)}
            testID="group-chat-remove-photo"
          >
            <Ionicons name="close" size={12} color={colors.white} />
          </AppPressable>
        </View>
      )}
      {gifPickerOpen &&
        (selectedGifUrl ? (
          <View style={styles.gifSelectedPanel} testID="group-chat-gif-selected">
            <AppPressable
              {...preventBlurOnPress}
              onPress={() => setSelectedGifUrl(null)}
              hitSlop={8}
              style={styles.gifBackRow}
              testID="group-chat-gif-back"
            >
              <Ionicons name="chevron-back" size={16} color={colors.textMuted} />
              <Text style={styles.gifBackText}>BACK TO GIFS</Text>
            </AppPressable>
            <LoadingImage uri={selectedGifUrl} style={styles.gifSelectedImage} resizeMode="contain" />
            <AppPressable
              {...preventBlurOnPress}
              style={styles.gifSelectedSend}
              onPress={handleSendSelectedGif}
              testID="group-chat-send-gif"
            >
              <Text style={styles.gifSelectedSendText}>SEND</Text>
            </AppPressable>
          </View>
        ) : (
          <GifPicker onClose={closeGifFlow} onSelect={(gif) => setSelectedGifUrl(gif.sendUrl)} />
        ))}
      <View style={styles.composerRow}>
        <AppPressable
          {...preventBlurOnPress}
          onPress={pick}
          hitSlop={8}
          style={styles.composerAttach}
          testID="group-chat-attach-photo"
        >
          <Ionicons name="camera-outline" size={20} color={colors.green} />
        </AppPressable>
        <AppPressable
          {...preventBlurOnPress}
          onPress={() => (gifPickerOpen ? closeGifFlow() : setGifPickerOpen(true))}
          hitSlop={8}
          style={styles.composerAttach}
          testID="group-chat-attach-gif"
        >
          <Text style={styles.gifButtonText}>GIF</Text>
        </AppPressable>
        <View
          style={[
            styles.composerInputPill,
            isDesktop && styles.composerInputPillDesktop,
            { borderColor: focusRing.borderColor },
          ]}
        >
          <TextInput
            ref={inputRef}
            style={[
              styles.composerInput,
              isDesktop && styles.composerInputDesktop,
              {
                height: Math.min(
                  isDesktop ? MAX_INPUT_HEIGHT_DESKTOP : MAX_INPUT_HEIGHT,
                  Math.max(isDesktop ? MIN_INPUT_HEIGHT_DESKTOP : MIN_INPUT_HEIGHT, inputContentHeight)
                ),
              },
            ]}
            value={text}
            onChangeText={(v) => {
              setText(v);
              onDismissSendError();
              growInput();
              mentions.track(v);
            }}
            onKeyPress={handleKeyPress as any}
            onContentSizeChange={(e) => setInputContentHeight(e.nativeEvent.contentSize.height)}
            onFocus={focusRing.onFocus}
            onBlur={() => {
              focusRing.onBlur();
              mentions.close();
            }}
            // Without this, the browser's own default of rows="2" inflates
            // the very first onContentSizeChange reading before any text is
            // typed, so the pill would start a line taller than it should.
            {...({ rows: 1 } as { rows?: number })}
            placeholder="Say something"
            placeholderTextColor={colors.textMuted}
            multiline
            autoCapitalize="sentences"
            autoCorrect
            spellCheck
            // Plain conversational text, not a credentials/contact/payment
            // field. These attributes are what's actually supported for
            // suppressing iOS's AutoFill accessory bar (key/card/location
            // icons) from a web page — same pattern already used for the
            // Community composer's title/body fields (CreatePostModal.tsx).
            // FIX 6 (2nd attempt) note: Safari deliberately does not treat
            // `autocomplete=off` as authoritative on fields it heuristically
            // suspects could be a credential/contact field — this has been
            // true since iOS 11 as a declared anti-pattern-prevention
            // measure, not a bug in this app, and no combination of HTML
            // attributes available to a web page can override it (confirmed
            // against current Safari/WebKit release notes and WHATWG's own
            // autofill spec, which explicitly allows a UA to ignore `off`).
            // The one further lever tried here is `name` — an unexpected,
            // non-credential-shaped value, since Safari's heuristic also
            // weighs the field's name/id, not just autocomplete — everything
            // else in this list was already in place as of round 113. If the
            // bar still shows on a real device, that's this platform
            // limitation, not something left unfixed; the composer's spacing
            // (below) is what actually keeps the layout breathing around it
            // regardless of whether Safari shows it.
            autoComplete="off"
            textContentType="none"
            importantForAutofill="no"
            inputMode="text"
            {...({ name: 'group-chat-message-text' } as { name?: string })}
            nativeID="group-chat-input-field"
            testID="group-chat-input"
            aria-label="Message the group chat"
          />
        </View>
        <AppPressable
          {...preventBlurOnPress}
          style={[styles.sendButton, !canSend && styles.sendButtonDisabled]}
          pressedStyle={styles.sendButtonPressed}
          onPress={handleSend}
          disabled={!canSend}
          testID="group-chat-send"
        >
          <Ionicons name="arrow-up" size={18} color={colors.white} />
        </AppPressable>
      </View>
    </View>
  );
}

// DOC'S GROUP CHAT — the couch to Community's stage. One live group chat for
// the whole paid membership, backed by migration_012.sql + migration_013.sql
// (group_chat_messages / group_chat_cheers / group_chat_settings) with
// Supabase Realtime for new messages, reactions, soft deletes, and the
// member's own mute flag. Reactions use the same 4-emoji set as the
// Community feed (shaka, fire, flex, heart) — tap or long-press a message to
// open the picker, tap an existing pill to toggle your own reaction off.
// "X IN THE CHAT" rides a presence channel — no database writes. (A typing
// indicator used to ride the same channel; cut from scope, see git history.)
// Access (open and post vs. the locked view) reads
// MembershipContext's already-hardened `fullContentAccess` — settled state
// only, never a loading/refetching default (see PRs 106-109) — never just
// hidden in the UI; the same rule is enforced again, independently, by RLS
// in the database.
export function DocsGroupChatScreen({ visible, onClose }: Props) {
  const { fullContentAccess } = useMembership();
  const canModerate = useCanModerate();
  const myName = useDisplayName();
  const { photoUri } = useProfile();
  const chat = useGroupChat(visible && fullContentAccess);
  const isDesktop = useIsDesktop();

  const [editingPrompt, setEditingPrompt] = useState(false);
  const [pickerMessageId, setPickerMessageId] = useState<string | null>(null);
  const [viewerMedia, setViewerMedia] = useState<ViewableMedia | null>(null);
  // TUNE UP 12, item 3 -- the message currently being re-typed, if any.
  // Composer (below) reads this to prefill its own text and show the
  // "Editing message" banner; its own send button routes to
  // chat.editMessage instead of the normal send flow while this is set.
  const [editingMessage, setEditingMessage] = useState<GroupChatMessage | null>(null);

  const listRef = useRef<FlatList<ListItem>>(null);
  const insets = useSafeAreaInsets();
  const keyboardVisible = useKeyboardVisible();

  // PERFORMANCE ROUND, requirement 2 — rendered as a bottom-anchored
  // (inverted) list: FlatList's own `inverted` prop draws index 0 at the
  // visual bottom and walks UP the screen with increasing index, so the
  // newest message needs zero scrolling to reach. buildListItems itself
  // is completely unchanged (still builds oldest-first, with each day's
  // divider placed right before that day's own first message) —
  // reversing its own output is the entire adaptation: for messages
  // [Mon: m1, m2; Tue: m3, m4, m5], buildListItems gives
  // [DayMon, m1, m2, DayTue, m3, m4, m5]; reversed, that's
  // [m5, m4, m3, DayTue, m2, m1, DayMon] — index 0 (m5, the newest) at the
  // bottom, climbing to DayMon at the top, exactly reproducing the
  // original top-to-bottom order a non-inverted list would show.
  //
  // This is also what makes "load older messages without the view
  // jumping" (requirement 3) hold with no special scroll-position
  // mechanism at all: loadOlder (useGroupChat.ts) APPENDS older messages
  // to the END of this same newest-first array — far from wherever the
  // member is currently scrolled, which never moves anything already
  // rendered. react-native-web's own VirtualizedList doesn't implement
  // maintainVisibleContentPosition at all (confirmed directly against its
  // source before relying on anything), so a design that structurally
  // never needs it — rather than one that silently depends on an
  // unimplemented prop — is the only one that actually works here.
  const items = useMemo(() => [...buildListItems(chat.messages)].reverse(), [chat.messages]);

  // Requirement 7 — "near the bottom" is tracked in a plain ref, updated
  // on scroll (handleScroll below), never causing its own re-render on
  // every tick. In an inverted list, `contentOffset.y` near 0 IS "looking
  // at the newest message" (see NEAR_BOTTOM_THRESHOLD's own comment
  // above) — a live message prepended to index 0 while already there
  // simply appears, with no scroll call of any kind; this effect's own
  // job is only to flag the OTHER case, where the member has scrolled away
  // to read history and a new message shouldn't silently vanish off
  // their screen or yank them back down to it.
  const isNearBottomRef = useRef(true);
  const [showNewMessagesPill, setShowNewMessagesPill] = useState(false);
  const lastNewestIdRef = useRef<string | null>(null);
  useEffect(() => {
    const newest = chat.messages[chat.messages.length - 1];
    if (!newest) return;
    const previousId = lastNewestIdRef.current;
    lastNewestIdRef.current = newest.id;
    // Either the very first population of this chat (nothing to compare
    // against) or no real change (a reaction/edit touching an existing
    // message re-renders `messages` without a new newest id) — neither is
    // "a new message arrived."
    if (previousId === null || previousId === newest.id) return;
    // My own send: the composer already keeps the member at the bottom
    // regardless (sending has nothing to do with being scrolled up), so
    // this never needs the pill.
    if (newest.senderName === myName) return;
    if (!isNearBottomRef.current) setShowNewMessagesPill(true);
  }, [chat.messages, myName]);

  const handleScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const nowNearBottom = e.nativeEvent.contentOffset.y < NEAR_BOTTOM_THRESHOLD;
    isNearBottomRef.current = nowNearBottom;
    if (nowNearBottom && showNewMessagesPill) setShowNewMessagesPill(false);
  };

  // Requirement 3's own pagination trigger — FlatList's idiomatic signal
  // for "the member is nearing the far end of the data," which for this
  // newest-first array IS the oldest end, exactly where more history
  // needs to come from. loadOlder (useGroupChat.ts) already guards
  // against a duplicate/overlapping call on its own (`loadingOlder`),
  // and VirtualizedList's own onEndReached only fires once per content
  // length regardless (confirmed directly in its source).
  const handleEndReached = () => {
    if (chat.hasMoreOlder && !chat.loadingOlder) chat.loadOlder();
  };

  // The ONE deliberate, member-requested scroll in this whole screen — a
  // tap on the NEW MESSAGES pill below, or sending a message of your own. Never fired automatically by
  // anything arriving on its own; see requirement 2's own "no
  // scrollToEnd, no jump, ever" and the pill's own comment further down
  // for why this is the one exception that was always meant to exist.
  const jumpToNewest = () => {
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
    isNearBottomRef.current = true;
    setShowNewMessagesPill(false);
  };

  if (!visible) return null;
  if (!fullContentAccess) return <LockedView onClose={onClose} />;
  // STABILITY ROUND, item 1, test-only hook: this sandbox has no way to
  // genuinely reproduce a real-device WebKit memory-pressure crash (that's
  // a process-level kill, not a JS exception — see ScreenErrorBoundary's
  // own comment on this). This forces a real, ordinary render-phase throw
  // instead, so a check can prove App.tsx's wrapping ScreenErrorBoundary
  // (and its own BACK button, added this round) genuinely catches
  // whatever DOES throw here, without taking down the rest of the app --
  // the exact same "force what the real mechanism would produce"
  // convention StoryViewer.tsx's own __storyMediaTestForceCrash already
  // established. Real app code never reads or writes this global.
  if (typeof window !== 'undefined' && (window as unknown as { __groupChatTestForceCrash?: boolean }).__groupChatTestForceCrash) {
    throw new Error('forced test crash (window.__groupChatTestForceCrash)');
  }

  const renderItem = ({ item }: { item: ListItem }) =>
    item.kind === 'divider' ? (
      <DateDivider label={item.label} />
    ) : (
      <MessageRow
        message={item.message}
        canModerate={canModerate}
        myName={myName}
        pickerOpen={pickerMessageId === item.message.id}
        onDelete={chat.deleteMessage}
        onStartEdit={setEditingMessage}
        onTogglePicker={(id) => setPickerMessageId((prev) => (prev === id ? null : id))}
        onReact={(message, emoji) => {
          chat.toggleReaction(message, emoji);
          setPickerMessageId(null);
        }}
        onOpenViewer={(message) => {
          if (!message.mediaUrl) return;
          // A GIF has no poster frame (and isn't a MediaAttachment at all
          // — see media.ts) -- branched separately so each object literal
          // matches its own member of the ViewableMedia union exactly.
          if (message.mediaType === 'gif') {
            setViewerMedia({ uri: message.mediaUrl, type: 'gif' });
          } else {
            setViewerMedia({
              uri: message.mediaUrl,
              type: message.mediaType ?? 'image',
              posterUri: message.thumbnailUrl ?? undefined,
            });
          }
        }}
      />
    );

  const openAdminMenu = () => {
    const buttons = chat.pinnedPrompt
      ? [
          { text: 'Edit Prompt', onPress: () => setEditingPrompt(true) },
          {
            text: 'Clear Prompt',
            style: 'destructive' as const,
            onPress: () =>
              showAlert('Clear the pinned prompt?', undefined, [
                { text: 'Cancel', style: 'cancel' as const },
                { text: 'Clear', style: 'destructive' as const, onPress: () => chat.setPinnedPrompt(null) },
              ]),
          },
          { text: 'Cancel', style: 'cancel' as const },
        ]
      : [
          { text: 'Set Prompt', onPress: () => setEditingPrompt(true) },
          { text: 'Cancel', style: 'cancel' as const },
        ];
    showAlert('Pinned Prompt', undefined, buttons);
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, { paddingTop: insets.top + HEADER_TOP_BREATHING_ROOM }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ModalHeader
        title="DOC'S GROUP CHAT"
        onBack={onClose}
        backTestID="close-group-chat"
        subtitle={chat.presenceCount >= 2 ? `${chat.presenceCount} IN THE CHAT` : undefined}
        rightElement={
          canModerate ? (
            <AppPressable onPress={openAdminMenu} hitSlop={8} testID="group-chat-admin-menu">
              <Ionicons name="ellipsis-horizontal" size={20} color={colors.text} />
            </AppPressable>
          ) : undefined
        }
      />

      <View style={[styles.contentColumn, isDesktop && styles.contentColumnDesktop]}>
        {editingPrompt && (
          <PinnedPromptEditor
            initialValue={chat.pinnedPrompt ?? ''}
            onCancel={() => setEditingPrompt(false)}
            onSave={async (text) => {
              await chat.setPinnedPrompt(text.length > 0 ? text : null);
              setEditingPrompt(false);
            }}
          />
        )}
        {!editingPrompt && !!chat.pinnedPrompt && <PinnedPromptCard prompt={chat.pinnedPrompt} />}

        {chat.error ? (
          <BackendErrorNotice message={chat.error} />
        ) : (
          <View style={styles.listWrap}>
            <FlatList
              ref={listRef}
              testID="group-chat-list"
              data={items}
              renderItem={renderItem}
              keyExtractor={(item) => item.key}
              // PERFORMANCE ROUND, requirement 2 — bottom-anchored by
              // construction: `inverted` draws item 0 (the newest, since
              // `items` is now built newest-first above) at the visual
              // bottom with zero scrolling, on react-native-web exactly as
              // on native (it's a faithful vendored port of RN's own
              // VirtualizedList, confirmed directly against its source,
              // not assumed from the prop merely being accepted) and the
              // same on iPhone Safari standalone, since nothing about it
              // depends on any native bridge. No opacity/pointerEvents
              // gating of any kind — there is no wrong position to hide
              // this time, so nothing needs hiding while it resolves.
              inverted
              style={styles.list}
              // CHECKPOINT 8 TUNE UP 4, item 2 -- the empty state used to
              // land near the bottom of the screen, since a single flex
              // child with no flexGrow simply sizes to its own content at
              // the start of the (inverted, so visually bottom-anchored)
              // flex column. listContentEmpty centers it in the whole
              // available area instead, scoped to exactly the one real
              // case (items.length === 0) that can ever render WelcomeCard
              // at all -- a populated chat's own ordinary layout is never
              // touched.
              contentContainerStyle={items.length === 0 ? [styles.listContent, styles.listContentEmpty, alwaysScrolls] : [styles.listContent, alwaysScrolls]}
              alwaysBounceVertical
              onScroll={handleScroll}
              scrollEventThrottle={32}
              // Requirement 3's pagination trigger — see handleEndReached's
              // own comment above for why appending at this end never
              // needs any scroll-position correction.
              onEndReached={handleEndReached}
              onEndReachedThreshold={2}
              // In inverted mode, a ListFooterComponent renders AFTER the
              // last data item — which, with a newest-first array, is the
              // OLDEST end, visually the TOP of the screen: exactly where
              // "loading earlier messages" belongs, right above whatever
              // history is about to grow in underneath it.
              ListFooterComponent={chat.loadingOlder ? <Text style={styles.loadingOlderText}>Loading earlier messages…</Text> : null}
              // FIX 4: the welcome card only ever shows up in the one gap a
              // pinned prompt doesn't already fill — empty thread, nothing
              // pinned. A pinned prompt set (chat.pinnedPrompt, rendered
              // above the list regardless of message count) always takes
              // precedence and this renders nothing extra underneath it.
              ListEmptyComponent={!chat.loading ? (chat.pinnedPrompt ? null : <WelcomeCard />) : null}
            />
            {/* Requirement 1 — the Round 79 settle loop is gone outright,
                not just hidden: this is the plain, honest loading state
                that already existed before that round, shown ONLY while
                chat.loading is genuinely true (a first-ever open with
                nothing cached at all yet). A cached reopen never sees
                this at all — chat.loading starts false, and the inverted
                list is already correctly positioned the instant it has
                any data, by construction, with no settling step of any
                kind needed. */}
            {chat.loading && (
              <View style={styles.listLoadingOverlay} pointerEvents="none" testID="group-chat-initial-loading">
                <ActivityIndicator color={colors.green} />
              </View>
            )}
            {/* Requirement 7 — the one tappable escape hatch for "a live
                message arrived while scrolled up." Never shown for the
                member's own send (see the effect above), and the ONLY
                scroll call anywhere in this screen is the one it triggers
                on tap (jumpToNewest) -- a deliberate response to a real
                tap, not an automatic jump. */}
            {showNewMessagesPill && (
              <AppPressable style={styles.newMessagesPill} onPress={jumpToNewest} testID="group-chat-new-messages-pill">
                <Ionicons name="arrow-down" size={14} color={colors.white} />
                <Text style={styles.newMessagesPillText}>New messages</Text>
              </AppPressable>
            )}
          </View>
        )}

        {/* The keyboard already occupies the safe-area inset while it's up —
            adding insets.bottom on top of it left a gap at the very bottom
            of the composer where the screen's own background (not actually
            "Community" — there's nothing behind this full-bleed overlay —
            but still an odd bare strip) showed through. Same fix DocThreadView
            already uses for the MESSAGE DOC DIRECTLY composer. */}
        <View nativeID="group-chat-composer-keyboard-rise" style={{ paddingBottom: keyboardVisible ? 0 : insets.bottom }}>
          <Composer
            muted={chat.muted}
            sendError={chat.sendError}
            isDesktop={isDesktop}
            onSend={(...args) => {
              jumpToNewest();
              return chat.sendMessage(...args);
            }}
            onDismissSendError={chat.clearSendError}
            editingMessage={editingMessage}
            onCancelEdit={() => setEditingMessage(null)}
            onEditSave={chat.editMessage}
          />
          {/* insets.bottom above is always 0 on web (react-native-web has no
              OS bridge feeding it) -- this covers the real home-indicator
              gap in an installed, standalone iPhone PWA via a CSS
              env(safe-area-inset-bottom) rule, same fix as the tab bar and
              DocThreadView's composer. Skipped while the keyboard is up,
              same as insets.bottom itself: the keyboard already occupies
              that space. */}
          {!keyboardVisible && (
            <SafeAreaBottomFill nativeID="group-chat-composer-safe-area-fill" backgroundColor={colors.background} />
          )}
        </View>
      </View>

      <MediaViewer media={viewerMedia} onClose={() => setViewerMedia(null)} filenameHint="docs-fitness-group-chat" />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  // No paddingTop here — DOC'S GROUP CHAT is the one screen that's always a
  // true full-bleed takeover (see its own comment above), so unlike every
  // other modal screen's flat `paddingTop: 60` (tuned for a screen that
  // still has a hidden tab bar's worth of chrome to account for), this one
  // instead uses the device's REAL safe-area top inset plus
  // HEADER_TOP_BREATHING_ROOM — applied inline below, wherever this style
  // is used — so it uses its full height without either eating a flat
  // screen's worth of unneeded top space OR sitting flush against the
  // very top edge with nothing at all.
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  contentColumn: {
    flex: 1,
  },
  // FIX 5: on a wide desktop viewport, the chat's own full-bleed overlay
  // would otherwise stretch edge to edge — a comfortably capped, centered
  // column (wider than the phone layout's ~375px, not the whole browser
  // window) reads much closer to a real desktop messaging app.
  contentColumnDesktop: {
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  lockedBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  lockedText: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 26,
    letterSpacing: 0.5,
    marginTop: 20,
    marginBottom: 24,
  },
  lockedButton: {
    backgroundColor: colors.green,
    paddingHorizontal: 32,
    paddingVertical: 14,
    borderRadius: 10,
  },
  lockedButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 14,
    letterSpacing: 1.2,
  },
  // Wraps the FlatList so the initial-loading overlay can sit on top of
  // it (absolutely positioned, see listLoadingOverlay) while the list
  // itself stays mounted and laying out underneath, invisible.
  listWrap: {
    flex: 1,
  },
  list: {
    flex: 1,
    paddingHorizontal: 16,
  },
  listLoadingOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  // PERFORMANCE ROUND, requirement 7 — floats just above the composer,
  // centered, over the bottom edge of the list (listWrap is the
  // positioning parent for this absolute pill, same as listLoadingOverlay
  // above it).
  newMessagesPill: {
    position: 'absolute',
    bottom: 14,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.greenDeep,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 8,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  newMessagesPillText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.4,
  },
  listContent: {
    // PERFORMANCE ROUND: `inverted` applies a scaleY(-1) flip to this
    // whole content container (confirmed directly in VirtualizedList's
    // own source, not assumed) — a plain paddingBottom here would now
    // land at the VISUAL top instead. paddingTop is what actually reaches
    // the real bottom edge after the flip, reproducing the exact same
    // "clean separation between the last message and the composer"
    // breathing room (the iMessage reference) this always had.
    paddingTop: 20,
  },
  // CHECKPOINT 8 TUNE UP 4, item 2 -- applied ONLY when the list is
  // genuinely empty (data.length === 0), never merged onto listContent
  // for an ordinary, populated chat: flexGrow fills the whole available
  // height (listWrap is flex:1) and justifyContent:'center' then centers
  // the single ListEmptyComponent cell inside it. A real message list's
  // own normal "bottom anchored, oldest-first scroll-up" layout is
  // completely untouched, since this style is never merged in once
  // itemCount > 0.
  listContentEmpty: {
    flexGrow: 1,
    justifyContent: 'center',
    // listContent's own paddingTop: 20 (the real, visual bottom-edge gap
    // after the scaleY(-1) flip, see that style's own comment) is real
    // but asymmetric -- merged underneath justifyContent:'center' it
    // would still shift the centered card by half that padding (10px,
    // confirmed directly by measuring: cardMidY sat 10px off the real
    // list box's own midpoint before this line existed). paddingTop: 0
    // here overrides it for exactly the empty case, so the empty area is
    // genuinely symmetric and the card centers with zero offset.
    paddingTop: 0,
  },
  loadingOlderText: {
    color: colors.textMuted,
    fontFamily: fonts.label,
    fontSize: 12,
    textAlign: 'center',
    marginBottom: 10,
  },
  welcomeCard: {
    // CHECKPOINT 8 TUNE UP 4, item 2 -- no marginTop here on purpose: the
    // vertical position is handled entirely by listContentEmpty's own
    // flexGrow+justifyContent:'center' below, so an asymmetric margin
    // here would just push the card off true center (and, after the
    // whole container's own scaleY(-1) flip, in the opposite direction
    // from whatever it looks like in source).
    marginHorizontal: 24,
    alignItems: 'center',
    // CHECKPOINT 8 TUNE UP 4, item 2 -- the inverted FlatList's own
    // VirtualizedList machinery compensates an inverted empty state by
    // cloning ListEmptyComponent with an extra scaleY(-1) merged onto its
    // own style prop, which then cancels the whole list's own scaleY(-1)
    // for that one element's rendered content -- but WelcomeCard is a
    // plain, no-props function component (`function WelcomeCard() {...}`),
    // so React silently discards that injected style along with every
    // other prop, and the compensating flip never reaches this View at
    // all. The real symptom was exactly this: the outer list's own flip
    // applies with nothing left to cancel it, so the welcome text renders
    // upside down and mirrored. A second, explicit scaleY(-1) declared
    // directly here (this View is always rendered inside this one
    // specific inverted list, never anywhere else) is the fix -- it
    // supplies the missing cancelling flip directly, with no dependence
    // on VirtualizedList's own injection mechanism at all.
    transform: [{ scaleY: -1 }],
  },
  welcomeText: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  dateDivider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginVertical: 14,
  },
  dateDividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: colors.hairline,
  },
  dateDividerText: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    letterSpacing: 1,
  },
  messageRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  // FIX 2: a sent-but-not-yet-confirmed message is visibly lighter —
  // enough to read as "still going," not so faint it looks broken.
  messageRowPending: {
    opacity: 0.55,
  },
  messageBody: {
    flex: 1,
  },
  messageHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
  },
  senderName: {
    color: colors.text,
    fontFamily: fonts.bodyBold,
    fontSize: 13,
  },
  timeText: {
    marginLeft: 'auto',
    color: colors.textMuted,
    fontFamily: fonts.label,
    fontSize: 11,
  },
  messageText: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 20,
  },
  // TUNE UP 12, item 3 -- shown only once this message's own edited_at is
  // set (group_chat_messages_edit_rules trigger, migration_061, stamps it
  // the moment a real edit lands). No "mine"/"theirs" variant is needed
  // here, unlike DocThreadView.tsx's own editedTag/editedTagMe pair --
  // this screen has no left/right bubble distinction at all, every
  // message sits in the same plain, avatar-on-the-left row.
  editedTag: {
    color: colors.textMuted,
    fontFamily: fonts.label,
    fontSize: 11,
    marginTop: 2,
  },
  // Wraps the photo so the pending-upload overlay (a sibling, not nested
  // inside the Image) has a positioned, correctly-rounded box to anchor
  // and clip against — the video bubble already gets this for free from
  // its own overflow:hidden container below.
  // PERFORMANCE ROUND: width/height are no longer fixed here at all --
  // mediaBoxDims (computed per message by mediaBoxSize, see above) is
  // merged on top of this base style, reserving the real aspect ratio (or
  // the original flat 180x180 square when none is known) before anything
  // loads.
  messagePhotoWrap: {
    borderRadius: 10,
    marginTop: 6,
    overflow: 'hidden',
    backgroundColor: colors.card,
  },
  messagePhoto: {
    width: '100%',
    height: '100%',
  },
  // FIX ROUND: a photo whose URL fails to actually load (dead/blob: data
  // from before this app's own real-upload mechanism existed, or any
  // other dead link) now shows this instead of the same box's flat
  // background with nothing on top of it.
  messagePhotoFailed: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  messagePhotoFailedText: {
    color: colors.textMuted,
    fontFamily: fonts.bodyMedium,
    fontSize: 12,
  },
  // PERFORMANCE ROUND: see messagePhotoWrap's own comment above -- the
  // real box size is merged in per-message via mediaBoxDims.
  messageVideo: {
    borderRadius: 10,
    marginTop: 6,
    backgroundColor: colors.greenDeep,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  messageVideoThumb: {
    ...StyleSheet.absoluteFill,
  },
  messageVideoPlayIcon: {
    // Sits on top of the thumbnail image (or the plain green placeholder,
    // if there isn't one) — same position either way.
  },
  reactionRow: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 6,
  },
  reactionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 3,
    gap: 4,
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
  promptCard: {
    marginHorizontal: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.gold,
    borderRadius: 10,
    backgroundColor: colors.card,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  promptEyebrow: {
    color: colors.gold,
    fontFamily: fonts.labelBold,
    fontSize: 10,
    letterSpacing: 1.2,
    marginBottom: 4,
  },
  promptText: {
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 14,
    lineHeight: 19,
  },
  promptEditor: {
    marginHorizontal: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.gold,
    borderRadius: 10,
    backgroundColor: colors.card,
    padding: 14,
  },
  promptInput: {
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    // 16px -- iOS Safari auto-zooms the page on focusing any input under
    // 16px. See AGENTS.md's "iOS input zoom" writeup.
    fontSize: 16,
    lineHeight: 21,
    marginTop: 8,
    minHeight: 40,
  },
  promptEditorRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 10,
  },
  promptEditorCancel: {
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  promptEditorCancelText: {
    color: colors.textMuted,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.8,
  },
  promptEditorSave: {
    backgroundColor: colors.gold,
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  promptEditorSaveText: {
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.8,
  },
  mutedComposer: {
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
  },
  mutedText: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
    textAlign: 'center',
  },
  // The iMessage reference: a clearly separate, roomier band under the
  // conversation, not a composer bunched up against the keyboard/AutoFill
  // bar — paddingTop/paddingVertical bumped up from the original 10/9.
  composerWrap: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 4,
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
  },
  composerWrapDesktop: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 8,
  },
  sendErrorText: {
    color: colors.scoreboardRed,
    fontFamily: fonts.body,
    fontSize: 12,
    marginBottom: 8,
  },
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
  composerMediaPreview: {
    position: 'relative',
    alignSelf: 'flex-start',
    marginBottom: 10,
  },
  composerMediaImage: {
    width: 56,
    height: 56,
    borderRadius: 8,
    backgroundColor: colors.card,
  },
  composerMediaVideo: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.greenDeep,
  },
  composerMediaRemove: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: 'rgba(18,33,28,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
    paddingBottom: 14,
  },
  composerAttach: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // No Ionicon reads unambiguously as "GIF" at this size — the app's own
  // condensed caps label instead, same treatment/weight as the camera
  // icon it sits beside (same green, same 36x36 tap target).
  gifButtonText: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 0.4,
  },
  gifSelectedPanel: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    backgroundColor: colors.card,
    marginBottom: 10,
    padding: 10,
    alignItems: 'center',
  },
  gifBackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 2,
    marginBottom: 8,
  },
  gifBackText: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 0.5,
  },
  gifSelectedImage: {
    width: '100%',
    height: 220,
    borderRadius: 10,
    backgroundColor: colors.background,
  },
  gifSelectedSend: {
    marginTop: 10,
    alignSelf: 'stretch',
    backgroundColor: colors.gold,
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
  },
  gifSelectedSendText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 14,
    letterSpacing: 0.5,
  },
  // One rounded container only — no nested visible box inside it. The
  // TextInput's own height is computed exactly from its content (see the
  // Composer function), so this pill always wraps tightly around it via
  // its own padding instead of carrying a separate maxHeight that could
  // clip a grown TextInput.
  composerInputPill: {
    flex: 1,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  // FIX 5: a noticeably larger, roomier composer on desktop — more
  // vertical room to actually use the multi-line input comfortably with a
  // mouse/keyboard, not just the phone-sized pill stretched wide.
  composerInputPillDesktop: {
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  composerInput: {
    color: colors.text,
    fontFamily: fonts.body,
    // 16px, not 15 -- iOS Safari auto-zooms the page on focusing any
    // input under 16px. lineHeight stays in lockstep with
    // MIN_INPUT_HEIGHT/MAX_INPUT_HEIGHT above, which derive the
    // composer's one-line/five-line sizing straight from this number.
    // See AGENTS.md's "iOS input zoom" writeup.
    fontSize: 16,
    lineHeight: 21,
  },
  composerInputDesktop: {
    fontSize: 17,
    lineHeight: 23,
  },
  sendButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButtonPressed: {
    backgroundColor: colors.goldDeep,
  },
  sendButtonDisabled: {
    opacity: 0.4,
  },
});

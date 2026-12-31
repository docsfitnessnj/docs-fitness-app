import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { MentionPicker } from './MentionPicker';
import { useMentionPicker } from '../lib/useMentionPicker';
import { AddLinkSheet } from './AddLinkSheet';
import { MyDraftsSheet } from './MyDraftsSheet';
import { AppPressable } from './AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { BackButton } from './BackButton';
import { AppModal } from './AppModal';
import { Avatar } from './Avatar';
import { MediaAttachmentPicker } from './MediaAttachmentPicker';
import { Post, useCommunity } from '../context/CommunityContext';
import { useDisplayName, useProfile } from '../context/ProfileContext';
import { ViewableMedia } from '../lib/media';
import { showAlert } from '../lib/alert';
import { closeKeyboard } from '../lib/closeKeyboard';
import { deletePostDraft, PostDraft, savePostDraft } from '../lib/postDrafts';
import { newAttemptId } from '../lib/useAttempts';
import { preventBlurOnPress } from '../lib/preventBlurOnPress';
import { useActionCompletion } from '../lib/useActionCompletion';
import { colors, fonts } from '../theme';

// ~4 lines at the body input's 22px line height — a modest starting box,
// not a giant blank rectangle, that then grows with what's typed.
const MIN_BODY_HEIGHT = 88;

// react-native-web supports the CSS `outline` properties on TextInput to
// kill the browser's default blue focus ring, but RN's own TextStyle type
// doesn't declare them — cast once here rather than fight the excess-
// property check on every StyleSheet.create object that needs it.
const NO_OUTLINE = { outlineStyle: 'none' } as object;
// Same cast trick for the text cursor — react-native-web passes CSS
// `caretColor` straight through, but it isn't part of RN's TextStyle type.
// Without this the cursor renders in the browser's default system blue,
// clashing with the green focus treatment used everywhere else.
const CURSOR_GREEN = { caretColor: colors.green } as object;

type Props = {
  visible: boolean;
  onClose: () => void;
  editingPost: Post | null;
};

// Shared "new post" / "edit post" composer for the Community tab's
// LOG IT. POST IT. bar — a title + body box that writes through to the
// community_posts table via addTextPost/updateTextPost. Laid out to match
// the Skool posting experience (X close, filled POST pill, quiet identity
// line, thin toolbar) since that's where most of the app's most engaged
// members are coming from. Title/body are each their own bounded card
// (same treatment as Log Results' fields) rather than borderless text --
// see composeTitleInput/composeBodyInput below.
//
// EDIT EVERYTHING ROUND, item 3 -- this modal is now kind-aware. A brand
// new post, and editing an existing 'text' post, both work exactly as
// before (body seeded from editingPost.text, written through
// updateTextPost). Editing an existing 'wod' post (a logged-workout-result
// post -- its own `text` column is always empty, see addWodResultPost)
// instead seeds the body from the post's own `meta.notes`, writes through
// the new updateWodPostNotes, and never requires body text at all --
// notes were always optional at POST TO COMMUNITY time, so an edit can't
// suddenly require one. The structured resultsLine itself (rounds/time,
// a snapshot of the real completion row) is never retyped here.
export function CreatePostModal({ visible, onClose, editingPost }: Props) {
  const { addTextPost, updateTextPost, updateWodPostNotes } = useCommunity();
  const displayName = useDisplayName();
  const { photoUri, isAdmin } = useProfile();
  const isWodEdit = editingPost?.kind === 'wod';
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [media, setMedia] = useState<ViewableMedia | null>(null);
  const [bodyHeight, setBodyHeight] = useState(MIN_BODY_HEIGHT);
  const mentions = useMentionPicker('compose-post-body-input', body, setBody);
  // ADD LINK is Doc's alone, and only where the link would work: never on a
  // member's post he is editing.
  const canAddLink = isAdmin && (!editingPost || editingPost.authorIsAdmin);
  // Drafts are Doc's alone, and only for a new post.
  const canDraft = isAdmin && !editingPost;
  const [draftsOpen, setDraftsOpen] = useState(false);
  // The saved draft in the composer, as it was saved. Null for a fresh post.
  const [draft, setDraft] = useState<Pick<PostDraft, 'id' | 'title' | 'body' | 'category'> | null>(null);
  // One id per composing, so trying a failed save again can't make a second draft.
  const newDraftId = React.useRef('');
  // Where the link will go. Null while the sheet is closed.
  const [linkAt, setLinkAt] = useState<number | null>(null);
  const bodyTouched = React.useRef(false);
  const bodyField = () =>
    typeof document === 'undefined' ? null : (document.getElementById('compose-post-body-input') as HTMLTextAreaElement | null);
  const addLink = (markup: string) => {
    const at = linkAt ?? body.length;
    const el = bodyField();
    if (el?.setRangeText) {
      // Written during the tap, as mentions are, so the caret is right after it.
      el.focus();
      el.setRangeText(markup, at, at, 'end');
      el.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      setBody(body.slice(0, at) + markup + body.slice(at));
    }
    setLinkAt(null);
  };

  React.useEffect(() => {
    if (visible) {
      setTitle(editingPost?.title ?? '');
      setBody(editingPost?.kind === 'wod' ? editingPost.meta?.notes ?? '' : editingPost?.text ?? '');
      setMedia(editingPost?.media ?? null);
      setBodyHeight(MIN_BODY_HEIGHT);
      setLinkAt(null);
      setDraftsOpen(false);
      setDraft(null);
      newDraftId.current = newAttemptId();
      bodyTouched.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, editingPost]);

  const reset = () => {
    mentions.reset();
    setTitle('');
    setBody('');
    setMedia(null);
    setBodyHeight(MIN_BODY_HEIGHT);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const canSubmit = title.trim().length > 0 && (isWodEdit || body.trim().length > 0);
  const { status: submitStatus, run: runSubmit } = useActionCompletion();
  const { status: draftStatus, run: runDraft } = useActionCompletion();
  const canSaveDraft = (!!title.trim() || !!body.trim()) && submitStatus === 'idle';

  const handleSaveDraft = () => {
    if (!canSaveDraft || draftStatus !== 'idle') return;
    closeKeyboard();
    runDraft(async () => {
      try {
        await savePostDraft({
          id: draft?.id ?? newDraftId.current,
          title,
          body,
          category: draft?.category ?? 'General',
          mentions: mentions.picks(body),
        });
      } catch (e) {
        showAlert("Couldn't Save Draft", 'Your post is still here. Check your connection and try again.');
        throw e;
      }
    }, handleClose);
  };

  const openDraft = (picked: PostDraft) => {
    const fill = () => {
      mentions.reset(picked.mentions);
      setTitle(picked.title);
      setBody(picked.body);
      setDraft(picked);
      bodyTouched.current = false;
      setDraftsOpen(false);
    };
    const unsaved = draft ? title !== draft.title || body !== draft.body : !!title.trim() || !!body.trim();
    if (!unsaved) return fill();
    showAlert('Open This Draft?', 'It will replace what you have written here.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Open Draft', onPress: fill },
    ]);
  };

  // A draft goes away only once its post is really up.
  const postDraft = async (from: { id: string; category: string }) => {
    const posted = await addTextPost(displayName, title, body.trim(), from.category, media, mentions.mentionedIds(body));
    if (!posted) {
      showAlert("Couldn't Post", 'Your draft is still saved. Check your connection and try again.');
      return false;
    }
    await deletePostDraft(from.id).catch(() =>
      showAlert('Posted', 'The draft is still in MY DRAFTS. You can delete it there.')
    );
  };

  const handleSubmit = () => {
    if (!canSubmit || draftStatus !== 'idle') return;
    runSubmit(() => {
      // Awaited by useActionCompletion's own run() -- the POSTED/SAVED
      // acknowledgment (and the modal closing behind it) now genuinely
      // waits for the real upload + database write to finish, not just
      // for this function to return.
      if (editingPost && isWodEdit) {
        return updateWodPostNotes(editingPost.id, title, body, media);
      }
      if (editingPost) {
        return updateTextPost(editingPost.id, title, body.trim(), media);
      }
      if (draft) return postDraft(draft);
      return addTextPost(displayName, title, body.trim(), undefined, media, mentions.mentionedIds(body)).then(() => {});
    }, () => {
      reset();
      onClose();
    });
  };

  return (
    <AppModal visible={visible} animationType="slide" onRequestClose={handleClose}>
      <View style={styles.composeContainer} nativeID="create-post-safe-top">
        <View style={styles.composeHeader}>
          <BackButton onPress={handleClose} testID="compose-close" style={styles.back} />
          {canDraft && (
            <AppPressable
              onPress={handleSaveDraft}
              disabled={!canSaveDraft}
              style={[styles.draftPill, canSaveDraft && styles.draftPillActive]}
              testID="compose-save-draft"
              {...preventBlurOnPress}
            >
              {draftStatus === 'completed' && <Ionicons name="checkmark" size={13} color={colors.green} />}
              <Text style={[styles.postPillText, canSaveDraft && styles.draftPillTextActive]}>
                {draftStatus === 'completed' ? 'SAVED AS DRAFT' : 'SAVE DRAFT'}
              </Text>
            </AppPressable>
          )}
          <AppPressable
            onPress={handleSubmit}
            disabled={!canSubmit}
            style={[styles.postPill, canSubmit && styles.postPillActive]}
            pressedStyle={canSubmit ? styles.postPillPressed : undefined}
            testID="compose-submit"
          >
            {submitStatus === 'completed' ? (
              <View style={styles.postPillCompletedRow}>
                <Ionicons name="checkmark" size={13} color={colors.white} />
                <Text style={[styles.postPillText, styles.postPillTextActive]}>
                  {editingPost ? 'SAVED' : 'POSTED'}
                </Text>
              </View>
            ) : (
              <Text style={[styles.postPillText, canSubmit && styles.postPillTextActive]}>
                {editingPost ? 'SAVE' : 'POST'}
              </Text>
            )}
          </AppPressable>
        </View>

        <ScrollView
          style={styles.composeScroll}
          contentContainerStyle={styles.composeScrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {/* Defensive keyboard-inset padding, not a fix for a confirmed
              bug -- see index.html's #create-post-scroll-content rule and
              AGENTS.md's "Keyboard regression" writeup. Title/body are
              plain in-flow content here, not a bottom-pinned bar, so the
              browser's own focus-scroll-into-view already keeps the
              focused one clear of the keyboard; this is just insurance for
              a very tall body entry leaving no scroll room left over. */}
          <View nativeID="create-post-scroll-content">
          <View style={styles.composeIdentityRow}>
            <Avatar name={displayName} uri={photoUri} size={26} />
            <Text style={styles.composeIdentityLine}>
              <Text style={styles.composeAuthorName}>{displayName}</Text>
              <Text style={styles.composeIdentityMuted}> posting in </Text>
              <Text style={styles.composeIdentityBrand}>Doc's Fitness</Text>
            </Text>
          </View>

          <TextInput
            style={[styles.composeTitleInput, NO_OUTLINE, CURSOR_GREEN]}
            value={title}
            onChangeText={setTitle}
            placeholder="Title"
            placeholderTextColor={colors.textMuted}
            autoFocus
            autoCapitalize="sentences"
            autoCorrect
            spellCheck
            autoComplete="off"
            textContentType="none"
            importantForAutofill="no"
            nativeID="compose-post-title-input"
            aria-label="Post title"
          />
          <TextInput
            style={[styles.composeBodyInput, { height: Math.max(MIN_BODY_HEIGHT, bodyHeight) }, NO_OUTLINE, CURSOR_GREEN]}
            value={body}
            onChangeText={(v) => {
              setBody(v);
              mentions.track(v);
            }}
            onFocus={() => {
              bodyTouched.current = true;
            }}
            onBlur={mentions.close}
            placeholder={isWodEdit ? 'Notes' : 'Write something'}
            placeholderTextColor={colors.textMuted}
            multiline
            onContentSizeChange={(e) => setBodyHeight(e.nativeEvent.contentSize.height)}
            autoCapitalize="sentences"
            autoCorrect
            spellCheck
            autoComplete="off"
            textContentType="none"
            importantForAutofill="no"
            nativeID="compose-post-body-input"
            aria-label="Post body"
          />
          {canAddLink && (
            <View style={styles.adminRow}>
            <AppPressable
              onPress={() => setLinkAt((bodyTouched.current ? bodyField()?.selectionEnd : null) ?? body.length)}
              style={styles.addLink}
              testID="compose-add-link"
              {...preventBlurOnPress}
            >
              <Ionicons name="link" size={18} color={colors.green} />
              <Text style={styles.addLinkText}>ADD LINK</Text>
            </AppPressable>
            {canDraft && (
              <AppPressable
                onPress={() => {
                  closeKeyboard();
                  setDraftsOpen(true);
                }}
                style={styles.addLink}
                testID="compose-my-drafts"
                {...preventBlurOnPress}
              >
                <Ionicons name="document-text-outline" size={18} color={colors.green} />
                <Text style={styles.addLinkText}>MY DRAFTS</Text>
              </AppPressable>
            )}
            </View>
          )}

          <View style={styles.composeDivider} />

          <View style={styles.composeToolbar}>
            {/* POLISH ROUND, item 3 -- SUBMIT genuinely uploads a picked
                attachment (resolveMedia -> uploadCommunityMedia,
                CommunityContext.tsx) before the real database write;
                `uploading` shows the sending overlay over the still-
                visible local preview for exactly that window. */}
            <MediaAttachmentPicker
              media={media}
              onChange={setMedia}
              compact
              uploading={submitStatus === 'busy' && !!media}
            />
          </View>
          {canDraft && !!media && (
            <Text style={styles.draftNote}>A draft saves your words only. Add photos and videos when you post it.</Text>
          )}
          </View>
        </ScrollView>
        <MentionPicker matches={mentions.matches} onSelect={mentions.select} />
      </View>
      {linkAt !== null && <AddLinkSheet onAdd={addLink} onClose={() => setLinkAt(null)} />}
      {draftsOpen && (
        <MyDraftsSheet
          onPick={openDraft}
          onDeleted={(id) => {
            if (draft?.id === id) setDraft(null);
          }}
          onClose={() => setDraftsOpen(false)}
        />
      )}
    </AppModal>
  );
}

const styles = StyleSheet.create({
  // paddingTop here is the ordinary-browser-chrome value; index.html's
  // #create-post-safe-top rule adds the real env(safe-area-inset-top) on
  // top of it in standalone mode -- a single additive source. See
  // AGENTS.md's "Web safe-area insets always report zero" writeup.
  composeContainer: {
    flex: 1,
    backgroundColor: colors.background,
    paddingTop: 16,
  },
  back: {
    marginLeft: -8,
  },
  composeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    marginBottom: 10,
  },
  composeScroll: {
    flex: 1,
  },
  composeScrollContent: {
    paddingHorizontal: 20,
    paddingBottom: 40,
  },
  postPill: {
    backgroundColor: colors.hairline,
    borderRadius: 20,
    paddingHorizontal: 20,
    paddingVertical: 9,
  },
  postPillActive: {
    backgroundColor: colors.green,
  },
  draftPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginLeft: 'auto',
    marginRight: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.hairline,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  draftPillActive: {
    borderColor: colors.green,
  },
  draftPillTextActive: {
    color: colors.green,
  },
  draftNote: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 20,
    marginTop: 8,
  },
  postPillPressed: {
    backgroundColor: colors.greenDeep,
  },
  postPillCompletedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  postPillText: {
    color: colors.textMuted,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 0.8,
  },
  postPillTextActive: {
    color: colors.white,
  },
  composeIdentityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  composeIdentityLine: {
    flexShrink: 1,
  },
  composeAuthorName: {
    color: colors.text,
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  composeIdentityMuted: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 15,
  },
  composeIdentityBrand: {
    color: colors.text,
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  // Bounded fields, same treatment as Log Results' own `input` style
  // (card background + hairline border) -- a real device report found the
  // borderless Skool-style title/body read as floating text on a blank
  // page, with no visible boundary telling a member they were typing into
  // a field at all.
  composeTitleInput: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: colors.text,
    fontFamily: fonts.bodyBold,
    fontSize: 20,
    marginBottom: 12,
  },
  composeBodyInput: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 16,
    lineHeight: 22,
    textAlignVertical: 'top',
    // Round 38: a plain HTML <textarea> is a scroll container by the
    // browser's own default stylesheet (overflow-y: auto) regardless of
    // whether its content actually overflows -- and this field's own
    // height is kept exactly equal to its content height by
    // onContentSizeChange above, so it NEVER has anything of its own to
    // scroll. That default still made Chromium treat the textarea as the
    // primary target for a touch drag, and the house's own universal
    // `* { overscroll-behavior-y: contain }` rule (index.html) then
    // stopped that gesture from ever chaining up to the real scrollable
    // ancestor (composeScroll's own ScrollView) once the textarea
    // immediately hit its own (nonexistent) scroll limit -- confirmed
    // directly via a real CDP touch-drag diagnostic: with this left at
    // the browser default, composeScroll's own scrollTop never moved
    // during a real drag over the post text, only the textarea's own
    // scrollTop nudged by a couple of noise pixels (the visible "rubber
    // band" bounce). `overflow: 'hidden'` removes the textarea from
    // being a scroll-chaining candidate at all, so the same real drag
    // reaches composeScroll immediately, confirmed by the same
    // diagnostic. See AGENTS.md's Round 38 writeup.
    overflow: 'hidden',
  },
  adminRow: {
    flexDirection: 'row',
    gap: 10,
  },
  addLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    marginTop: 10,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.green,
  },
  addLinkText: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 0.8,
  },
  composeDivider: {
    height: 1,
    backgroundColor: colors.hairline,
    marginTop: 16,
    marginBottom: 4,
  },
  composeToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});

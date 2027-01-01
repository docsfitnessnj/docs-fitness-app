import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { AppPressable } from './AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { AppModal } from './AppModal';
import { Avatar } from './Avatar';
import { FeedMediaThumbnail, feedCardWidth } from './FeedMediaThumbnail';
import { GifPicker } from './GifPicker';
import { LoadingImage } from './LoadingImage';
import { MediaViewer } from './MediaViewer';
import { ModalHeader } from './ModalHeader';
import { SafeAreaBottomFill } from './SafeAreaBottomFill';
import { PostAuthorBadges } from './PostAuthorBadges';
import { ReactedLine } from './ReactedLine';
import { renderWeeklyReleaseBody } from './WeeklyReleasePostBody';
import { Comment, Post, REACTION_EMOJIS, useCommunity } from '../context/CommunityContext';
import { useAuth } from '../context/AuthContext';
import { useCanModerate, useDisplayName, useProfile } from '../context/ProfileContext';
import { splitResultsLine } from '../context/WorkoutLogContext';
import { showAlert } from '../lib/alert';
import { openCompletionShareCard } from '../lib/completionShareCard';
import { openReactions } from '../lib/reactionsSheet';
import { MentionPicker } from './MentionPicker';
import { MentionText } from './MentionText';
import { TrophyRecapBody } from './TrophyRecapBody';
import { openMemberProfile } from '../lib/memberProfileModal';
import { openPostDetail } from '../lib/postDetailModal';
import { parseRecap } from '../lib/trophyRecap';
import { useMentionPicker } from '../lib/useMentionPicker';
import { syncAutoGrowHeight } from '../lib/autoGrowTextInput';
import { closeKeyboard } from '../lib/closeKeyboard';
import { preventBlurOnPress } from '../lib/preventBlurOnPress';
import { useRowsToDraw, useStable } from '../lib/afterPaint';
import { useFocusRing } from '../lib/useFocusRing';
import { useKeyboardVisible } from '../lib/useKeyboardVisible';
import { colors, fonts } from '../theme';

type Props = {
  post: Post | null;
  onClose: () => void;
  canInteract: boolean;
  // CHECKPOINT 8 TUNE UP 8, item 8 -- set only when this post was opened
  // from a comment/reply/mention notification, so it opens with that
  // exact comment already scrolled into view, not just the post itself.
  scrollToCommentId?: string;
};

// One line at rest, grows with content up to ~5 lines then scrolls
// internally — same measured-content-box pattern as DocsGroupChatScreen's
// Composer and DocThreadView's MESSAGE DOC DIRECTLY composer.
// The padding is the text box's own, not the pill's around it: a tap on the
// pill's padding never reached the box, so half of what looks like the
// comment box did nothing.
const COMMENT_PADDING = 10;
const MIN_COMMENT_HEIGHT = 21 + COMMENT_PADDING * 2;
const MAX_COMMENT_HEIGHT = 21 * 5 + COMMENT_PADDING * 2;
// A scroll area losing more than this at once is the keyboard opening, not
// the comment box growing a line.
const KEYBOARD_RESIZE_THRESHOLD = 100;

function CategoryTag({ category }: { category: string }) {
  return (
    <View style={styles.categoryTag}>
      <Text style={styles.categoryTagText}>{category.toUpperCase()}</Text>
    </View>
  );
}

// One comment. SPEED ROUND: drawn again only when that comment changes, never
// because of typing or because something else in the app did.
const CommentRow = React.memo(function CommentRow({
  comment,
  isReply,
  canManage,
  onMenu,
  onReact,
  onReply,
}: {
  comment: Comment;
  isReply: boolean;
  canManage: boolean;
  onMenu: (comment: Comment) => void;
  onReact: (comment: Comment, emoji: (typeof REACTION_EMOJIS)[number]) => void;
  onReply: (comment: Comment) => void;
}) {
  return (
    <View
      style={[styles.commentRow, isReply && styles.replyRow]}
      nativeID={`post-detail-comment-${comment.id}`}
    >
      <Avatar name={comment.author} uri={comment.authorAvatarUrl ?? undefined} size={isReply ? 28 : undefined} />
      <View style={{ flex: 1 }}>
        <View style={styles.commentHeaderRow}>
          <View style={styles.commentAuthorRow}>
            <Text style={styles.commentAuthor}>{comment.author}</Text>
            <PostAuthorBadges author={comment.author} authorId={comment.authorId} />
          </View>
          {canManage && !comment.pending && (
            <AppPressable
              onPress={() => onMenu(comment)}
              hitSlop={8}
              testID={`comment-menu-${comment.id}`}
            >
              <Ionicons name="ellipsis-horizontal" size={14} color={colors.textMuted} />
            </AppPressable>
          )}
        </View>
        {!!comment.text && <Text style={styles.commentText}><MentionText text={comment.text} /></Text>}
        {!!comment.mediaUrl && (
          <LoadingImage
            uri={comment.mediaUrl}
            style={styles.commentGifImage}
            resizeMode="cover"
            testID={`comment-gif-${comment.id}`}
          />
        )}
        <View style={styles.commentReactionRow}>
          {REACTION_EMOJIS.map((emoji) => {
            const mine = comment.myReactions.includes(emoji);
            return (
              <AppPressable
                key={emoji}
                style={[styles.commentReactionPill, mine && styles.commentReactionPillActive]}
                onPress={() => onReact(comment, emoji)}
                disabled={comment.pending}
                hitSlop={4}
                testID={`comment-reaction-${comment.id}-${emoji}`}
              >
                <Text style={styles.commentReactionEmoji}>{emoji}</Text>
                {comment.reactions[emoji] > 0 && (
                  <Text style={[styles.commentReactionCount, mine && styles.commentReactionCountActive]}>
                    {comment.reactions[emoji]}
                  </Text>
                )}
              </AppPressable>
            );
          })}
        </View>
        <View style={styles.commentMetaRow}>
          {comment.pending ? (
            <Ionicons name="time-outline" size={12} color={colors.textMuted} testID={`comment-pending-${comment.id}`} />
          ) : (
            <Text style={styles.commentMeta}>{comment.timeLabel}</Text>
          )}
          {comment.edited && (
            <>
              <Text style={styles.commentMeta}>·</Text>
              <Text style={styles.editedTagSmall} testID={`comment-edited-${comment.id}`}>
                EDITED
              </Text>
            </>
          )}
          <Text style={styles.commentMeta}>·</Text>
          <AppPressable
            {...preventBlurOnPress}
            onPress={() => onReply(comment)}
            disabled={comment.pending}
            hitSlop={8}
            testID={`comment-reply-${comment.id}`}
          >
            <Text style={styles.commentReplyButtonText}>REPLY</Text>
          </AppPressable>
        </View>
      </View>
    </View>
  );
});

// Comments the server refused, by post, until they are back in the box.
type Unsent = { text: string; gifUrl: string | null; reply: Comment | null };
const unsentComments = new Map<string, Unsent>();

// The full-post view: complete (untruncated) text, full-size media, reactions,
// and the comment thread — this is where comments are actually read and
// written, reached by tapping anywhere on a PostCard in the feed.
//
// Each post gets its own copy (the key), so a reply, edit, GIF or half typed
// comment can never be left over from another post or an earlier visit.
export function PostDetailModal({ post, ...props }: Props) {
  return post ? <PostDetail key={post.id} post={post} {...props} /> : null;
}

function PostDetail({ post, onClose, canInteract, scrollToCommentId }: Props & { post: Post }) {
  const { addReaction, addComment, updateComment, deleteComment, addCommentReaction } = useCommunity();
  const isAdmin = useCanModerate();
  const displayName = useDisplayName();
  const { user } = useAuth();
  const { photoUri } = useProfile();
  const { width: windowWidth } = useWindowDimensions();
  const [commentText, setCommentText] = useState('');
  const [editingComment, setEditingComment] = useState<Comment | null>(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [commentContentHeight, setCommentContentHeight] = useState(MIN_COMMENT_HEIGHT);
  const [commentGifUrl, setCommentGifUrl] = useState<string | null>(null);
  const [gifPickerOpen, setGifPickerOpen] = useState(false);
  const [replyTarget, setReplyTarget] = useState<Comment | null>(null);
  const commentFocusRing = useFocusRing();
  const keyboardVisible = useKeyboardVisible();
  const commentInputRef = useRef<TextInput>(null);
  const growCommentInput = () =>
    syncAutoGrowHeight('post-detail-comment-input-field', MIN_COMMENT_HEIGHT, MAX_COMMENT_HEIGHT, setCommentContentHeight);
  const mentions = useMentionPicker('post-detail-comment-input-field', commentText, (next) => {
    setCommentText(next);
    requestAnimationFrame(growCommentInput);
  });

  // CHECKPOINT 8 TUNE UP 8, item 8 -- a post opened from a comment/reply
  // notification scrolls straight to that exact comment the moment it's
  // open, the same "scrollIntoView on this comment's own row" mechanism
  // startReply()/scrollCommentIntoView() below already use, just fired
  // once on mount here instead of on a focus/keystroke.
  useEffect(() => {
    if (!scrollToCommentId || typeof document === 'undefined') return;
    const timer = setTimeout(() => {
      const node = document.getElementById(`post-detail-comment-${scrollToCommentId}`);
      if (node && typeof node.scrollIntoView === 'function') {
        node.scrollIntoView({ block: 'end', behavior: 'smooth' });
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [scrollToCommentId]);

  // CHECKPOINT 8 TUNE UP 14, item 3 -- keeps the pinned comment directly
  // above the composer without touching the scroll on ordinary keystrokes.
  // It only acts when the scroll area genuinely gets shorter while the
  // comment box is focused: by exactly the lost height when the box grows a
  // line, or with a full re-pin when the keyboard itself just opened.
  const scrollRef = useRef<ScrollView>(null);
  const repinRef = useRef<() => void>(() => {});
  useEffect(() => {
    const node = scrollRef.current as unknown as HTMLElement | null;
    if (!node || typeof ResizeObserver === 'undefined' || typeof node.getBoundingClientRect !== 'function') return;
    // The first call, right after the post is on screen, is the starting
    // height. Reading it here instead would hold up opening the post.
    let lastHeight = 0;
    const observer = new ResizeObserver(() => {
      const lost = lastHeight - node.clientHeight;
      lastHeight = node.clientHeight;
      if (lost <= 0 || document.activeElement?.id !== 'post-detail-comment-input-field') return;
      if (lost > KEYBOARD_RESIZE_THRESHOLD) repinRef.current();
      else node.scrollTop += lost;
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // A refused comment goes back in the box, ahead of anything typed since.
  // One that failed after the post was closed is there when it is next opened.
  const restoreUnsent = () => {
    const unsent = unsentComments.get(post.id);
    if (!unsent) return;
    unsentComments.delete(post.id);
    setCommentText((now) => [unsent.text, now].filter(Boolean).join('\n'));
    setCommentGifUrl((now) => now ?? unsent.gifUrl);
    setReplyTarget((now) => now ?? unsent.reply);
    requestAnimationFrame(growCommentInput);
  };
  // What a send that is still under way does if it is refused, or nothing
  // once this post is closed.
  const onRefused = useRef<(() => void) | null>(null);
  onRefused.current = editingComment ? null : restoreUnsent;
  useEffect(() => {
    restoreUnsent();
    return () => {
      onRefused.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Set to the comment count at the moment of sending, until the comment
  // just sent shows up and is brought into view.
  const sentAtCountRef = useRef<number | null>(null);
  const commentCount = post.comments.length;
  useEffect(() => {
    if (sentAtCountRef.current === null || commentCount <= sentAtCountRef.current) return;
    sentAtCountRef.current = null;
    // In view at once, and again once the closing keyboard has made room.
    const sent = post.comments[commentCount - 1];
    if (typeof document !== 'undefined') document.getElementById(`post-detail-comment-${sent.id}`)?.scrollIntoView({ block: 'end' });
    repinRef.current();
  }, [commentCount]);

  // Item 9 -- one level deep, like Instagram: every comment whose own
  // parentCommentId is set renders indented directly under its real top level
  // parent, in the order it was posted. A reply to a reply still attaches
  // here, since the server side flatten_comment_reply_depth() trigger already
  // rewrote its own parentCommentId to the top level ancestor.
  const topLevel = post.comments.filter((c) => !c.parentCommentId);
  const repliesByParent: Record<string, Comment[]> = {};
  post.comments.forEach((c) => {
    if (c.parentCommentId) (repliesByParent[c.parentCommentId] ??= []).push(c);
  });
  // SPEED ROUND: a screenful of comments comes with the tap, the rest right
  // after. All of them at once when there is one to scroll straight to.
  const rows = useRowsToDraw(topLevel.length, scrollToCommentId ? topLevel.length : 4, 10, post.id);
  const onMenu = useStable((comment: Comment) => openCommentMenu(comment));
  // A reaction somebody already used shows who, and never reacts.
  const onReact = useStable((comment: Comment, emoji: (typeof REACTION_EMOJIS)[number]) => {
    if (comment.reactions[emoji] > 0) openReactions({ postId: post.id, commentId: comment.id, emoji, canInteract });
    else canInteract ? addCommentReaction(post.id, comment.id, emoji) : interactionBlockedNudge();
  });
  const onReply = useStable((comment: Comment) => (canInteract ? startReply(comment) : interactionBlockedNudge()));

  const interactionBlockedNudge = () => showAlert('Join to Participate', 'Sign up to like, comment, and post in the community.');

  // CHECKPOINT 8 TUNE UP 8, item 5 -- scroll so one specific comment sits
  // fully visible directly above the composer (scrollIntoView on the
  // comment's own row, aligned to the end/bottom of the ScrollView's own
  // scroll container, which the composer sits right below). Fired on focus
  // and when the keyboard opens, never per keystroke: the resize observer
  // above handles the composer growing. The delay is slightly longer than the app wide
  // useScrollFocusedInputIntoView's own 300ms focus-in scroll (App.tsx),
  // which would otherwise re-center the plain input a moment later and
  // undo this one's more specific placement.
  const scrollCommentIntoView = (commentId: string) => {
    if (typeof document === 'undefined') return;
    setTimeout(() => {
      const node = document.getElementById(`post-detail-comment-${commentId}`);
      if (node && typeof node.scrollIntoView === 'function') {
        node.scrollIntoView({ block: 'end', behavior: 'smooth' });
      }
    }, 350);
  };

  const mostRecentCommentId = () => (post.comments.length > 0 ? post.comments[post.comments.length - 1].id : null);

  repinRef.current = () => {
    const target = replyTarget?.id ?? mostRecentCommentId();
    if (target) scrollCommentIntoView(target);
  };

  const cancelEdit = () => {
    mentions.reset();
    setEditingComment(null);
    setCommentText('');
    setCommentContentHeight(MIN_COMMENT_HEIGHT);
    restoreUnsent();
  };

  // Item 9 -- the reply target is whichever comment's own REPLY button was
  // tapped, top level or already a reply. Passed straight through as the
  // parent id; the server side flatten_comment_reply_depth() trigger
  // (migration_060) rewrites it to the real top level ancestor when the
  // target is itself a reply, so this always lands one level deep.
  const startReply = (comment: Comment) => {
    setReplyTarget(comment);
    commentInputRef.current?.focus();
    scrollCommentIntoView(comment.id);
  };

  const cancelReply = () => setReplyTarget(null);

  const submitComment = () => {
    if (!canInteract) return interactionBlockedNudge();
    if (!commentText.trim() && !commentGifUrl) return;
    // The keyboard closes so the comment is seen landing.
    closeKeyboard();
    if (editingComment) {
      updateComment(post.id, editingComment.id, commentText.trim());
      cancelEdit();
      return;
    }
    sentAtCountRef.current = post.comments.length;
    const unsent = { text: commentText.trim(), gifUrl: commentGifUrl, reply: replyTarget };
    addComment(
      post.id,
      { name: displayName, avatarUrl: photoUri },
      unsent.text,
      unsent.gifUrl ?? undefined,
      unsent.reply?.id,
      mentions.mentionedIds(commentText)
    ).then((posted) => {
      if (posted) return;
      const earlier = unsentComments.get(post.id)?.text;
      unsentComments.set(post.id, { ...unsent, text: [earlier, unsent.text].filter(Boolean).join('\n') });
      onRefused.current?.();
      showAlert('Comment Not Posted', "Your comment didn't post. Try again.");
    });
    // Closed, not reset: who was picked still counts if this is sent again.
    mentions.close();
    setCommentText('');
    setCommentGifUrl(null);
    setCommentContentHeight(MIN_COMMENT_HEIGHT);
    setReplyTarget(null);
  };

  // EDIT EVERYTHING ROUND, item 4 -- deleteComment is now the shared
  // undo-bar flow (CommunityContext.tsx), so the old "Delete This Comment?
  // Keep Comment/Delete" confirm step is gone; tapping Delete here deletes
  // right away, with the undo bar as the only safety net.
  const openCommentMenu = (comment: Comment) => {
    showAlert(comment.author, undefined, [
      {
        text: 'Edit',
        onPress: () => {
          setEditingComment(comment);
          setCommentText(comment.text);
        },
      },
      { text: 'Delete', style: 'destructive', onPress: () => deleteComment(post.id, comment.id) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const recap = parseRecap(post);

  return (
    <AppModal visible animationType="slide" onRequestClose={onClose}>
      <View style={styles.container} nativeID="post-detail-safe-top">
        <ModalHeader title="POST" onBack={onClose} backTestID="close-post-detail" />

        <ScrollView ref={scrollRef} contentContainerStyle={styles.body}>
          {post.pinned && (
            <View style={styles.pinnedBadge}>
              <Ionicons name="pin" size={11} color={colors.greenDeep} />
              <Text style={styles.pinnedBadgeText}>PINNED</Text>
            </View>
          )}

          <View style={styles.postHeader}>
            <Avatar name={post.author} uri={post.authorAvatarUrl ?? undefined} />
            <View style={{ flex: 1 }}>
              <View style={styles.postNameRow}>
                <Text style={styles.postName}>{post.author}</Text>
                <PostAuthorBadges author={post.author} authorId={post.authorId} />
              </View>
              <View style={styles.postMetaRow}>
                <Text style={styles.postTime}>{post.timeLabel}</Text>
                <Text style={styles.postMetaDot}>·</Text>
                <CategoryTag category={post.category} />
                {post.edited && (
                  <>
                    <Text style={styles.postMetaDot}>·</Text>
                    <Text style={styles.editedTag} testID="post-detail-edited">
                      EDITED
                    </Text>
                  </>
                )}
              </View>
            </View>
            {post.kind === 'wod' && post.authorId === user?.id && (
              <AppPressable
                onPress={() =>
                  showAlert(post.title, undefined, [
                    { text: 'Share', onPress: () => openCompletionShareCard({ kind: 'post', post }) },
                    { text: 'Cancel', style: 'cancel' },
                  ])
                }
                hitSlop={8}
                testID="post-detail-menu"
              >
                <Ionicons name="ellipsis-horizontal" size={18} color={colors.textMuted} />
              </AppPressable>
            )}
          </View>

          {post.kind === 'wod' && post.meta ? (
            <View style={styles.wodBlock}>
              <Text style={styles.wodBadge}>WORKOUT COMPLETE</Text>
              <Text style={styles.wodTitle}>{post.title}</Text>
              {!!post.meta.notes && <Text style={styles.wodNotes}><MentionText text={post.meta.notes} links={post.authorIsAdmin} /></Text>}
              {!!post.meta.resultsLine &&
                (() => {
                  const parsed = splitResultsLine(post.meta.resultsLine);
                  return (
                    <View style={styles.wodResultsRow}>
                      {!!parsed.label && <Text style={styles.wodResultsLabel}>{parsed.label}</Text>}
                      <Text style={styles.wodResultsValue} testID="post-detail-results-value">
                        {parsed.value}
                      </Text>
                    </View>
                  );
                })()}
            </View>
          ) : (
            <>
              <Text style={styles.postTitle}>{post.title}</Text>
              {recap ? (
                <TrophyRecapBody
                  sections={recap}
                  onOpenProfile={(id) => {
                    // This screen covers profiles, so it closes and BACK reopens it.
                    onClose();
                    openMemberProfile(id, () => openPostDetail(post.id));
                  }}
                />
              ) : (
                <Text style={styles.postText}>
                  {post.isWeeklyRelease ? renderWeeklyReleaseBody(post.text, onClose) : <MentionText text={post.text} links={post.authorIsAdmin} />}
                </Text>
              )}
            </>
          )}

          {post.media && (
            <AppPressable onPress={() => setViewerOpen(true)} style={styles.media} testID="post-detail-media">
              {/* The same size it has on the feed card. */}
              <FeedMediaThumbnail
                media={post.media}
                containerWidth={feedCardWidth(windowWidth)}
                testID={post.media.type === 'video' ? 'post-detail-media-video' : 'post-detail-media-image'}
              />
            </AppPressable>
          )}

          <View style={styles.reactionRow}>
            {REACTION_EMOJIS.map((emoji) => {
              const mine = post.myReactions.includes(emoji);
              return (
                <AppPressable
                  key={emoji}
                  style={[styles.reactionPill, mine && styles.reactionPillActive]}
                  onPress={() => {
                    if (post.reactions[emoji] > 0) openReactions({ postId: post.id, emoji, canInteract });
                    else canInteract ? addReaction(post.id, emoji) : interactionBlockedNudge();
                  }}
                  testID={`post-detail-reaction-${emoji}`}
                >
                  <Text style={styles.reactionEmoji}>{emoji}</Text>
                  {post.reactions[emoji] > 0 && (
                    <Text style={[styles.reactionCount, mine && styles.reactionCountActive]}>{post.reactions[emoji]}</Text>
                  )}
                </AppPressable>
              );
            })}
          </View>
          <ReactedLine postId={post.id} reactors={post.reactors} canInteract={canInteract} />

          <View style={[styles.statsRow, post.reactors.length > 0 && styles.statsRowAfterLine]}>
            <Text style={styles.footerButtonText}>
              {post.comments.length} comment{post.comments.length === 1 ? '' : 's'}
            </Text>
          </View>

          <View style={styles.commentsBlock}>
            {topLevel.slice(0, rows).map((comment) => (
              <React.Fragment key={comment.id}>
                {[comment, ...(repliesByParent[comment.id] ?? [])].map((c) => (
                  <CommentRow
                    key={c.id}
                    comment={c}
                    isReply={c !== comment}
                    canManage={isAdmin || c.author === displayName}
                    onMenu={onMenu}
                    onReact={onReact}
                    onReply={onReply}
                  />
                ))}
              </React.Fragment>
            ))}
            {post.comments.length === 0 && <Text style={styles.noComments}>No comments yet. Be the first.</Text>}
          </View>
        </ScrollView>

        <View nativeID="post-detail-composer-keyboard-rise">
        <MentionPicker matches={mentions.matches} onSelect={mentions.select} floating />
        {editingComment && (
          <View style={styles.editingBar}>
            <Text style={styles.editingBarText}>Editing comment</Text>
            <AppPressable {...preventBlurOnPress} onPress={cancelEdit} hitSlop={8} testID="cancel-edit-comment">
              <Text style={styles.editingBarCancel}>CANCEL</Text>
            </AppPressable>
          </View>
        )}
        {replyTarget && !editingComment && (
          <View style={styles.editingBar} testID="post-detail-reply-banner">
            <Text style={styles.editingBarText}>Replying to {replyTarget.author}</Text>
            <AppPressable {...preventBlurOnPress} onPress={cancelReply} hitSlop={8} testID="cancel-reply">
              <Ionicons name="close" size={14} color={colors.textMuted} />
            </AppPressable>
          </View>
        )}
        {commentGifUrl && (
          <View style={styles.commentGifPreview} testID="post-detail-gif-preview">
            <LoadingImage uri={commentGifUrl} style={styles.commentGifPreviewImage} />
            <AppPressable
              {...preventBlurOnPress}
              style={styles.commentGifPreviewRemove}
              onPress={() => setCommentGifUrl(null)}
              testID="post-detail-remove-gif"
            >
              <Ionicons name="close" size={12} color={colors.white} />
            </AppPressable>
          </View>
        )}
        {gifPickerOpen && (
          <View style={styles.gifPickerWrap}>
            <GifPicker
              onClose={() => setGifPickerOpen(false)}
              onSelect={(gif) => {
                setCommentGifUrl(gif.sendUrl);
                setGifPickerOpen(false);
              }}
            />
          </View>
        )}
        <View style={styles.commentInputRow}>
          <AppPressable
            {...preventBlurOnPress}
            onPress={() => (canInteract ? setGifPickerOpen((v) => !v) : interactionBlockedNudge())}
            hitSlop={8}
            style={styles.commentGifButton}
            testID="post-detail-attach-gif"
          >
            <Text style={styles.gifButtonText}>GIF</Text>
          </AppPressable>
          <View style={[styles.commentInputPill, { borderColor: commentFocusRing.borderColor }]}>
            <TextInput
              ref={commentInputRef}
              style={[
                styles.commentInput,
                { height: Math.min(MAX_COMMENT_HEIGHT, Math.max(MIN_COMMENT_HEIGHT, commentContentHeight)) },
              ]}
              value={commentText}
              onChangeText={(v) => {
                setCommentText(v);
                growCommentInput();
                mentions.track(v);
              }}
              onContentSizeChange={!commentText ? undefined : (e) => setCommentContentHeight(e.nativeEvent.contentSize.height)}
              placeholder={canInteract ? 'Write a comment...' : 'Sign up to comment'}
              placeholderTextColor={colors.textMuted}
              multiline
              {...({ rows: 1 } as { rows?: number })}
              autoCapitalize="sentences"
              autoCorrect
              spellCheck
              onSubmitEditing={submitComment}
              onFocus={() => {
                commentFocusRing.onFocus();
                if (!canInteract) interactionBlockedNudge();
                const target = replyTarget?.id ?? mostRecentCommentId();
                if (target) scrollCommentIntoView(target);
              }}
              onBlur={() => {
                commentFocusRing.onBlur();
                mentions.close();
              }}
              nativeID="post-detail-comment-input-field"
              aria-label="Write a comment"
              testID="post-detail-comment-input"
            />
          </View>
          <AppPressable {...preventBlurOnPress} onPress={submitComment} hitSlop={8} style={styles.commentSendButton} testID="post-detail-send-comment">
            <Ionicons name={editingComment ? 'checkmark' : 'send'} size={18} color={colors.green} />
          </AppPressable>
        </View>
        </View>
        {/* Keeps the box above the home bar in the installed app, like every
            other message box. */}
        {!keyboardVisible && (
          <SafeAreaBottomFill nativeID="post-detail-composer-safe-area-fill" backgroundColor={colors.card} />
        )}
      </View>

      <MediaViewer
        media={viewerOpen ? post.media ?? null : null}
        onClose={() => setViewerOpen(false)}
        filenameHint="docs-fitness-post"
      />
    </AppModal>
  );
}

const styles = StyleSheet.create({
  // paddingTop here is the ordinary-browser-chrome value; index.html's
  // #post-detail-safe-top rule adds the real env(safe-area-inset-top) on
  // top of it in standalone mode -- a single additive source. See
  // AGENTS.md's "Web safe-area insets always report zero" writeup.
  container: {
    flex: 1,
    backgroundColor: colors.background,
    paddingTop: 60,
  },
  body: {
    paddingHorizontal: 20,
    paddingBottom: 24,
  },
  pinnedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: colors.gold,
    borderRadius: 20,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginBottom: 10,
  },
  pinnedBadgeText: {
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 10,
    letterSpacing: 1,
    marginLeft: 4,
  },
  postHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  postName: {
    color: colors.text,
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  postNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  postMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 1,
  },
  postTime: {
    color: colors.textMuted,
    fontFamily: fonts.label,
    fontSize: 12,
  },
  postMetaDot: {
    color: colors.textMuted,
    fontSize: 12,
    marginHorizontal: 5,
  },
  categoryTag: {
    backgroundColor: colors.card,
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  // EDIT EVERYTHING ROUND, item 3 -- a small "Edited" label, same muted
  // treatment the COW leaderboard's own editedTag already uses.
  editedTag: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 10,
    letterSpacing: 0.5,
  },
  editedTagSmall: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 10,
    letterSpacing: 0.3,
  },
  categoryTagText: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 10,
    letterSpacing: 0.5,
  },
  postTitle: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 26,
    letterSpacing: 0.3,
    marginBottom: 8,
  },
  postText: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 16,
    lineHeight: 23,
  },
  wodBlock: {
    backgroundColor: colors.card,
    borderLeftWidth: 3,
    borderLeftColor: colors.green,
    borderRadius: 8,
    padding: 14,
  },
  wodBadge: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 11,
    letterSpacing: 1,
    marginBottom: 4,
  },
  wodTitle: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 26,
    letterSpacing: 0.5,
  },
  wodDate: {
    color: colors.textMuted,
    fontFamily: fonts.label,
    fontSize: 13,
    marginBottom: 6,
  },
  wodNotes: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 21,
    marginBottom: 8,
  },
  // CHECKPOINT 8 TUNE UP 10 item 4: "RESULTS" itself stays small, bold, and
  // letter-spaced (it's a fixed app word, not member text); the member's
  // own value renders in normal, comfortable body text beside it, their own
  // casing and spacing kept exactly as typed -- see splitResultsLine.
  wodResultsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 6,
    marginTop: 4,
  },
  wodResultsLabel: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.8,
  },
  wodResultsValue: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 20,
  },
  // Only as wide as the thumbnail, so the empty space beside it is not a tap.
  media: {
    alignSelf: 'flex-start',
    marginTop: 4,
  },
  reactionRow: {
    flexDirection: 'row',
    marginTop: 16,
  },
  reactionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: 14,
    paddingHorizontal: 9,
    paddingVertical: 4,
    marginRight: 6,
  },
  reactionPillActive: {
    backgroundColor: colors.greenDeep,
  },
  reactionEmoji: {
    fontSize: 14,
  },
  reactionCount: {
    color: colors.text,
    fontFamily: fonts.bodySemiBold,
    fontSize: 12,
    marginLeft: 4,
  },
  reactionCountActive: {
    color: colors.gold,
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 20,
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairline,
    paddingVertical: 10,
    marginTop: 12,
  },
  statsRowAfterLine: {
    marginTop: 4,
  },
  footerButtonText: {
    color: colors.textMuted,
    fontFamily: fonts.bodySemiBold,
    fontSize: 13,
    marginLeft: 5,
  },
  commentsBlock: {
    marginTop: 14,
  },
  commentRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  // Item 9 -- a reply sits directly under the comment it answers, slightly
  // indented, matching Instagram's own one-level-deep reply convention.
  replyRow: {
    marginLeft: 30,
    marginTop: -4,
  },
  commentHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  commentAuthorRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  commentAuthor: {
    color: colors.text,
    fontFamily: fonts.bodySemiBold,
    fontSize: 13,
  },
  commentText: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 14,
    marginTop: 1,
  },
  commentGifImage: {
    width: 160,
    aspectRatio: 1,
    borderRadius: 10,
    marginTop: 6,
    backgroundColor: colors.background,
  },
  // Same five-emoji reaction row as the post's own (reactionRow/reactionPill
  // above), scaled down to match the comment's smaller typography —
  // replaces the old single-heart like (never more than decorative; see
  // migration_018.sql). Applies the same way to every row in post.comments,
  // top-level and threaded replies alike -- the one difference between the
  // two (CHECKPOINT 8 TUNE UP 8, item 9) is the replyRow style's own extra
  // indent, applied only to a row whose own parentCommentId is set.
  commentReactionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 6,
  },
  commentReactionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginRight: 4,
    marginBottom: 4,
  },
  commentReactionPillActive: {
    backgroundColor: colors.greenDeep,
  },
  commentReactionEmoji: {
    fontSize: 11,
  },
  commentReactionCount: {
    color: colors.text,
    fontFamily: fonts.bodySemiBold,
    fontSize: 10,
    marginLeft: 3,
  },
  commentReactionCountActive: {
    color: colors.gold,
  },
  commentMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 3,
    gap: 4,
  },
  commentMeta: {
    color: colors.textMuted,
    fontFamily: fonts.label,
    fontSize: 11,
  },
  commentReplyButtonText: {
    color: colors.green,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    letterSpacing: 0.3,
  },
  noComments: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 14,
    textAlign: 'center',
    paddingVertical: 12,
  },
  editingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.background,
    paddingHorizontal: 20,
    paddingVertical: 8,
  },
  editingBarText: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 0.5,
  },
  editingBarCancel: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.5,
  },
  commentInputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  commentGifButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // No Ionicon reads unambiguously as "GIF" at this size — the app's own
  // condensed caps label instead, same pattern as the group chat composer.
  gifButtonText: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 0.4,
  },
  gifPickerWrap: {
    paddingHorizontal: 20,
    backgroundColor: colors.card,
  },
  commentGifPreview: {
    position: 'relative',
    alignSelf: 'flex-start',
    marginHorizontal: 20,
    marginTop: 8,
  },
  commentGifPreviewImage: {
    width: 56,
    height: 56,
    borderRadius: 8,
    backgroundColor: colors.background,
  },
  commentGifPreviewRemove: {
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
  // One rounded container only, modeled on the Skool composer — no nested
  // visible box inside it. The TextInput's own height is computed exactly
  // from its content (see commentContentHeight above). The padding belongs to
  // the TextInput, so every bit of the pill is the text box.
  commentInputPill: {
    flex: 1,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 20,
    overflow: 'hidden',
  },
  commentInput: {
    paddingHorizontal: 16,
    paddingVertical: COMMENT_PADDING,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 16,
    lineHeight: 21,
  },
  commentSendButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

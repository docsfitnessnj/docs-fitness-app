import React, { useImperativeHandle, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppPressable } from './AppPressable';
import { Avatar } from './Avatar';
import { CreatePostModal } from './CreatePostModal';
import { FeedMediaThumbnail, rememberFeedCardWidth } from './FeedMediaThumbnail';
import { MentionText } from './MentionText';
import { TrophyRecapBody } from './TrophyRecapBody';
import { PostAuthorBadges } from './PostAuthorBadges';
import { PostDetailModal } from './PostDetailModal';
import { ReactedLine } from './ReactedLine';
import { renderWeeklyReleaseBody } from './WeeklyReleasePostBody';
import { Post, REACTION_EMOJIS, useCommunity, useCommunityActions } from '../context/CommunityContext';
import { useAuth } from '../context/AuthContext';
import { useCanModerate, useDisplayName } from '../context/ProfileContext';
import { splitResultsLine } from '../context/WorkoutLogContext';
import { showAlert } from '../lib/alert';
import { afterPaint } from '../lib/afterPaint';
import { openCompletionShareCard } from '../lib/completionShareCard';
import { parseRecap } from '../lib/trophyRecap';
import { openReactions } from '../lib/reactionsSheet';
import { useClosePostDetail } from '../lib/postDetailModal';
import { useIsDesktop } from '../lib/responsive';
import { colors, fonts } from '../theme';

// One post, as it looks on Community and under a workout on YOUR WORKOUTS.
function CategoryTag({ category }: { category: string }) {
  return (
    <View style={styles.categoryTag}>
      <Text style={styles.categoryTagText}>{category.toUpperCase()}</Text>
    </View>
  );
}

// SPEED ROUND: a card is only drawn again when its own post changes.
export const PostCard = React.memo(function PostCard({
  post,
  canInteract,
  onEdit,
  onOpenDetail,
  pinsClose,
}: {
  post: Post;
  canInteract: boolean;
  onEdit: (post: Post) => void;
  onOpenDetail: (post: Post) => void;
  // Community only: a pinned post can close to one slim row, and always starts
  // closed. Left out, a pinned post is always shown in full.
  pinsClose?: boolean;
}) {
  const { addReaction, togglePin, deletePost, markRead } = useCommunityActions();
  const isAdmin = useCanModerate();
  const displayName = useDisplayName();
  const isDesktop = useIsDesktop();

  const { user } = useAuth();
  const isOwn = post.author === displayName;
  const share =
    post.kind === 'wod' && post.authorId === user?.id
      ? [{ text: 'Share', onPress: () => openCompletionShareCard({ kind: 'post', post }) }]
      : [];
  // POLISH ROUND 2, item 1 -- measured once the card's own inner content
  // area has actually laid out, from a plain, padding-free wrapper (never
  // the card's own padded box directly, which would include that padding
  // in the measurement) -- see FeedMediaThumbnail above.
  const [cardWidth, setCardWidth] = useState(0);

  // What this member tapped, until the feed is next loaded.
  const [pinOpen, setPinOpen] = useState(false);
  const collapsible = post.pinned && !!pinsClose;

  const interactionBlockedNudge = () =>
    showAlert('Join to Participate', 'Sign up to like, comment, and post in the community.');

  const openDetail = () => {
    onOpenDetail(post);
    // The dot on the card behind the post can go once the post is showing.
    afterPaint(() => markRead(post.id));
  };

  // EDIT EVERYTHING ROUND, item 4 -- deletePost itself is now the shared
  // undo-bar flow (ChallengeContext's own deleteEntry, undoToast.ts), so the
  // old "Delete This Post? Keep Post/Delete" confirm step is gone entirely;
  // tapping Delete here deletes right away, with the undo bar as the only
  // safety net. Item 3 -- Edit is now offered for a 'wod' post too, not just
  // 'text' (CreatePostModal's own kind-aware edit mode handles both, see
  // its own top comment).
  const openMenu = () => {
    if (isAdmin) {
      showAlert(post.title || post.author, undefined, [
        ...share,
        {
          text: post.pinned ? 'Unpin' : 'Pin',
          onPress: async () => {
            const ok = await togglePin(post.id);
            if (!ok) showAlert('Pin Limit Reached', 'Unpin another post before pinning a new one (max 3).');
          },
        },
        { text: 'Edit', onPress: () => onEdit(post) },
        { text: 'Delete', style: 'destructive' as const, onPress: () => deletePost(post.id) },
        { text: 'Cancel', style: 'cancel' as const },
      ]);
    } else if (isOwn) {
      showAlert(post.title || post.author, undefined, [
        ...share,
        { text: 'Edit', onPress: () => onEdit(post) },
        { text: 'Delete', style: 'destructive' as const, onPress: () => deletePost(post.id) },
        { text: 'Cancel', style: 'cancel' as const },
      ]);
    }
  };

  const lastComment = post.comments[post.comments.length - 1];
  const footerRightText = lastComment
    ? `${post.unread ? 'NEW COMMENT' : 'LAST COMMENT'} · ${lastComment.timeLabel}`
    : 'NO COMMENTS YET';
  const footerRightGold = post.unread && !!lastComment;

  const recap = parseRecap(post);
  // Doc's automatic posts have no title, so their first line stands in.
  const pinTitle = post.title || post.text.trim().split('\n')[0] || post.author;

  if (collapsible && !pinOpen) {
    return (
      <AppPressable
        style={[styles.post, isDesktop && styles.postDesktop, styles.postPinned, styles.pinRow]}
        onPress={() => setPinOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`Open pinned post: ${pinTitle}`}
        testID={`post-card-${post.id}`}
      >
        <View style={styles.pinCircle}>
          <Ionicons name="pin" size={15} color={colors.greenDeep} />
        </View>
        <View style={styles.pinRowText}>
          <Text style={styles.pinRowLabel}>PINNED</Text>
          <Text style={[styles.pinRowTitle, post.isWeeklyRelease && styles.pinRowTitleRelease, isDesktop && styles.pinRowTitleDesktop]} numberOfLines={1}>
            {pinTitle}
          </Text>
        </View>
        <View style={styles.pinToggle} testID={`post-pin-open-${post.id}`}>
          <Ionicons name="add" size={18} color={colors.greenDeep} />
        </View>
      </AppPressable>
    );
  }

  return (
    <AppPressable
      style={[styles.post, isDesktop && styles.postDesktop, post.pinned && styles.postPinned]}
      onPress={openDetail}
      testID={`post-card-${post.id}`}
    >
      {post.pinned && (
        <View style={styles.pinnedBadge}>
          <Ionicons name="pin" size={11} color={colors.greenDeep} />
          <Text style={styles.pinnedBadgeText}>PINNED</Text>
        </View>
      )}
      {collapsible && (
        <AppPressable
          style={[styles.pinClose, isDesktop && styles.pinCloseDesktop]}
          onPress={(e) => {
            e.stopPropagation();
            setPinOpen(false);
          }}
          accessibilityRole="button"
          accessibilityLabel={`Close pinned post: ${pinTitle}`}
          testID={`post-pin-close-${post.id}`}
        >
          <View style={styles.pinToggle}>
            <Ionicons name="remove" size={18} color={colors.greenDeep} />
          </View>
        </AppPressable>
      )}

      <View style={styles.postHeader}>
        <Avatar
          name={post.author}
          uri={post.authorAvatarUrl ?? undefined}
          size={isDesktop ? 44 : 36}
        />
        <View style={{ flex: 1 }}>
          <View style={styles.postNameRow}>
            <Text style={[styles.postName, isDesktop && styles.postNameDesktop]}>{post.author}</Text>
            <PostAuthorBadges author={post.author} authorId={post.authorId} />
          </View>
          <View style={styles.postMetaRow}>
            <Text style={styles.postTime}>{post.timeLabel}</Text>
            <Text style={styles.postMetaDot}>·</Text>
            <CategoryTag category={post.category} />
            {post.edited && (
              <>
                <Text style={styles.postMetaDot}>·</Text>
                <Text style={styles.editedTag} testID={`post-card-edited-${post.id}`}>
                  EDITED
                </Text>
              </>
            )}
          </View>
        </View>
        {(isAdmin || isOwn) && (
          <AppPressable
            onPress={(e) => {
              e.stopPropagation();
              openMenu();
            }}
            hitSlop={8}
            testID={`post-menu-${post.id}`}
          >
            <Ionicons name="ellipsis-horizontal" size={18} color={colors.textMuted} />
          </AppPressable>
        )}
      </View>

      <View style={{ width: '100%' }} onLayout={(e) => {
        setCardWidth(e.nativeEvent.layout.width);
        rememberFeedCardWidth(e.nativeEvent.layout.width);
      }}>
        {post.kind === 'wod' && post.meta ? (
          <View style={styles.wodBlock}>
            <View style={styles.wodBadgeRow}>
              <Text style={styles.wodBadge}>WORKOUT COMPLETE</Text>
              {/* Round 44 — a small gold PB marker, read off the already-
                  persisted is_pb flag and carried along at POST TO
                  COMMUNITY time (see LogResultsModal's isPbNow). No popup,
                  no card -- the tag itself is the celebration. */}
              {post.meta.isPb && (
                <View style={styles.pbPill} testID={`post-pb-marker-${post.id}`}>
                  <Text style={styles.pbPillText}>PB</Text>
                </View>
              )}
            </View>
            <View style={styles.titleRow}>
              {post.unread && <View style={styles.unreadDot} />}
              <Text style={[styles.wodTitle, isDesktop && styles.wodTitleDesktop]}>{post.title}</Text>
            </View>
            {/* Round 28: a WOD-result post's own attached photo/video never
                rendered here at all -- this branch had no thumbnail block of
                its own, unlike the text-post branch below. Same thumbnail
                treatment as that branch, just alongside the notes/results
                text instead of the post body. POLISH ROUND 2 stacks the
                thumbnail below the text instead of beside it (see
                FeedMediaThumbnail above) -- a row layout squeezed against a
                half-card-width photo would have left almost nothing for
                the text itself. */}
            {!!post.meta.notes && (
              <Text style={styles.wodNotes} numberOfLines={3}>
                <MentionText text={post.meta.notes} links={post.authorIsAdmin} />
              </Text>
            )}
            {!!post.meta.resultsLine &&
              (() => {
                const parsed = splitResultsLine(post.meta.resultsLine);
                return (
                  <View style={styles.wodResultsRow}>
                    {!!parsed.label && <Text style={styles.wodResultsLabel}>{parsed.label}</Text>}
                    <Text style={styles.wodResultsValue} testID={`post-media-${post.id}-results-value`}>
                      {parsed.value}
                    </Text>
                  </View>
                );
              })()}
            {post.media && (
              <FeedMediaThumbnail media={post.media} containerWidth={cardWidth} testID={`post-media-${post.id}`} />
            )}
          </View>
        ) : (
          <View>
            <View style={styles.titleRow}>
              {post.unread && <View style={styles.unreadDot} />}
              <Text style={[styles.postTitle, isDesktop && styles.postTitleDesktop]}>{post.title}</Text>
            </View>
            {recap ? (
              <TrophyRecapBody sections={recap} />
            ) : (
              <Text style={[styles.postText, isDesktop && styles.postTextDesktop]} numberOfLines={3}>
                {post.isWeeklyRelease ? renderWeeklyReleaseBody(post.text) : <MentionText text={post.text} links={post.authorIsAdmin} />}
              </Text>
            )}
            {post.media && (
              <FeedMediaThumbnail media={post.media} containerWidth={cardWidth} testID={`post-media-${post.id}`} />
            )}
          </View>
        )}
      </View>

      <View style={styles.reactionRow}>
        {REACTION_EMOJIS.map((emoji) => {
          const mine = post.myReactions.includes(emoji);
          return (
            <AppPressable
              key={emoji}
              style={[styles.reactionPill, mine && styles.reactionPillActive]}
              onPress={(e) => {
                e.stopPropagation();
                // One somebody already used shows who, and never reacts.
                if (post.reactions[emoji] > 0) openReactions({ postId: post.id, emoji, canInteract });
                else canInteract ? addReaction(post.id, emoji) : interactionBlockedNudge();
              }}
              testID={`post-card-reaction-${post.id}-${emoji}`}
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

      <View style={[styles.postFooter, post.reactors.length > 0 && styles.postFooterAfterLine]}>
        <AppPressable
          style={styles.footerButton}
          onPress={(e) => {
            e.stopPropagation();
            openDetail();
          }}
        >
          <Ionicons name="chatbubble-outline" size={16} color={colors.textMuted} />
          <Text style={styles.footerButtonText}>
            {post.comments.length} comment{post.comments.length === 1 ? '' : 's'}
          </Text>
        </AppPressable>
        <Text style={[styles.footerRightText, footerRightGold && styles.footerRightTextGold]}>
          {footerRightText}
        </Text>
      </View>
    </AppPressable>
  );
});

// Opens a post, or the composer, over the feed. Each keeps its own state here
// so opening or closing one leaves the whole Community screen under it alone.
export type FeedScreens = { openPost: (post: Post) => void; openComposer: (editing: Post | null) => void };

export const OpenedFromFeed = React.memo(
  React.forwardRef<FeedScreens, { canInteract: boolean }>(function OpenedFromFeed({ canInteract }, ref) {
    const [composerOpen, setComposerOpen] = useState(false);
    const [editingPost, setEditingPost] = useState<Post | null>(null);
    // The open post's id, not the post itself, so a comment, like or reaction
    // that changes it shows here straight away instead of a stale copy.
    const [detailPostId, setDetailPostId] = useState<string | null>(null);
    useClosePostDetail(() => setDetailPostId(null));
    useImperativeHandle(
      ref,
      () => ({
        openPost: (post) => setDetailPostId(post.id),
        openComposer: (editing) => {
          setEditingPost(editing);
          setComposerOpen(true);
        },
      }),
      []
    );
    const { posts } = useCommunity();
    const detailPost = detailPostId ? posts.find((p) => p.id === detailPostId) ?? null : null;
    return (
      <>
        <CreatePostModal
          visible={composerOpen}
          onClose={() => {
            setComposerOpen(false);
            setEditingPost(null);
          }}
          editingPost={editingPost}
        />
        <PostDetailModal post={detailPost} onClose={() => setDetailPostId(null)} canInteract={canInteract} />
      </>
    );
  })
);

const styles = StyleSheet.create({
  post: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    padding: 16,
    marginBottom: 14,
  },
  postDesktop: {
    padding: 22,
    marginBottom: 18,
    borderRadius: 16,
  },
  postPinned: {
    borderWidth: 1.5,
    borderColor: colors.gold,
  },
  pinRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    paddingHorizontal: 12,
  },
  pinCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.gold,
  },
  pinRowText: {
    flex: 1,
    minWidth: 0,
  },
  pinRowLabel: {
    color: colors.goldDeep,
    fontFamily: fonts.labelBold,
    fontSize: 10,
    letterSpacing: 1,
  },
  pinRowTitle: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 19,
    letterSpacing: 0.3,
  },
  // Sized so YOUR NEW WEEK OF WORKOUTS IS HERE is never cut off on a small phone.
  pinRowTitleRelease: {
    fontSize: 17,
    letterSpacing: 0,
  },
  pinRowTitleDesktop: {
    fontSize: 23,
  },
  pinToggle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.gold,
    backgroundColor: colors.background,
  },
  // Sits where the closed row's + was, with a full size tap area around it.
  pinClose: {
    position: 'absolute',
    top: 2,
    right: 4,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  pinCloseDesktop: {
    top: 6,
    right: 10,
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
    marginBottom: 10,
  },
  postName: {
    color: colors.text,
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  postNameDesktop: {
    fontSize: 17,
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
  // EDIT EVERYTHING ROUND, item 3 -- a small "Edited" label, same muted
  // treatment the COW leaderboard's own editedTag already uses.
  editedTag: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 10,
    letterSpacing: 0.5,
  },
  categoryTag: {
    backgroundColor: colors.background,
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  categoryTagText: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 10,
    letterSpacing: 0.5,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.goldBright,
    marginRight: 6,
  },
  postTitle: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 22,
    letterSpacing: 0.3,
    marginBottom: 4,
  },
  postTitleDesktop: {
    fontSize: 27,
  },
  postText: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 21,
    marginBottom: 6,
  },
  postTextDesktop: {
    fontSize: 17,
    lineHeight: 25,
  },
  // POLISH ROUND 2, item 1 -- replaces the old fixed 56x56 `thumbnail`
  // square (which cropped every photo to a square via a plain width/height
  // box with no resizeMode set of its own, i.e. the Image's own default
  // 'cover'). Width is set inline per-instance (FEED_MEDIA_WIDTH_FRACTION
  // of the measured card width); aspectRatio/maxHeight are set inline too,
  // same convention MediaAttachmentPicker.tsx's own previewImage already
  // uses, so this box's shape always matches the real decoded photo.
  wodBlock: {
    backgroundColor: colors.background,
    borderLeftWidth: 3,
    borderLeftColor: colors.green,
    borderRadius: 8,
    padding: 12,
    marginBottom: 6,
  },
  wodBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  wodBadge: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 11,
    letterSpacing: 1,
  },
  pbPill: {
    backgroundColor: colors.gold,
    borderRadius: 20,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  pbPillText: {
    color: colors.text,
    fontFamily: fonts.labelBold,
    fontSize: 10,
    letterSpacing: 0.5,
  },
  wodTitle: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 24,
    letterSpacing: 0.5,
  },
  wodTitleDesktop: {
    fontSize: 29,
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
    fontSize: 14,
    lineHeight: 19,
    marginBottom: 6,
  },
  // CHECKPOINT 8 TUNE UP 10 item 4: "RESULTS" itself stays small, bold, and
  // letter-spaced (a fixed app word, not member text); the member's own
  // value renders in normal, comfortable body text beside it, their own
  // casing and spacing kept exactly as typed -- see splitResultsLine.
  wodResultsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 6,
  },
  wodResultsLabel: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 11,
    letterSpacing: 0.8,
  },
  wodResultsValue: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 19,
  },
  reactionRow: {
    flexDirection: 'row',
    marginTop: 4,
  },
  reactionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.background,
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
  postFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
    paddingTop: 10,
    marginTop: 8,
  },
  // The line of names above brings its own space.
  postFooterAfterLine: {
    marginTop: 2,
  },
  footerButton: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  footerButtonText: {
    color: colors.textMuted,
    fontFamily: fonts.bodySemiBold,
    fontSize: 13,
    marginLeft: 5,
  },
  footerRightText: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    letterSpacing: 0.5,
  },
  footerRightTextGold: {
    color: colors.gold,
  },
});

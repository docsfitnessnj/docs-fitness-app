import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MentionText } from '../components/MentionText';
import { AppPressable } from '../components/AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused, useNavigation, useRoute } from '@react-navigation/native';
import { AnnouncementBanner } from '../components/AnnouncementBanner';
import { Avatar } from '../components/Avatar';
import { BackendErrorNotice } from '../components/BackendErrorNotice';
import { CreatePostModal } from '../components/CreatePostModal';
import { LoadingImage } from '../components/LoadingImage';
import { PostAuthorBadges } from '../components/PostAuthorBadges';
import { PostDetailModal } from '../components/PostDetailModal';
import { VideoThumbnailBox } from '../components/VideoThumbnailBox';
import { renderWeeklyReleaseBody } from '../components/WeeklyReleasePostBody';
import { CommunityPullToRefresh } from '../components/CommunityPullToRefresh';
import { StatusBanner } from '../components/StatusBanner';
import { StoryRow } from '../components/StoryRow';
import { DateStrip } from '../components/DateStrip';
import { DayPanel } from '../components/DayPanel';
import { ThisWeekCard } from '../components/ThisWeekCard';
import { WeekDayDetail } from '../components/WeekDayDetail';
import { useClassBookingData } from '../context/ClassBookingContext';
import { Post, REACTION_EMOJIS, useCommunity } from '../context/CommunityContext';
import { useAuth } from '../context/AuthContext';
import { useMembership } from '../context/MembershipContext';
import { prefetchGroupChat } from '../lib/groupChatCache';
import { useHomeScreenGuideBlockingTour } from '../lib/homeScreenGuideGate';
import { useCanModerate, useDisplayName, useProfile } from '../context/ProfileContext';
import { useScheduledContent } from '../context/ScheduledContentContext';
import { useStories } from '../context/StoriesContext';
import { useTour } from '../context/TourContext';
import { splitResultsLine } from '../context/WorkoutLogContext';
import {
  dateForWeekdayKey,
  getUpcomingDays,
  getWeekFromMonday,
  isDayWodUnlocked,
  isSameDay,
  weekdayKeyForDate,
  WeekdayKey,
  WEEKDAY_KEYS,
} from '../data/content';
import { showAlert } from '../lib/alert';
import { useClassBooking } from '../lib/useClassBooking';
import { openMemberships } from '../lib/membershipsModal';
import { consumePilatesBookingIntent, hasPilatesBookingIntent } from '../lib/pilatesDeepLink';
import { isCowDayFor, releasedWeekMonday } from '../lib/weekendContent';
import { closeCommunityDay, openCommunityDay, useCommunityOpenDay } from '../lib/weekDayDetail';
import { useIsDesktop } from '../lib/responsive';
import { colors, fonts } from '../theme';

const BOOKING_DAYS_AHEAD = 21;

function ComposerBar({ onOpen }: { onOpen: () => void }) {
  const displayName = useDisplayName();
  const { photoUri } = useProfile();
  const { registerTarget } = useTour();
  const isDesktop = useIsDesktop();
  return (
    <AppPressable
      ref={registerTarget('composer-bar')}
      style={[styles.composerBar, isDesktop && styles.composerBarDesktop]}
      onPress={onOpen}
      testID="composer-bar"
    >
      <Avatar name={displayName} uri={photoUri} size={isDesktop ? 44 : 36} />
      <View style={styles.composerField}>
        <Text style={[styles.composerPlaceholder, isDesktop && styles.composerPlaceholderDesktop]}>
          LOG IT. POST IT.
        </Text>
        <Ionicons name="add-circle" size={isDesktop ? 26 : 22} color={colors.gold} />
      </View>
    </AppPressable>
  );
}

// POLISH ROUND 2, item 1 -- the feed's own box for a post's attached photo
// or video, sized to about half the card's own content width rather than
// the old fixed 56x56 square crop, and sized by the real photo's own
// decoded aspect ratio rather than cropped to fit a box. Same "measure,
// never guess" technique MediaAttachmentPicker.tsx already established
// (Round 44/79) for exactly this shape of problem -- a plain window.Image()
// probe on web (react-native-web's own onLoad forwards a browser Event
// whose `target` goes stale one microtask after decode, confirmed directly
// in that round), Image.getSize() on native, falling back to a sensible
// default ratio if it never resolves so the box is never blank. A video
// used a fixed 16:9 placeholder box with only a plain camera icon, no real
// thumbnail at all, confirmed since Round 81 -- community_posts carries no
// media_width/media_height the way group_chat_messages does, and no
// migration this round means there is still nowhere new to store either.
// CHECKPOINT 8 TUNE UP 10, item 2 fixes this: VideoThumbnailBox renders the
// real, already-posted video file itself inline, muted and never played,
// sized by its own real decoded aspect ratio the instant it's known, with
// a play button already on top -- see that component's own comment for why
// this needs no CORS header and no migration either.
const FEED_MEDIA_WIDTH_FRACTION = 0.5;
const FEED_MEDIA_DEFAULT_RATIO = 4 / 3;
const FEED_MEDIA_MAX_HEIGHT = 240;

function FeedMediaThumbnail({
  media,
  containerWidth,
  testID,
}: {
  media: { uri: string; type: 'image' | 'video' };
  containerWidth: number;
  testID: string;
}) {
  const [naturalRatio, setNaturalRatio] = useState<number | null>(null);

  useEffect(() => {
    setNaturalRatio(null);
    if (media.type !== 'image') return;
    if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof window.Image !== 'function') {
      let cancelled = false;
      Image.getSize(
        media.uri,
        (w, h) => {
          if (!cancelled && h > 0) setNaturalRatio(w / h);
        },
        () => {}
      );
      return () => {
        cancelled = true;
      };
    }
    let cancelled = false;
    const probe = new window.Image();
    probe.onload = () => {
      if (cancelled) return;
      const { naturalWidth: w, naturalHeight: h } = probe;
      if (w && h) setNaturalRatio(w / h);
    };
    probe.src = media.uri;
    return () => {
      cancelled = true;
    };
  }, [media.uri, media.type]);

  // Nothing measured yet (containerWidth itself still 0, before the card's
  // own onLayout has ever fired) -- rather than render at a 0-width box for
  // one frame, fall back to the same default-ratio-at-some-width shape
  // MediaAttachmentPicker.tsx uses, just keyed off a flat value instead of
  // the screen's own width, since this box is already deliberately small.
  const width = containerWidth > 0 ? containerWidth * FEED_MEDIA_WIDTH_FRACTION : 160;

  if (media.type === 'video') {
    // Deliberately not reusing feedMediaWrap here -- its own
    // backgroundColor: colors.background would win over
    // VideoThumbnailBox's own colors.greenDeep fallback fill, since style
    // is merged last. Only the shared marginTop carries over; the
    // component's own borderRadius/overflow props cover the rest.
    return (
      <VideoThumbnailBox
        uri={media.uri}
        width={width}
        maxHeight={FEED_MEDIA_MAX_HEIGHT}
        borderRadius={8}
        playIconSize={28}
        testID={testID}
        style={styles.feedMediaMargin}
      />
    );
  }

  const ratio = naturalRatio ?? FEED_MEDIA_DEFAULT_RATIO;
  return (
    <View style={[styles.feedMediaWrap, { width, aspectRatio: ratio, maxHeight: FEED_MEDIA_MAX_HEIGHT }]} testID={testID}>
      <LoadingImage uri={media.uri} resizeMode="contain" style={styles.feedMediaImage} testID={`${testID}-image`} />
    </View>
  );
}

function CategoryTag({ category }: { category: string }) {
  return (
    <View style={styles.categoryTag}>
      <Text style={styles.categoryTagText}>{category.toUpperCase()}</Text>
    </View>
  );
}

function PostCard({
  post,
  canInteract,
  onEdit,
  onOpenDetail,
}: {
  post: Post;
  canInteract: boolean;
  onEdit: (post: Post) => void;
  onOpenDetail: (post: Post) => void;
}) {
  const { addReaction, togglePin, deletePost, markRead } = useCommunity();
  const isAdmin = useCanModerate();
  const displayName = useDisplayName();
  const { photoUri } = useProfile();
  const isDesktop = useIsDesktop();

  const isOwn = post.author === displayName;
  // POLISH ROUND 2, item 1 -- measured once the card's own inner content
  // area has actually laid out, from a plain, padding-free wrapper (never
  // the card's own padded box directly, which would include that padding
  // in the measurement) -- see FeedMediaThumbnail above.
  const [cardWidth, setCardWidth] = useState(0);

  const interactionBlockedNudge = () =>
    showAlert('Join to Participate', 'Sign up to like, comment, and post in the community.');

  const openDetail = () => {
    markRead(post.id);
    onOpenDetail(post);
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

      <View style={{ width: '100%' }} onLayout={(e) => setCardWidth(e.nativeEvent.layout.width)}>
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
                <MentionText text={post.meta.notes} />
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
            <Text style={[styles.postText, isDesktop && styles.postTextDesktop]} numberOfLines={3}>
              {post.isWeeklyRelease ? renderWeeklyReleaseBody(post.text) : <MentionText text={post.text} />}
            </Text>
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
                canInteract ? addReaction(post.id, emoji) : interactionBlockedNudge();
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

      <View style={styles.postFooter}>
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
}

function ClosedCommunityNotice() {
  return (
    <View style={styles.closedCard}>
      <Ionicons name="lock-closed" size={28} color={colors.textMuted} />
      <Text style={styles.closedTitle}>COMMUNITY NOT INCLUDED</Text>
      <Text style={styles.closedSubtext}>
        Drop-In classes cover booking only. Add a class package or go Unlimited for full community access.
      </Text>
      <AppPressable style={styles.closedButton} onPress={() => openMemberships('all')}>
        <Text style={styles.closedButtonText}>SEE PLANS</Text>
      </AppPressable>
    </View>
  );
}

function CommunityFeed({
  onOpenComposer,
  onEditPost,
  onOpenDetail,
  communityAccess,
}: {
  onOpenComposer: () => void;
  onEditPost: (post: Post) => void;
  onOpenDetail: (post: Post) => void;
  communityAccess: 'full';
}) {
  const { posts, error, loading } = useCommunity();
  const { registerTarget } = useTour();
  const canInteract = communityAccess === 'full';
  // CHECKPOINT 8 TUNE UP 5, item 1 -- an empty community board used to
  // render nothing at all here, which read as a frozen or broken screen on
  // a fresh account (every real account right after the clean slate).
  // Gated on `!loading` so a genuinely empty board still shows this message,
  // but a board that's merely still fetching its first page never flashes
  // it first -- the same "don't show empty before you know it's empty"
  // guard every other list-style empty state in this app already follows.
  const showEmptyState = !error && !loading && posts.length === 0;
  return (
    <View>
      <ComposerBar onOpen={onOpenComposer} />
      {/* The limited tour variant's own stop 4 ("THE COMMUNITY") spotlights
          the feed itself, not the composer above it -- a dedicated wrapper
          around just the posts, same registerTarget pattern as every other
          tour anchor in this app. */}
      <View ref={registerTarget('posts-feed')} testID="posts-feed">
        {error ? (
          <BackendErrorNotice message={error} />
        ) : showEmptyState ? (
          <View style={styles.emptyFeed} testID="community-feed-empty-state">
            <Text style={styles.emptyFeedText}>No posts yet. Be the first to share something.</Text>
          </View>
        ) : (
          posts.map((post) => (
            <PostCard key={post.id} post={post} canInteract={canInteract} onEdit={onEditPost} onOpenDetail={onOpenDetail} />
          ))
        )}
      </View>
    </View>
  );
}

export default function CommunityScreen() {
  const [composerOpen, setComposerOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<Post | null>(null);
  // Store just the id and re-derive the post from live context state each
  // render — holding the Post object itself would freeze the detail view on
  // a stale snapshot the moment a comment/like/reaction updates it in context.
  const [detailPostId, setDetailPostId] = useState<string | null>(null);
  const { posts, refetch: refetchPosts } = useCommunity();
  const detailPost = detailPostId ? posts.find((p) => p.id === detailPostId) ?? null : null;
  const {
    tier,
    wodAccessLevel,
    communityAccess,
    hasActivePack,
    isAdmin: isAdminTier,
    fullContentAccess,
    stateLoading: membershipLoading,
    stateRefetching: membershipRefetching,
  } = useMembership();
  const { howTrain, loading: profileLoading, refetching: profileRefetching } = useProfile();
  const { activeStories, refetch: refetchStories } = useStories();
  const isAdmin = useCanModerate();
  const tour = useTour();
  const {
    hasBookedDropInBefore,
    sessions,
    loading: sessionsLoading,
    refetch: refetchClassBooking,
  } = useClassBookingData();
  // Online members train on their own, so the in-person class sign-up card
  // and schedule strip aren't the front door for them the way they are for
  // Boathouse locals — UNLESS they've layered in-person booking on top of
  // their online plan (an active 10 Class Pack, or they've paid for a drop
  // in before — a class pack/drop-in is always an ADDITION, never a
  // competing plan, so it must show through regardless of what `howTrain`
  // says). Everyone else (Boathouse members, guests, and anyone who hasn't
  // answered yet) keeps today's booking-first layout either way.
  // Deliberately derived from the member's profile/pack/booking-history
  // alone, not from `days[selectedIndex]` or any other per-day state — this
  // must never flip depending on which date happens to be selected.
  //
  // While the profile is still loading, `howTrain` reads as null (the same
  // shape as "no answer on file"), which this same rule maps to the
  // Boathouse-style layout — exactly wrong for a real online member on
  // every cold load, for the whole real network round trip to Supabase. A
  // mocked profile response resolves same-tick, so this window never shows
  // up in a simulated test; it only exists once a real network delay is in
  // the picture. See profileLoading below, which is what actually closes it.
  const showClassCard = isAdminTier || howTrain !== 'online' || hasActivePack || hasBookedDropInBefore;

  // ONLINE MEMBER JOURNEY ROUND: THIS WEEK CARD. An online tier (online
  // monthly, online annual, Founding 50, online trial, or online free)
  // gets the new THIS WEEK card in place of the class sign-up card.
  // in_person_unlimited/ten_pack/drop_in and a Boathouse guest with no plan
  // at all are deliberately excluded -- `tier` is a single enum value, so
  // this list can never overlap with in_person_unlimited.
  //
  // FIX ROUND, owner decision, final: the PLAN alone decides for trial/
  // online_paid/founding_50 -- these tiers only ever come from a real
  // Stripe-paid online plan, so an account that holds one gets THIS WEEK
  // card regardless of `howTrain` (a paying online member who's also
  // dropped into the Boathouse in person, a stacked-plan scenario, still
  // sees it -- rule 5's own "admin sees both" extends to any plan that
  // genuinely stacks). online_free is the one tier this round's own brief
  // keeps the howTrain distinction for, and for the reason the brief
  // itself gives: that single enum value is shared by a genuine online
  // free member AND a Boathouse guest with no plan at all (who came in
  // through BOOK YOUR CLASS and never chose one) -- `tier` alone can't
  // tell them apart, so howTrain === 'online' is still the one signal that
  // does. The one place this can still diverge is Doc's own admin
  // dev-preview toggle (setDevTier), which flips `tier` alone and never
  // touches her real howTrain -- previewing online_free while her own
  // profile's howTrain isn't 'online' shows the class card instead, a
  // narrow, low-stakes dev-tooling gap reported here rather than papered
  // over with a second, parallel simulation of howTrain. Admin always sees
  // both cards regardless (isAdminTier, rule 5) -- that's the real 'admin'
  // tier itself, never conditioned on howTrain at all.
  const isOnlineTier =
    tier === 'trial' ||
    tier === 'online_paid' ||
    tier === 'founding_50' ||
    (tier === 'online_free' && howTrain === 'online');
  const showThisWeekCard = isAdminTier || isOnlineTier;
  // Hide the collapsible DOC'S WORKOUT OF THE DAY bar for every member who
  // sees THIS WEEK card (stacked members and admin included) -- it would
  // otherwise duplicate exactly what the new card already shows for
  // today's own day. Members who only ever see the class sign-up card keep
  // the bar exactly as it was.
  const hideWodBar = showThisWeekCard;

  // First-open spotlight tour: fires once per install. tour.start() is the
  // tour's single gated entry point (see TourContext) — it already refuses
  // to activate while a checkout redirect/return is pending or the persisted
  // completed flag is set, so this call site only needs to add the one
  // condition that's specific to it: don't even attempt it while this
  // screen isn't actually the focused tab (Community is always the initial
  // tab, so this is normally already true the instant this effect runs, but
  // asking explicitly keeps the "user is on the Community tab" rule from
  // rule 1 real rather than assumed).
  const isFocused = useIsFocused();
  // PERFORMANCE ROUND, requirement 6's second trigger ("or the Community
  // tab is shown") — App.tsx's own MainApp effect already fires once on
  // sign-in; this fires every time this tab regains focus too, which also
  // covers a member coming BACK to Community after time away elsewhere in
  // the app, not just the very first mount. prefetchGroupChat's own
  // in-flight dedupe (groupChatCache.ts) means this is never a second,
  // wasted network round trip on top of App.tsx's call.
  const { user: groupChatPrefetchUser } = useAuth();
  useEffect(() => {
    if (isFocused && fullContentAccess && groupChatPrefetchUser) prefetchGroupChat(groupChatPrefetchUser.id);
  }, [isFocused, fullContentAccess, groupChatPrefetchUser]);
  const tourStarted = useRef(false);
  // Deliberately gated on member state being settled, not just focus — a
  // background refetch (tab refocus, token refresh) racing this screen's
  // mount must not consume the one attempt. Waiting here (rather than
  // relying solely on tour.start()'s own internal settled check) means a
  // refetch in flight at mount time just delays this effect until it
  // resolves, instead of silently losing the only chance to show the tour
  // this mount — see TourContext.start() for the matching defense-in-depth
  // check.
  const memberStateSettled = !membershipLoading && !membershipRefetching && !profileLoading && !profileRefetching;
  // CHECKPOINT 2: the Add To Home Screen guide's own real first-sign-in
  // appearance, see homeScreenGuideGate.ts -- a THIRD thing this one
  // attempt waits on, same discipline as memberStateSettled: while it's
  // true, the ref below is never set, so the one real attempt isn't
  // consumed yet. The moment the guide resolves (I DID IT / REMIND ME
  // LATER), this flips false, this effect's own dependency change re-runs
  // it, and tour.start() finally gets its real first try.
  const blockedByHomeScreenGuide = useHomeScreenGuideBlockingTour();
  useEffect(() => {
    if (tourStarted.current) return;
    if (!isFocused) return;
    if (!memberStateSettled) return;
    if (blockedByHomeScreenGuide) return;
    tourStarted.current = true;
    tour.start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFocused, memberStateSettled, blockedByHomeScreenGuide]);

  // The shareable DOWNBEACH PILATES deep link (`?book=pilates`, see
  // pilatesDeepLink.ts) — "open the app directly to this class," for
  // Instagram promotion. Fires once a signed-in member genuinely lands
  // here with real session data loaded (never while membership/sessions
  // are still resolving, same "settled" discipline as the tour effect
  // above), finds the soonest upcoming Pilates session, and opens its real
  // booking flow exactly as if the member had tapped it on the schedule —
  // "their path is email signup, pay $20, booked."
  const pilatesIntentHandled = useRef(false);
  const { handleSignUp } = useClassBooking();
  useEffect(() => {
    if (pilatesIntentHandled.current) return;
    if (!isFocused || !memberStateSettled || sessionsLoading) return;
    if (!hasPilatesBookingIntent()) return;
    const pilatesSession = sessions
      .filter((s) => s.isGuestClass)
      .sort((a, b) => a.startAt - b.startAt)[0];
    if (!pilatesSession) return;
    pilatesIntentHandled.current = true;
    consumePilatesBookingIntent();
    // CHECKPOINT 8 TUNE UP 5, item 4 -- this label is built from the real
    // Pilates session timestamp, so it has to read in New Jersey time
    // regardless of the member's own phone, the same discipline every
    // other class time in the app already follows.
    const dateObj = new Date(pilatesSession.startAt);
    const label = `${pilatesSession.className} · ${dateObj.toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'long' })} · ${dateObj.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hour12: true })}`;
    handleSignUp(pilatesSession, label);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFocused, memberStateSettled, sessionsLoading, sessions]);

  const days = useMemo(() => getUpcomingDays(BOOKING_DAYS_AHEAD), []);
  const todayIndex = days.findIndex((d) => d.isToday);
  const [selectedIndex, setSelectedIndex] = useState(Math.max(todayIndex, 0));

  // Lets the calendar-style Full Schedule view "tap a day, land here on that
  // day" the same way tapping this screen's own date strip does — it hands
  // off a target date as a nav param, which this consumes once and clears,
  // rather than a shared selectedIndex, since that state is local to this
  // screen and the schedule view lives outside this navigator entirely.
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const jumpToDate: number | undefined = route.params?.jumpToDate;
  useEffect(() => {
    if (jumpToDate == null) return;
    const target = new Date(jumpToDate);
    const index = days.findIndex((d) => isSameDay(d.date, target));
    if (index >= 0) setSelectedIndex(index);
    navigation.setParams({ jumpToDate: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpToDate]);

  const isUnlocked = (index: number) => isDayWodUnlocked(days[index], wodAccessLevel);
  const { currentWeek: scheduledCurrentWeek, refetch: refetchScheduledContent } = useScheduledContent();

  // CHECKPOINT 6 TUNE UP 2, item 2: the date strip only ever moves which
  // day is highlighted in THIS WEEK list below it -- it never opens
  // anything by itself, Wednesday/COW included (replacing CHECKPOINT 6
  // item 4's own navigate-away-to-DocsCows behavior entirely). Opening a
  // day is exclusively a THIS WEEK list row tap, handled below.
  //
  // CHECKPOINT 6 TUNE UP 3, item 1: that's still true while NOTHING is
  // open -- but once a workout or the COW IS open (communityOpenDay
  // non-null), the date strip instead swaps the open detail to match,
  // staying on the workout screen rather than getting stuck on whichever
  // day was opened first. `communityOpenDay`/`monday`/`closeCommunityDay`
  // are all declared further down this component, but that's fine here:
  // this closure is only ever invoked later, in response to a real tap,
  // by which point this render's full body (and every one of those
  // bindings) has already run.
  //
  // weekdayKeyForDate returns null for Saturday, Sunday, or any date
  // outside THIS WEEK's own Mon-Fri span (e.g. a booking-strip date from
  // a different week) -- none of those have a THIS WEEK row to swap to,
  // so item 4 applies: close back to the list, which (via the existing,
  // untouched highlightedKey computation below, now driven by the
  // setSelectedIndex call right above) highlights exactly the same way a
  // tap on the list view already would.
  //
  // Swapping to a REAL weekday key never skips the access check (item 5)
  // -- WeekDayDetail's own wodUnlocked prop (recomputed fresh for
  // whichever index is now open) and DocsCowsContent's own internal
  // cowsAccess gate are exactly "the existing gate," reused unmodified;
  // a locked day simply renders its own LockedDayCard in place instead of
  // the real workout, never a bypass.
  const handleSelectDay = (index: number) => {
    setSelectedIndex(index);
    if (!communityOpenDay) return;
    const key = weekdayKeyForDate(days[index]?.date ?? new Date(0), monday);
    if (key) openCommunityDay(key);
    else closeCommunityDay();
  };

  // THIS WEEK's own list always shows the current released week's real
  // Monday-through-Friday (plus Wednesday/COW), never the rolling 21-day
  // booking strip `days` itself is built from -- so a dedicated Mon-Fri
  // week, built the identical way DocsWodsScreen already builds its own
  // `week`, is what resolves a THIS WEEK row (highlighted or opened) to
  // the real, correctly-populated WeekDay object WeekDayDetail needs.
  // `days[selectedIndex]` can legitimately be a day that's no longer
  // reachable from `days` at all once the selected week has rolled past
  // it (e.g. the date strip's own current selection is this past
  // Tuesday, days ago) -- thisWeek, keyed on the real released Monday
  // rather than "today," still resolves it correctly either way.
  const monday = releasedWeekMonday(scheduledCurrentWeek);
  const mondayTime = monday.getTime();
  const thisWeek = useMemo(() => getWeekFromMonday(monday), [mondayTime]);

  // Which of THIS WEEK's five rows the current date-strip selection maps
  // to, if any (a Saturday/Sunday selection, or a selection from a
  // different week than the current released one, maps to nothing) --
  // ThisWeekCard falls back to highlighting today's own row on its own
  // when this is undefined.
  const highlightedKey = weekdayKeyForDate(days[selectedIndex]?.date ?? new Date(0), monday) ?? undefined;

  const communityOpenDay = useCommunityOpenDay();
  const openIndex = communityOpenDay ? WEEKDAY_KEYS.indexOf(communityOpenDay) : -1;
  const openWeekDay = openIndex >= 0 ? thisWeek[openIndex] : null;

  const handleOpenDay = (key: WeekdayKey) => {
    const target = dateForWeekdayKey(monday, key);
    const index = days.findIndex((d) => isSameDay(d.date, target));
    if (index >= 0) setSelectedIndex(index);
    openCommunityDay(key);
  };

  // Round 69: THE WAVE FILLS THE BELL -- "a real refetch of what the
  // Community screen already shows, through the contexts' existing
  // refetch mechanisms only." Deliberately excludes membership/profile
  // refetches (those are account-state, not feed content, and already
  // refresh themselves on their own schedule elsewhere) -- a judgment
  // call reported in this round's own PR rather than silently decided.
  const handleRefresh = useCallback(async () => {
    await Promise.all([
      refetchPosts(),
      refetchStories(),
      refetchClassBooking(),
      Promise.resolve(refetchScheduledContent()),
    ]);
  }, [refetchPosts, refetchStories, refetchClassBooking, refetchScheduledContent]);

  const openComposer = () => {
    setEditingPost(null);
    setComposerOpen(true);
  };
  const openEditor = (post: Post) => {
    setEditingPost(post);
    setComposerOpen(true);
  };

  return (
    <CommunityPullToRefresh onRefresh={handleRefresh}>
      <AnnouncementBanner />
      <StatusBanner />
      <DateStrip
        week={days}
        selectedIndex={selectedIndex}
        onSelect={handleSelectDay}
        isUnlocked={isUnlocked}
        isCompleted={() => false}
        isCowDayAt={(index) => isCowDayFor(days[index], scheduledCurrentWeek)}
        scrollable
        leading={activeStories.length > 0 || isAdmin ? <StoryRow compact isAdmin={isAdmin} /> : undefined}
      />
      {profileLoading ? (
        // Same quiet treatment as every other "still loading" screen in
        // this app (Profile, Member Manager): the chrome above stays put,
        // the content that depends on the not-yet-known answer just isn't
        // there yet — never a spinner, and never a guess at which layout
        // to show that might have to be swapped out a moment later.
        <View testID="community-day-panel-loading" />
      ) : (
        <>
          {/*
            CHECKPOINT 6 TUNE UP 2: THIS WEEK's own list only ever
            highlights a row -- opening one (a WOD day or
            Wednesday/COW alike) swaps the list for the real content
            right here, in place, via WeekDayDetail (see
            WeekDayDetail.tsx) -- never a tab jump. DayPanel itself is
            completely untouched below -- it still renders
            unconditionally for the in-person booking area's own sake
            (item 2a: "the booking area moves to that day, as it does
            now"), independent of whatever THIS WEEK is doing.
          */}
          {showThisWeekCard &&
            (openWeekDay ? (
              <WeekDayDetail day={openWeekDay} wodUnlocked={isDayWodUnlocked(openWeekDay, wodAccessLevel)} />
            ) : (
              <ThisWeekCard highlightedKey={highlightedKey} onOpenDay={handleOpenDay} />
            ))}
          <DayPanel
            day={days[selectedIndex]}
            wodUnlocked={isUnlocked(selectedIndex)}
            showClassCard={showClassCard}
            hideWodBar={hideWodBar}
          />
        </>
      )}

      {communityAccess === 'none' ? (
        <ClosedCommunityNotice />
      ) : (
        <>
          <CommunityFeed
            onOpenComposer={openComposer}
            onEditPost={openEditor}
            onOpenDetail={(post) => setDetailPostId(post.id)}
            communityAccess={communityAccess}
          />
          <CreatePostModal
            visible={composerOpen}
            onClose={() => {
              setComposerOpen(false);
              setEditingPost(null);
            }}
            editingPost={editingPost}
          />
          <PostDetailModal
            post={detailPost}
            onClose={() => setDetailPostId(null)}
            canInteract={communityAccess === 'full'}
          />
        </>
      )}
    </CommunityPullToRefresh>
  );
}

const styles = StyleSheet.create({
  composerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    padding: 12,
    marginBottom: 14,
  },
  composerBarDesktop: {
    padding: 16,
    marginBottom: 18,
  },
  emptyFeed: {
    paddingVertical: 28,
    paddingHorizontal: 16,
  },
  emptyFeedText: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 14,
    textAlign: 'center',
  },
  composerField: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.background,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  composerPlaceholder: {
    color: colors.textMuted,
    fontFamily: fonts.headline,
    fontSize: 16,
    letterSpacing: 0.5,
  },
  composerPlaceholderDesktop: {
    fontSize: 19,
  },
  closedCard: {
    alignItems: 'center',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    paddingVertical: 40,
    paddingHorizontal: 24,
  },
  closedTitle: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 24,
    letterSpacing: 1,
    marginTop: 12,
    textAlign: 'center',
  },
  closedSubtext: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 19,
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 20,
  },
  closedButton: {
    backgroundColor: colors.green,
    borderRadius: 10,
    paddingHorizontal: 28,
    paddingVertical: 13,
  },
  closedButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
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
  feedMediaWrap: {
    marginTop: 10,
    borderRadius: 8,
    backgroundColor: colors.background,
    overflow: 'hidden',
  },
  feedMediaMargin: {
    marginTop: 10,
  },
  feedMediaImage: {
    width: '100%',
    height: '100%',
  },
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
    marginBottom: 8,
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

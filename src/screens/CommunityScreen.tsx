import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppPressable } from '../components/AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { AnnouncementBanner } from '../components/AnnouncementBanner';
import { Avatar } from '../components/Avatar';
import { BackendErrorNotice } from '../components/BackendErrorNotice';
import { CommunityPullToRefresh } from '../components/CommunityPullToRefresh';
import { FeedScreens, OpenedFromFeed, PostCard } from '../components/PostCard';
import { StatusBanner } from '../components/StatusBanner';
import { TodaysClasses } from '../components/TodaysClasses';
import { useClassBookingData } from '../context/ClassBookingContext';
import { Post, useCommunity, useCommunityActions } from '../context/CommunityContext';
import { useRowsToDraw, useStable } from '../lib/afterPaint';
import { useAuth } from '../context/AuthContext';
import { useMembership } from '../context/MembershipContext';
import { prefetchGroupChat } from '../lib/groupChatCache';
import { useHomeScreenGuideBlockingTour } from '../lib/homeScreenGuideGate';
import { useDisplayName, useProfile } from '../context/ProfileContext';
import { useScheduledContent } from '../context/ScheduledContentContext';
import { useStories } from '../context/StoriesContext';
import { isFirstCommunityVisit, markCommunityVisited } from '../lib/communityFirstVisit';
import { useSeesClassCard } from '../lib/useSeesClassCard';
import { useTour } from '../context/TourContext';
import { useClassBooking } from '../lib/useClassBooking';
import { openMemberships } from '../lib/membershipsModal';
import { consumePilatesBookingIntent, hasPilatesBookingIntent } from '../lib/pilatesDeepLink';
import { useIsDesktop } from '../lib/responsive';
import { colors, fonts } from '../theme';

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

const CommunityFeed = React.memo(function CommunityFeed({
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
  const { user } = useAuth();
  const [pins] = useState<'open' | 'closed'>(() => (isFirstCommunityVisit(user?.id) ? 'open' : 'closed'));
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
  const rowsToDraw = useRowsToDraw(posts.length, 6, 6);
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
          posts.slice(0, rowsToDraw).map((post) => (
            <PostCard key={post.id} post={post} canInteract={canInteract} onEdit={onEditPost} onOpenDetail={onOpenDetail} pins={pins} />
          ))
        )}
      </View>
    </View>
  );
});

// SPEED ROUND: everything that happens when this tab comes to the front. It
// draws nothing, so switching tabs no longer draws the whole screen again.
function OnCommunityFocus() {
  const {
    fullContentAccess,
    stateLoading: membershipLoading,
    stateRefetching: membershipRefetching,
  } = useMembership();
  const { loading: profileLoading, refetching: profileRefetching } = useProfile();
  const { sessions, loading: sessionsLoading } = useClassBookingData();
  const tour = useTour();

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
  useEffect(() => {
    if (isFocused) markCommunityVisited(groupChatPrefetchUser?.id);
  }, [isFocused, groupChatPrefetchUser]);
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
      .filter((s) => s.isGuestClass && !s.canceled)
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

  return null;
}

export default function CommunityScreen() {
  const feedScreens = useRef<FeedScreens>(null);
  const { refetch: refetchPosts } = useCommunityActions();
  const { communityAccess } = useMembership();
  const { loading: profileLoading } = useProfile();
  const { refetch: refetchStories } = useStories();
  const { refetch: refetchClassBooking } = useClassBookingData();
  const { refetch: refetchScheduledContent } = useScheduledContent();
  // Until the profile has loaded the answer is not known, so nothing is drawn
  // rather than the wrong layout.
  const showClassCard = useSeesClassCard();

  // Pull to refresh reloads what this screen shows. Membership and profile
  // are account state and refresh on their own elsewhere.
  const handleRefresh = useCallback(async () => {
    await Promise.all([
      refetchPosts(),
      refetchStories(),
      refetchClassBooking(),
      // Not shown here, but a pull right after Sunday's release is how the
      // new week reaches YOUR WORKOUTS on an app that was already open.
      Promise.resolve(refetchScheduledContent()),
    ]);
  }, [refetchPosts, refetchStories, refetchClassBooking, refetchScheduledContent]);

  const openComposer = useStable(() => feedScreens.current?.openComposer(null));
  const openEditor = useStable((post: Post) => feedScreens.current?.openComposer(post));
  const openPost = useStable((post: Post) => feedScreens.current?.openPost(post));

  return (
    <CommunityPullToRefresh onRefresh={handleRefresh}>
      <OnCommunityFocus />
      <AnnouncementBanner />
      <StatusBanner />
      {!profileLoading && showClassCard && <TodaysClasses />}

      {communityAccess === 'none' ? (
        <ClosedCommunityNotice />
      ) : (
        <>
          <CommunityFeed
            onOpenComposer={openComposer}
            onEditPost={openEditor}
            onOpenDetail={openPost}
            communityAccess={communityAccess}
          />
          <OpenedFromFeed ref={feedScreens} canInteract={communityAccess === 'full'} />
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
});

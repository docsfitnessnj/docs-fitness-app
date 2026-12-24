import React, { useMemo, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { FeedScreens, OpenedFromFeed, PostCard } from './PostCard';
import { Post, useCommunity } from '../context/CommunityContext';
import { useMembership } from '../context/MembershipContext';
import { useRowsToDraw, useStable } from '../lib/afterPaint';
import { isPostForWorkout } from '../lib/workoutWeek';
import { colors, fonts } from '../theme';

type Props = { dayKey: string; date: Date; name: string };

// Under an open workout: every result the crew posted for this workout this
// week, newest first, on the same cards Community uses.
export function CrewResults({ dayKey, date, name }: Props) {
  const { posts, loading, error } = useCommunity();
  const { communityAccess } = useMembership();
  const canInteract = communityAccess === 'full';
  const screens = useRef<FeedScreens>(null);
  const day = date.getTime();
  const results = useMemo(
    () =>
      posts
        .filter((post) => isPostForWorkout(post, { dayKey, date: new Date(day), name }))
        .sort((a, b) => b.createdAt - a.createdAt),
    [posts, dayKey, day, name]
  );
  // The workout is what was tapped for, so it shows first.
  const shown = useRowsToDraw(results.length, 0, 3, `${dayKey}${day}`);
  const openEditor = useStable((post: Post) => screens.current?.openComposer(post));
  const openPost = useStable((post: Post) => screens.current?.openPost(post));

  return (
    <View style={styles.wrap} testID="crew-results">
      <Text style={styles.heading}>THE CREW'S RESULTS</Text>
      {results.length > 0 ? (
        results
          .slice(0, shown)
          .map((post) => (
            <PostCard key={post.id} post={post} canInteract={canInteract} onEdit={openEditor} onOpenDetail={openPost} />
          ))
      ) : (
        <Text style={styles.quiet} testID="crew-results-empty">
          {error ?? (loading ? '' : 'Be the first to log this one.')}
        </Text>
      )}
      <OpenedFromFeed ref={screens} canInteract={canInteract} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginBottom: 8,
  },
  heading: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 22,
    letterSpacing: 0.5,
    marginBottom: 10,
  },
  quiet: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 14,
    minHeight: 20,
  },
});

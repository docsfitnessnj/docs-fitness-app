import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { StoryViewer } from './StoryViewer';
import { StoryLockedModal } from './StoryLockedModal';
import { CircularProgressRing } from './CircularProgressRing';
import { useMembership } from '../context/MembershipContext';
import { useCanModerate } from '../context/ProfileContext';
import { useStories } from '../context/StoriesContext';
import { useMediaPicker } from '../lib/useMediaPicker';
import { colors } from '../theme';

const RING_SIZE = 54;
const PHOTO_SIZE = 44;
const PLUS_SIZE = 20;
// The plus is small to look at, so its tap area is bigger than it is.
const PLUS_TAP_SIZE = 32;

// A member only has a ring to tap while there is a live story. Doc always
// has one, since it is also how a story gets posted.
export function useHasStoryRing(): boolean {
  const { activeStories } = useStories();
  const canPost = useCanModerate();
  return canPost || activeStories.length > 0;
}

// Doc's Daily Story: the app icon in a ring, gold until the member has watched
// it and gray after. Members tap it to watch. Doc taps it to watch the
// current story, or to post one when there is none, and the plus always
// posts another.
export function StoryRing() {
  const { activeStories, hasUnviewed, isViewed, posting, uploadProgress, postStory, refetch } = useStories();
  const { storiesAccess } = useMembership();
  const canPost = useCanModerate();
  const [open, setOpen] = useState<'viewer' | 'locked' | null>(null);
  const [startIndex, setStartIndex] = useState(0);
  const { pick } = useMediaPicker((media) => {
    if (media) postStory(media);
  });

  const live = activeStories.length > 0;
  if (!live && !canPost) return null;

  // Starts at the first story not watched yet, so a new one is what opens.
  // With all of them watched it starts over from the first.
  const watch = () => {
    setStartIndex(Math.max(0, activeStories.findIndex((s) => !isViewed(s.id))));
    setOpen(storiesAccess ? 'viewer' : 'locked');
    refetch();
  };

  return (
    <View>
      <Pressable
        onPress={live ? watch : pick}
        disabled={!live && posting}
        accessibilityRole="button"
        accessibilityLabel={live ? "Watch Doc's Daily Story" : 'Add a story'}
        testID={live ? 'story-ring-doc' : 'story-add-empty'}
        style={[styles.ring, live && hasUnviewed && styles.ringUnwatched]}
      >
        <View style={styles.photo}>
          <Image source={require('../../assets/brand/kettlewave-green.png')} style={styles.mark} resizeMode="contain" testID="story-ring-mark" />
        </View>
      </Pressable>
      {canPost && (
        <Pressable
          onPress={pick}
          disabled={posting}
          style={styles.plusTap}
          accessibilityRole="button"
          accessibilityLabel="Add a story"
          testID="story-add-badge"
        >
          <View style={styles.plus}>
            {posting ? (
              <CircularProgressRing
                size={PLUS_SIZE}
                strokeWidth={2}
                progress={typeof uploadProgress === 'number' ? uploadProgress : 0}
                indeterminate={typeof uploadProgress !== 'number'}
                color={colors.white}
                trackColor={colors.green}
              />
            ) : (
              <Ionicons name="add" size={14} color={colors.white} />
            )}
          </View>
        </Pressable>
      )}

      {open === 'viewer' && (
        <StoryViewer stories={activeStories} startIndex={startIndex} isAdmin={canPost} onClose={() => setOpen(null)} />
      )}
      <StoryLockedModal visible={open === 'locked'} onClose={() => setOpen(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  ring: {
    width: RING_SIZE,
    height: RING_SIZE,
    borderRadius: RING_SIZE / 2,
    borderWidth: 2.5,
    borderColor: '#C4C8C6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringUnwatched: {
    borderColor: colors.gold,
  },
  photo: {
    width: PHOTO_SIZE,
    height: PHOTO_SIZE,
    borderRadius: PHOTO_SIZE / 2,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // As big in the circle as it is on the app icon, and turned white: the file
  // itself is green ink on nothing.
  mark: {
    width: PHOTO_SIZE * 0.55,
    height: PHOTO_SIZE * 0.78,
    filter: 'brightness(0) invert(1)',
  },
  plusTap: {
    position: 'absolute',
    right: -8,
    bottom: -8,
    width: PLUS_TAP_SIZE,
    height: PLUS_TAP_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plus: {
    width: PLUS_SIZE,
    height: PLUS_SIZE,
    borderRadius: PLUS_SIZE / 2,
    backgroundColor: colors.green,
    borderWidth: 2,
    borderColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

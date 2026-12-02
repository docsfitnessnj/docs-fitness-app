import React from 'react';
import { StyleSheet, View } from 'react-native';
import { CircularProgressRing } from './CircularProgressRing';
import { colors } from '../theme';

type Props = {
  // POLISH ROUND's own two surfaces: 'light' is the off-white (#FBFBF9) +
  // brand-green ring box item 1 specifies, used everywhere media sits on
  // an ordinary light card/thumbnail/avatar -- opaque, since there's
  // nothing real to see behind it yet. 'dark' is a translucent scrim (the
  // same rgba(5,76,61,0.55) DOC'S GROUP CHAT's own pre-existing SENDING
  // overlay already used) with a white ring for contrast -- reused for
  // two different jobs that share one shape ("media still resolving, here
  // is a spinner on top of it"): the two full-bleed black viewers
  // (MediaViewer, StoryViewer), where a bright off-white flash over an
  // otherwise all-black immersive surface would read as its own "something
  // broke" moment rather than fix one; and every SENDING overlay (item 3),
  // where the member's own already-visible local preview sits underneath
  // and should stay visible, dimmed, not hidden.
  tone?: 'light' | 'dark';
  // Ring diameter -- defaults to a size that reads clearly inside a small
  // chat-bubble/thumbnail box without crowding it.
  size?: number;
  // 0-1 real upload progress; omitted (or indeterminate explicitly set)
  // spins instead of sweeping to a fraction -- the same real-progress-or-
  // honest-spin rule every upload surface in this app already follows
  // (see useGroupChat.ts, StoriesContext.tsx).
  progress?: number;
  indeterminate?: boolean;
  testID?: string;
};

// POLISH ROUND, item 1 -- the one shared "media is still loading/sending"
// visual, reused everywhere a photo, video, GIF, avatar, or story is still
// resolving: never a blank white/black/empty frame while real content is
// on its way. Built on CircularProgressRing (already shipped for Doc's
// Stories' own upload ring, Round 67) rather than a new spinner mechanism --
// "a simple green ring," per the brief, reusing the one real ring this app
// already has instead of inventing a second. No text, ever, matching the
// brief's own explicit "no text" rule -- a caller that needs to say
// "SENDING" or similar renders that itself, outside this component.
export function MediaLoadingOverlay({ tone = 'light', size = 28, progress, indeterminate, testID }: Props) {
  const isDeterminate = typeof progress === 'number' && !indeterminate;
  return (
    <View
      pointerEvents="none"
      testID={testID ?? 'media-loading-overlay'}
      style={[StyleSheet.absoluteFill, tone === 'light' ? styles.light : styles.dark]}
    >
      <CircularProgressRing
        testID={testID ? `${testID}-ring` : 'media-loading-overlay-ring'}
        size={size}
        strokeWidth={Math.max(2, Math.round(size * 0.11))}
        progress={isDeterminate ? progress : 0}
        indeterminate={!isDeterminate}
        color={tone === 'light' ? colors.green : colors.white}
        trackColor={tone === 'light' ? 'rgba(7,102,82,0.16)' : 'rgba(255,255,255,0.3)'}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  light: {
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dark: {
    backgroundColor: 'rgba(5,76,61,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});

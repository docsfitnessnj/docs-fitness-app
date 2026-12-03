import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MovementVideoPlayer } from '../movement/MovementVideoPlayer';
import { extractYoutubeId } from '../../lib/youtubeUrl';
import { colors, fonts } from '../../theme';

type Props = {
  videoUrl: string;
  title: string;
};

// FIX ROUND, item 6: Doc's real kettlewave mark -- the committed asset's
// own baked-in ink is already exactly colors.green (#076652), confirmed
// directly by sampling its pixels before relying on it, so no runtime
// tint is needed at all; this is the identical asset KettlewaveMark.tsx
// and PullToRefreshIndicator.tsx already use elsewhere in this app, never
// a drawn/generic kettlebell icon.
const KETTLEWAVE_MARK = require('../../../assets/brand/kettlewave-green.png');
const KETTLEWAVE_ASPECT_RATIO = 219 / 311;
const MARK_HEIGHT = 30;
const MARK_TOP_INSET = 10;
const MARK_RIGHT_INSET = 12;
// Reserves REAL vertical space at the top of the cover via `paddingTop`
// below (not just an absolute overlay) -- padding genuinely shrinks the
// box `centerStack` centers within, so the title/eyebrow/play-circle
// stack can never paint into this band regardless of how long the title
// wraps, at any phone width. The mark itself (MARK_TOP_INSET +
// MARK_HEIGHT = 40) sits comfortably inside this reserved band with an
// 8px margin to spare.
const MARK_RESERVED_TOP = 48;

// Round 39, Part 2: the COW's own video is presented as a designed cover,
// not a raw video frame, so it looks intentional every week -- a flat
// list-of-movements style thumbnail (see WorkoutVideoBreakdown.tsx, used
// for Doc's WODs) would undersell a from-scratch weekly challenge the way
// a plain button already did. Gold-on-gold gradient, deep green text --
// the hero card around this stays the app's own green, so this is the one
// place on the COWS screen that's actually gold-on-gold rather than
// gold-as-accent.
//
// Tapping anywhere plays the real video using the exact same treatment
// the app already uses elsewhere (MovementVideoPlayer -- the
// youtube-nocookie embed with load-timeout retry and an always-visible
// reload button, Round 31) -- never a second, cover-specific player.
const GOLD_GRADIENT = {
  backgroundImage: `linear-gradient(135deg, ${colors.goldBright}, ${colors.gold})`,
} as object;

export function ChallengeVideoCover({ videoUrl, title }: Props) {
  const [playing, setPlaying] = useState(false);
  if (!videoUrl) return null;
  const youtubeId = extractYoutubeId(videoUrl);

  if (playing) {
    return (
      <View style={styles.playerWrap} testID="challenge-video-playing">
        <MovementVideoPlayer video={youtubeId ? { type: 'youtube', youtubeId } : null} />
      </View>
    );
  }

  return (
    <Pressable
      style={[styles.cover, GOLD_GRADIENT]}
      onPress={() => setPlaying(true)}
      testID="challenge-video-cover"
      accessibilityLabel={`Watch the breakdown of ${title}`}
    >
      <View style={styles.centerStack}>
        <Text style={styles.eyebrow}>THIS WEEK'S COW</Text>
        <Text style={styles.title} numberOfLines={2}>
          {title.toUpperCase()}
        </Text>
        <View style={styles.playCircle}>
          <Ionicons name="play" size={24} color={colors.goldBright} />
        </View>
      </View>
      <View style={styles.tag}>
        <Text style={styles.tagText}>WATCH THE BREAKDOWN</Text>
      </View>
      <View style={styles.markWrap} pointerEvents="none">
        <Image source={KETTLEWAVE_MARK} resizeMode="contain" style={styles.mark} testID="challenge-video-cover-mark" />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  cover: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: 16,
    marginTop: 14,
    marginBottom: 14,
    paddingTop: MARK_RESERVED_TOP,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  markWrap: {
    position: 'absolute',
    top: MARK_TOP_INSET,
    right: MARK_RIGHT_INSET,
  },
  mark: {
    width: MARK_HEIGHT * KETTLEWAVE_ASPECT_RATIO,
    height: MARK_HEIGHT,
  },
  playerWrap: {
    marginTop: 14,
    marginBottom: 14,
  },
  centerStack: {
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  eyebrow: {
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 2,
    marginBottom: 6,
  },
  title: {
    color: colors.greenDeep,
    fontFamily: fonts.headline,
    fontSize: 32,
    letterSpacing: 0.5,
    textAlign: 'center',
    marginBottom: 14,
  },
  playCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.greenDeep,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tag: {
    position: 'absolute',
    left: 12,
    bottom: 12,
    backgroundColor: colors.greenDeep,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  tagText: {
    color: colors.white,
    fontFamily: fonts.labelSemiBold,
    fontSize: 10,
    letterSpacing: 0.8,
  },
});

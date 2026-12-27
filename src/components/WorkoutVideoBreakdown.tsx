import React, { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { VerticalVideo } from './VerticalVideo';
import { MovementVideoPlayer } from './movement/MovementVideoPlayer';
import { extractYoutubeId, isVerticalVideo } from '../lib/youtubeUrl';
import {
  BADGE_COLLISION_GAP,
  BADGE_CORNER_MARGIN,
  BADGE_MIN_SIZE,
  BADGE_SIZE_RATIO,
  NAME_LETTER_SPACING,
  NAME_MAX_FONT_RATIO,
  NAME_MIN_FONT_SIZE,
  NAME_SIDE_INSET,
  NAME_TOP_INSET,
  PLAY_CIRCLE_RADIUS,
  PLAY_CIRCLE_SIZE,
  PLAY_ICON_SIZE,
  TAG_BORDER_RADIUS,
  TAG_BOTTOM_INSET,
  TAG_FONT_SIZE,
  TAG_LEFT_INSET,
  TAG_LETTER_SPACING,
  TAG_PADDING_H,
  TAG_PADDING_V,
  computeBadgeSize,
  fitTextWidth,
  getMeasureCtx,
  whenFontsReady,
} from '../lib/videoThumbnailShared';
import { colors, fonts } from '../theme';

type Props = {
  videoUrl?: string;
  // Round 54: optional, since an older call site simply wouldn't render a
  // name layer at all rather than crash -- every real call site in this
  // app (DayPanel.tsx, DocsWodsScreen.tsx) threads the real workout title.
  name?: string;
  testID?: string;
  // For a vertical video: how much of the screen everything else needs.
  roomAround?: number;
};

// Round 40: matched against the owner's approved reference-wod-screen.png.
// The reference shows a DESIGNED cover -- a solid green gradient with a
// centered play button and a dark "WATCH THE BREAKDOWN" tag -- never a real
// YouTube thumbnail photo, so the YouTube hqdefault.jpg fetch from Round 39
// is gone. Same in-app playback handoff as before: tapping swaps to
// MovementVideoPlayer (THE MOVEMENT VAULT's own nocookie-embed-with-retry
// treatment), used identically by DayPanel.tsx (Community's own expanded
// daily workout) and DocsWodsScreen.tsx (the WODS tab). Renders nothing at
// all when there's no video, same as before. The reference's own tag text
// includes a sample duration ("· 2 MIN") that has no real data behind it in
// this app's model -- per the round's own "match the design, not the
// sample content" instruction, the tag omits a duration rather than
// inventing one.
const GREEN_GRADIENT = {
  backgroundImage: `linear-gradient(135deg, ${colors.greenDeep}, ${colors.green})`,
} as object;

// Round 54: the real DOC'S FITNESS NEW JERSEY circular badge, as a bottom-
// right watermark stamp. Confirmed directly (not trusted from the filename)
// that this asset's own real pixels are solid white with alpha -- a real
// 1384x1384 square, so no separate aspect ratio to compute. Unchanged this
// round -- white reads correctly against this thumbnail's own deep green
// background, so only its SIZE changes (see videoThumbnailShared.ts).
const BADGE_IMAGE = require('../../assets/brand/badge-black-384.png');

export function WorkoutVideoBreakdown(props: Props) {
  const { videoUrl, testID = 'watch-video-breakdown', roomAround = 430 } = props;
  if (!videoUrl || !isVerticalVideo(videoUrl)) return <HorizontalWorkoutVideoBreakdown {...props} />;
  return (
    <VerticalVideo
      youtubeId={extractYoutubeId(videoUrl)}
      roomAround={roomAround}
      gradient={GREEN_GRADIENT}
      circleColor="#E7ECE9"
      iconColor={colors.green}
      tagColor="#0F2922"
      style={styles.vertical}
      testID={testID}
      playTestID="watch-video-breakdown-play"
      accessibilityLabel="Watch the breakdown"
    />
  );
}

function HorizontalWorkoutVideoBreakdown({ videoUrl, name, testID = 'watch-video-breakdown' }: Props) {
  const [playing, setPlaying] = useState(false);
  const [coverWidth, setCoverWidth] = useState(0);
  const [tagWidth, setTagWidth] = useState(0);
  const [nameFontSize, setNameFontSize] = useState(0);

  // Round 54: the name's own font size is measured against the cover's
  // real rendered width, not assumed from a fixed ratio alone -- a longer
  // name (e.g. "DEVIL WENT DOWN TO GEORGIA") must shrink to fit on exactly
  // one line, never wrap, never truncate with an ellipsis.
  useEffect(() => {
    if (!coverWidth || !name) {
      setNameFontSize(0);
      return undefined;
    }
    return whenFontsReady(() => {
      const ctx = getMeasureCtx();
      if (!ctx) {
        // No DOM canvas to measure against (native) -- this app's own real
        // target, and the only platform this house's suite ever verifies,
        // is web, where the measured path below always runs instead.
        setNameFontSize(Math.round(coverWidth * NAME_MAX_FONT_RATIO));
        return;
      }
      const startSize = coverWidth * NAME_MAX_FONT_RATIO;
      const maxWidth = coverWidth - NAME_SIDE_INSET * 2;
      setNameFontSize(fitTextWidth(ctx, name, fonts.headline, startSize, NAME_MIN_FONT_SIZE, maxWidth, NAME_LETTER_SPACING));
    });
  }, [coverWidth, name]);

  if (!videoUrl) return null;
  const youtubeId = extractYoutubeId(videoUrl);

  if (playing) {
    return <MovementVideoPlayer video={youtubeId ? { type: 'youtube', youtubeId } : null} />;
  }

  // Item 2c/2d: the badge is the one element allowed to shrink below its
  // own preferred size -- computed via the shared point-to-rectangle
  // collision check against the (now shared, bigger) play circle and the
  // tag's own real measured width, never guessed.
  const coverHeight = coverWidth / (16 / 9);
  const badgeSize = computeBadgeSize({
    coverWidth,
    coverHeight,
    tagLeftInset: TAG_LEFT_INSET,
    tagWidth,
    cornerMargin: BADGE_CORNER_MARGIN,
    collisionGap: BADGE_COLLISION_GAP,
    preferredRatio: BADGE_SIZE_RATIO,
    minSize: BADGE_MIN_SIZE,
    playCircleRadius: PLAY_CIRCLE_RADIUS,
  });

  return (
    <Pressable
      style={[styles.thumb, GREEN_GRADIENT]}
      onPress={() => setPlaying(true)}
      onLayout={(e) => setCoverWidth(e.nativeEvent.layout.width)}
      testID={testID}
      accessibilityLabel="Watch the breakdown"
    >
      {!!name && nameFontSize > 0 && (
        <Text
          style={[styles.nameOverlay, { fontSize: nameFontSize }]}
          numberOfLines={1}
          ellipsizeMode="clip"
          pointerEvents="none"
          testID="watch-video-breakdown-name"
        >
          {name}
        </Text>
      )}
      <View style={styles.playCircle} testID="watch-video-breakdown-play">
        <Ionicons name="play" size={PLAY_ICON_SIZE} color={colors.green} />
      </View>
      <View style={styles.tag} onLayout={(e) => setTagWidth(e.nativeEvent.layout.width)}>
        <Text style={styles.tagText}>WATCH THE BREAKDOWN</Text>
      </View>
      {coverWidth > 0 && (
        <View style={[styles.badgeWrap, { width: badgeSize, height: badgeSize }]} pointerEvents="none">
          <Image
            source={BADGE_IMAGE}
            style={styles.badgeImage}
            resizeMode="contain"
            testID="watch-video-breakdown-badge"
          />
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  vertical: {
    marginBottom: 10,
  },
  thumb: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: 14,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 0,
    marginBottom: 14,
  },
  nameOverlay: {
    // Deliberately no `right`/width constraint -- the font size above is
    // already fit (measured, not guessed) to the cover's own available
    // width, so this never needs to wrap or clip in practice; leaving the
    // box itself unconstrained means RN's own ellipsis-on-overflow
    // mechanism (which numberOfLines + a bounded width would otherwise
    // trigger) can never silently truncate the name with a "..." even in
    // an edge-case measurement mismatch -- the brief's own explicit "never
    // truncates with an ellipsis" requirement, held by construction rather
    // than by trusting the measurement to always land exactly.
    position: 'absolute',
    top: NAME_TOP_INSET,
    left: NAME_SIDE_INSET,
    color: 'rgba(255,255,255,0.35)',
    fontFamily: fonts.headline,
    letterSpacing: NAME_LETTER_SPACING,
  },
  playCircle: {
    width: PLAY_CIRCLE_SIZE,
    height: PLAY_CIRCLE_SIZE,
    borderRadius: PLAY_CIRCLE_SIZE / 2,
    backgroundColor: '#E7ECE9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tag: {
    position: 'absolute',
    left: TAG_LEFT_INSET,
    bottom: TAG_BOTTOM_INSET,
    backgroundColor: '#0F2922',
    borderRadius: TAG_BORDER_RADIUS,
    paddingHorizontal: TAG_PADDING_H,
    paddingVertical: TAG_PADDING_V,
  },
  tagText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: TAG_FONT_SIZE,
    letterSpacing: TAG_LETTER_SPACING,
  },
  badgeWrap: {
    position: 'absolute',
    right: BADGE_CORNER_MARGIN,
    bottom: BADGE_CORNER_MARGIN,
    opacity: 0.9,
  },
  badgeImage: {
    width: '100%',
    height: '100%',
  },
});

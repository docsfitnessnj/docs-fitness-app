import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { VerticalVideo } from '../VerticalVideo';
import { MovementVideoPlayer } from '../movement/MovementVideoPlayer';
import { extractYoutubeId, isVerticalVideo } from '../../lib/youtubeUrl';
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
} from '../../lib/videoThumbnailShared';
import { colors, fonts } from '../../theme';

type Props = {
  videoUrl: string;
  title: string;
};

// COW THUMBNAIL ROUND: the same real DOC'S FITNESS NEW JERSEY circular
// badge WorkoutVideoBreakdown.tsx uses for the WOD thumbnail -- never a
// drawn/generic kettlebell icon. Which of the two source files
// (badge-black.png / badge-white.png) is loaded makes no difference here:
// Image's own `tintColor` prop recolors every non-transparent pixel to the
// given color regardless of the asset's own original ink (confirmed
// directly against react-native-web's own Image implementation -- a real
// SVG feFlood+feComposite filter using the asset's own alpha channel as a
// mask, the identical mechanical-recolor principle shareCardRender.ts's own
// getTintedKettlewave() already established for the kettlewave mark, just
// via a CSS filter instead of a canvas composite).
const BADGE_IMAGE = require('../../../assets/brand/badge-black-384.png');

// Round 39, Part 2: the COW's own video is presented as a designed cover,
// not a raw video frame, so it looks intentional every week. Gold-on-gold
// gradient -- the hero card around this stays the app's own green, so this
// is the one place on the COWS screen that's actually gold-on-gold rather
// than gold-as-accent. COW THUMBNAIL ROUND: the layout inside the cover now
// matches WorkoutVideoBreakdown.tsx's own exactly (name top-left, play
// button centered, tag bottom-left, badge bottom-right) -- only the colors
// (deep green on gold, instead of white/near-black on deep green) and the
// gradient itself stay COW-specific.
//
// Tapping anywhere plays the real video using the exact same treatment the
// app already uses elsewhere (MovementVideoPlayer -- the youtube-nocookie
// embed with load-timeout retry and an always-visible reload button,
// Round 31) -- never a second, cover-specific player.
const GOLD_GRADIENT = {
  backgroundImage: `linear-gradient(135deg, ${colors.goldBright}, ${colors.gold})`,
} as object;

export function ChallengeVideoCover(props: Props) {
  const { videoUrl, title } = props;
  if (!isVerticalVideo(videoUrl)) return <HorizontalChallengeVideoCover {...props} />;
  return (
    <VerticalVideo
      youtubeId={extractYoutubeId(videoUrl)}
      roomAround={380}
      gradient={GOLD_GRADIENT}
      circleColor={colors.greenDeep}
      iconColor={colors.goldBright}
      tagColor={colors.greenDeep}
      style={styles.playerWrap}
      testID="challenge-video-cover"
      playTestID="challenge-video-cover-play"
      playingTestID="challenge-video-playing"
      accessibilityLabel={`Watch the breakdown of ${title}`}
    />
  );
}

function HorizontalChallengeVideoCover({ videoUrl, title }: Props) {
  const [playing, setPlaying] = useState(false);
  const [coverWidth, setCoverWidth] = useState(0);
  const [tagWidth, setTagWidth] = useState(0);
  const [titleFontSize, setTitleFontSize] = useState(0);
  if (!videoUrl) return null;
  const youtubeId = extractYoutubeId(videoUrl);

  // Item 1a: the COW name's own font size is measured against the cover's
  // real rendered width, the exact same "measure, don't guess" mechanism
  // WorkoutVideoBreakdown.tsx already uses for its own name overlay -- a
  // long title (e.g. "THE DAWN VS YAWN CHRISTMAS CLASSIC CHAMPIONSHIP
  // SHOWDOWN FINALE") shrinks to fit on exactly one line, never wraps,
  // never truncates with an ellipsis.
  React.useEffect(() => {
    if (!coverWidth || !title) {
      setTitleFontSize(0);
      return undefined;
    }
    return whenFontsReady(() => {
      const ctx = getMeasureCtx();
      const upper = title.toUpperCase();
      if (!ctx) {
        setTitleFontSize(Math.round(coverWidth * NAME_MAX_FONT_RATIO));
        return;
      }
      const startSize = coverWidth * NAME_MAX_FONT_RATIO;
      const maxWidth = coverWidth - NAME_SIDE_INSET * 2;
      setTitleFontSize(fitTextWidth(ctx, upper, fonts.headline, startSize, NAME_MIN_FONT_SIZE, maxWidth, NAME_LETTER_SPACING));
    });
  }, [coverWidth, title]);

  if (playing) {
    return (
      <View style={styles.playerWrap} testID="challenge-video-playing">
        <MovementVideoPlayer video={youtubeId ? { type: 'youtube', youtubeId } : null} />
      </View>
    );
  }

  // Item 2b/2d: the badge, same shared collision math WorkoutVideoBreakdown
  // uses -- clears the tag's own real measured width and the shared, bigger
  // play circle via a real point-to-rectangle distance check.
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
      style={[styles.cover, GOLD_GRADIENT]}
      onPress={() => setPlaying(true)}
      onLayout={(e) => setCoverWidth(e.nativeEvent.layout.width)}
      testID="challenge-video-cover"
      accessibilityLabel={`Watch the breakdown of ${title}`}
    >
      {!!title && titleFontSize > 0 && (
        <Text
          style={[styles.nameOverlay, { fontSize: titleFontSize }]}
          numberOfLines={1}
          ellipsizeMode="clip"
          pointerEvents="none"
          testID="challenge-video-cover-name"
        >
          {title.toUpperCase()}
        </Text>
      )}
      <View style={styles.playCircle} testID="challenge-video-cover-play">
        <Ionicons name="play" size={PLAY_ICON_SIZE} color={colors.goldBright} />
      </View>
      <View style={styles.tag} onLayout={(e) => setTagWidth(e.nativeEvent.layout.width)}>
        <Text style={styles.tagText}>WATCH THE BREAKDOWN</Text>
      </View>
      {coverWidth > 0 && (
        <View style={[styles.badgeWrap, { width: badgeSize, height: badgeSize }]} pointerEvents="none">
          <Image
            source={BADGE_IMAGE}
            tintColor={colors.greenDeep}
            resizeMode="contain"
            style={styles.badgeImage}
            testID="challenge-video-cover-badge"
          />
        </View>
      )}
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
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  // Item 1a: the COW name, top-left, same size/position/style as the WOD
  // name -- deep green at partial opacity, the way the WOD uses a faded
  // white. Deliberately no `right`/width constraint, same reasoning as
  // WorkoutVideoBreakdown.tsx's own nameOverlay -- the font size is already
  // fit to the cover's own available width, so RN's own ellipsis-on-
  // overflow mechanism never gets a chance to truncate with a "...".
  nameOverlay: {
    position: 'absolute',
    top: NAME_TOP_INSET,
    left: NAME_SIDE_INSET,
    color: 'rgba(5,76,61,0.35)',
    fontFamily: fonts.headline,
    letterSpacing: NAME_LETTER_SPACING,
  },
  playerWrap: {
    marginTop: 14,
    marginBottom: 14,
  },
  // Item 1c: deep green circle, bright gold arrow -- unchanged colors, now
  // the same (bigger) size as the WOD's own play circle.
  playCircle: {
    width: PLAY_CIRCLE_SIZE,
    height: PLAY_CIRCLE_SIZE,
    borderRadius: PLAY_CIRCLE_SIZE / 2,
    backgroundColor: colors.greenDeep,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Item 1d: deep green tag, white text -- the WOD's own exact size, font,
  // and padding.
  tag: {
    position: 'absolute',
    left: TAG_LEFT_INSET,
    bottom: TAG_BOTTOM_INSET,
    backgroundColor: colors.greenDeep,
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

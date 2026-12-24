import React, { useEffect, useState } from 'react';
import { Image, Platform, StyleSheet, View } from 'react-native';
import { LoadingImage } from './LoadingImage';
import { VideoThumbnailBox } from './VideoThumbnailBox';
import { ViewableMedia } from '../lib/media';
import { colors } from '../theme';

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

// The feed card's own inner width, for showing a post's media at the same
// size on the POST screen: as last measured in the feed, or worked out from
// the page and card padding when no card with media has been drawn yet.
let lastCardWidth = 0;
export const feedCardWidth = (windowWidth: number) => lastCardWidth || Math.min(windowWidth, 640) - 74;
export const rememberFeedCardWidth = (width: number) => {
  lastCardWidth = width;
};

export function FeedMediaThumbnail({
  media,
  containerWidth,
  testID,
}: {
  media: ViewableMedia;
  containerWidth: number;
  testID: string;
}) {
  const [naturalRatio, setNaturalRatio] = useState<number | null>(null);

  useEffect(() => {
    setNaturalRatio(null);
    if (media.type === 'video') return;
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

const styles = StyleSheet.create({
  feedMediaWrap: {
    marginTop: 10,
    borderRadius: 8,
    backgroundColor: colors.background,
    overflow: 'hidden',
  },
  feedMediaImage: {
    width: '100%',
    height: '100%',
  },
  feedMediaMargin: {
    marginTop: 10,
  },
});

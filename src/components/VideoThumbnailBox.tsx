import React, { useEffect, useMemo, useState } from 'react';
import { DimensionValue, Platform, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MediaLoadingOverlay } from './MediaLoadingOverlay';
import { colors, fonts } from '../theme';

type Props = {
  uri: string;
  // Matches the caller's own, already-existing outer sizing convention
  // exactly -- a fixed pixel number (a chat bubble), or a percentage
  // string (a full-width card) -- never computed inside this component.
  // Height is derived purely from this width plus the video's own real
  // decoded aspect ratio via plain CSS (aspectRatio + maxHeight), the
  // identical mechanism FeedMediaThumbnail already uses for a photo, so
  // no pixel measurement of any kind is needed here.
  width: DimensionValue;
  maxHeight?: number;
  borderRadius?: number;
  playIconSize?: number;
  testID: string;
  style?: ViewStyle;
};

const DEFAULT_RATIO = 16 / 9;

// CHECKPOINT 8 TUNE UP 10, items 2 and 3 -- the one shared "a posted
// video's own first frame, with a play button over it, sized to its real
// shape" component, replacing the plain camera-icon-in-an-empty-box and
// VIDEO ATTACHED treatments this round found in the Community feed, the
// POST screen, and Message Doc's own message bubble.
//
// No migration this round, so there is nowhere to store a real captured
// thumbnail/width/height the way group chat's own send-time capture does
// (group_chat_messages carries media_width/media_height/thumbnail_url
// since Round 81 -- community_posts and doc_messages carry none of that).
// This renders the real, already-posted video FILE itself instead, muted,
// no controls, and -- deliberately -- never calling play() anywhere in
// this component: a plain cross-origin <video> element already paints its
// own current frame with zero CORS requirement of any kind, the exact
// same way a cross-origin <img> already does; only READING the pixel data
// back out (a canvas capture, which this round's own fix never does here)
// would need that. Once `loadedmetadata` fires, the video's own real
// videoWidth/videoHeight become the box's own real aspect ratio, exactly
// mirroring FeedMediaThumbnail's existing naturalRatio probe for a photo.
//
// Web only, by the same real-target reasoning this app's own other media
// probes already state plainly (MediaAttachmentPicker.tsx, Round 44/79) --
// native falls straight to the compact, clearly-labeled fallback tile
// below, same as a genuine load failure.
export function VideoThumbnailBox({ uri, width, maxHeight, borderRadius = 12, playIconSize = 40, testID, style }: Props) {
  const hostId = useMemo(() => `${testID}-video-host`, [testID]);
  const [ratio, setRatio] = useState<number | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setRatio(null);
    setReady(false);
    setFailed(false);
    if (Platform.OS !== 'web' || typeof document === 'undefined') {
      setFailed(true);
      return;
    }
    const host = document.getElementById(hostId);
    if (!host) {
      setFailed(true);
      return;
    }

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.style.width = '100%';
    video.style.height = '100%';
    video.style.objectFit = 'cover';
    video.style.display = 'block';

    let cancelled = false;
    let seekAttempted = false;

    const markReady = () => {
      if (!cancelled) setReady(true);
    };
    const onLoadedMetadata = () => {
      if (cancelled) return;
      const w = video.videoWidth;
      const h = video.videoHeight;
      if (w && h) setRatio(w / h);
    };
    const onLoadedData = () => {
      // A frame IS already visible the instant data is available for the
      // current playback position (0) -- but frame 0 of a phone-recorded
      // clip is very often black or still mid-focus-hunt, the exact same
      // reason videoThumbnail.ts's own send-time capture seeks a fraction
      // of a second in rather than trusting it. One real attempt only.
      if (cancelled || seekAttempted) return;
      seekAttempted = true;
      const target = Math.min(0.1, (video.duration || 1) / 2);
      if (Number.isFinite(target) && target > 0) {
        try {
          video.currentTime = target;
          return;
        } catch {
          // fall through to markReady below
        }
      }
      markReady();
    };
    const onSeeked = () => markReady();
    const onError = () => {
      if (!cancelled) setFailed(true);
    };

    video.addEventListener('loadedmetadata', onLoadedMetadata);
    video.addEventListener('loadeddata', onLoadedData);
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('error', onError);
    video.src = uri;
    host.appendChild(video);

    return () => {
      cancelled = true;
      video.removeEventListener('loadedmetadata', onLoadedMetadata);
      video.removeEventListener('loadeddata', onLoadedData);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
      if (video.parentNode === host) host.removeChild(video);
    };
  }, [uri, hostId]);

  if (failed) {
    return (
      <View style={[styles.fallback, { width: typeof width === 'number' ? Math.min(width, 160) : 140 }, style]} testID={testID}>
        <Ionicons name="videocam" size={20} color={colors.white} />
        <Text style={styles.fallbackLabel}>VIDEO</Text>
      </View>
    );
  }

  return (
    <View
      style={[styles.box, { width, aspectRatio: ratio ?? DEFAULT_RATIO, maxHeight, borderRadius }, style]}
      testID={testID}
    >
      <View nativeID={hostId} style={StyleSheet.absoluteFill} />
      <Ionicons name="play-circle" size={playIconSize} color={colors.white} style={styles.playIcon} />
      {/* A real, always-present fallback color shows through until the
          video element has an actual frame to paint -- the loading ring
          layers on top of that, never a blank, colorless box. */}
      {!ready && <MediaLoadingOverlay tone="dark" testID={`${testID}-loading`} />}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    overflow: 'hidden',
    backgroundColor: colors.greenDeep,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playIcon: {
    position: 'absolute',
  },
  fallback: {
    height: 90,
    borderRadius: 12,
    backgroundColor: colors.greenDeep,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  fallbackLabel: {
    color: colors.white,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    letterSpacing: 1,
  },
});

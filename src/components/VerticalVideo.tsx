import React, { useEffect, useMemo, useState } from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MovementVideoPlayer } from './movement/MovementVideoPlayer';
import { VerticalVideoViewer } from './VerticalVideoViewer';
import { PLAY_CIRCLE_SIZE, PLAY_ICON_SIZE } from '../lib/videoThumbnailShared';
import { colors, fonts } from '../theme';

const MAX_SCREEN_SHARE = 0.6;

// The notch and the home bar, which are 0 in a browser tab.
const safeEdges = () =>
  ['--real-safe-top', '--real-safe-bottom'].reduce((sum, name) => sum + (parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0), 0);

// 9:16, centered, never wider than the box it sits in. The height is only
// read again when the width changes, so the keyboard cannot shrink a video
// that is playing.
function useVerticalFrame(roomAround: number): ViewStyle {
  const { width, height } = useWindowDimensions();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const tall = useMemo(() => {
    if (Platform.OS !== 'web') return Math.min(height * MAX_SCREEN_SHARE, height - roomAround);
    return Math.min(window.innerHeight * MAX_SCREEN_SHARE, window.innerHeight - safeEdges() - roomAround);
  }, [width, roomAround]);
  return { width: Math.max(120, Math.floor((tall * 9) / 16)), maxWidth: '100%', aspectRatio: 9 / 16, alignSelf: 'center' };
}

// YouTube keeps a vertical picture for most Shorts. Where it has none it
// answers with a small wide gray one, so the shape is what tells them apart.
// The regular picture has the video standing in its middle, and filling the
// frame with it crops the bars off.
function useVerticalCover(youtubeId: string | null): string | null {
  const [cover, setCover] = useState<string | null>(null);
  useEffect(() => {
    setCover(null);
    if (!youtubeId || Platform.OS !== 'web') return undefined;
    let live = true;
    const load = (name: string, onMissing?: () => void) => {
      const uri = `https://i.ytimg.com/vi/${youtubeId}/${name}.jpg`;
      const picture = new window.Image();
      picture.onload = () => {
        if (!live) return;
        if (onMissing && picture.naturalHeight <= picture.naturalWidth) onMissing();
        else setCover(uri);
      };
      picture.onerror = () => {
        if (live) onMissing?.();
      };
      picture.src = uri;
    };
    load('oardefault', () => load('hqdefault'));
    return () => {
      live = false;
    };
  }, [youtubeId]);
  return cover;
}

type Props = {
  youtubeId: string | null;
  // What has to stay on screen with the video: everything above it, the
  // format line and first moves below it, and the tabs.
  roomAround: number;
  // Behind the picture until it loads, and instead of it if it never does.
  gradient: object;
  circleColor: string;
  iconColor: string;
  tagColor: string;
  style?: ViewStyle;
  testID: string;
  playTestID: string;
  playingTestID?: string;
  accessibilityLabel: string;
};

// The cover and the player for a workout video from a Shorts link.
export function VerticalVideo({ youtubeId, roomAround, gradient, circleColor, iconColor, tagColor, style, testID, playTestID, playingTestID, accessibilityLabel }: Props) {
  const [playing, setPlaying] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const frame = useVerticalFrame(roomAround);
  const circle = Math.min(PLAY_CIRCLE_SIZE, Math.round((frame.width as number) * 0.4));
  const cover = useVerticalCover(youtubeId);

  // Fills the frame, so the expand button can sit over its corner.
  const fill: ViewStyle = { width: '100%', aspectRatio: 9 / 16 };

  return (
    <View style={style} testID={playing ? playingTestID : undefined}>
      <View style={frame}>
        {playing ? (
          // Only one player at a time, or both would be heard.
          expanded ? <View style={[styles.cover, fill, styles.away]} /> : <MovementVideoPlayer video={youtubeId ? { type: 'youtube', youtubeId } : null} frame={fill} />
        ) : (
          <Pressable style={[styles.cover, fill, gradient]} onPress={() => setPlaying(true)} testID={testID} accessibilityLabel={accessibilityLabel}>
            {!!cover && <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} resizeMode="cover" testID="vertical-video-picture" />}
            <View style={[styles.playCircle, { width: circle, height: circle, borderRadius: circle / 2, backgroundColor: circleColor }]} testID={playTestID}>
              <Ionicons name="play" size={Math.round((PLAY_ICON_SIZE * circle) / PLAY_CIRCLE_SIZE)} color={iconColor} />
            </View>
            <View style={[styles.tag, { backgroundColor: tagColor }]}>
              <Text style={styles.tagText}>WATCH THE BREAKDOWN</Text>
            </View>
          </Pressable>
        )}
        {!!youtubeId && Platform.OS === 'web' && (
          <Pressable style={styles.expand} onPress={() => setExpanded(true)} testID="vertical-video-expand" accessibilityLabel="Expand video">
            <View style={styles.expandCircle}>
              <Ionicons name="expand" size={16} color={colors.white} />
            </View>
          </Pressable>
        )}
      </View>
      {expanded && !!youtubeId && <VerticalVideoViewer youtubeId={youtubeId} onClose={() => setExpanded(false)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  cover: {
    borderRadius: 14,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  away: {
    backgroundColor: '#000',
  },
  // Left, because the player's reload button is on the right. The circle
  // matches that one; the space around it is there for a thumb.
  expand: {
    position: 'absolute',
    top: 0,
    left: 0,
    padding: 8,
    paddingRight: 12,
    paddingBottom: 12,
  },
  expandCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playCircle: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  tag: {
    position: 'absolute',
    bottom: 10,
    maxWidth: '88%',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  tagText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.6,
    textAlign: 'center',
  },
});

import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MovementVideoPlayer } from './movement/MovementVideoPlayer';
import { ViewportFixedOverlay } from './ViewportFixedOverlay';
import { colors } from '../theme';

type Props = {
  youtubeId: string;
  onClose: () => void;
};

// A Shorts video as tall as the whole window. The safe edges come from the
// #video-viewer rules in public/index.html, and the frame is sized to what
// they leave, measured, so it follows a window being resized.
export function VerticalVideoViewer({ youtubeId, onClose }: Props) {
  const [room, setRoom] = useState<{ width: number; height: number } | null>(null);
  const width = room && Math.floor(Math.min(room.width, (room.height * 9) / 16));

  return (
    <ViewportFixedOverlay visible onRequestClose={onClose}>
      <View style={styles.screen} nativeID="video-viewer-safe-area" testID="video-viewer">
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} testID="video-viewer-backdrop" accessibilityLabel="Close video" />
        <View
          style={styles.room}
          pointerEvents="box-none"
          onLayout={(e) => setRoom({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
        >
          {!!width && (
            <View style={{ width }} testID="video-viewer-frame">
              <MovementVideoPlayer video={{ type: 'youtube', youtubeId }} frame={styles.frame} autoPlay reloadOnLeft />
            </View>
          )}
        </View>
        <Pressable style={styles.close} onPress={onClose} nativeID="video-viewer-close" testID="video-viewer-close" accessibilityLabel="Close video">
          <Ionicons name="close" size={26} color={colors.white} />
        </Pressable>
      </View>
    </ViewportFixedOverlay>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.94)',
  },
  room: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  frame: {
    aspectRatio: 9 / 16,
  },
  // The reload button moves to the left in here, so nothing sits under this.
  close: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
});

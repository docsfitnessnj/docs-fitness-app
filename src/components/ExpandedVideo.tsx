import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MovementVideoPlayer } from './movement/MovementVideoPlayer';
import { ViewportFixedOverlay } from './ViewportFixedOverlay';
import { colors } from '../theme';

type Props = { youtubeId: string; onClose: () => void };

// A vertical workout video as big as the window allows: 9:16, full height,
// never wider than the window. The X and a tap beside the video close it. On
// a laptop it has to leave the phone sized frame the app sits in, which is
// what ViewportFixedOverlay does.
export function ExpandedVideo({ youtubeId, onClose }: Props) {
  const [room, setRoom] = useState<{ width: number; height: number } | null>(null);
  const width = room ? Math.floor(Math.min(room.width, (room.height * 9) / 16)) : 0;

  return (
    <ViewportFixedOverlay visible onRequestClose={onClose}>
      <View style={styles.root} testID="expanded-video">
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} testID="expanded-video-backdrop" accessibilityLabel="Close video" />
        {/* The notch and home bar spacing comes from index.html. */}
        <View style={styles.stage} nativeID="expanded-video-stage" pointerEvents="box-none">
          <View
            style={styles.room}
            pointerEvents="box-none"
            onLayout={(e) => setRoom({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
          >
            {width > 0 && <MovementVideoPlayer video={{ type: 'youtube', youtubeId }} frame={{ width, aspectRatio: 9 / 16 }} expanded />}
          </View>
        </View>
        <Pressable style={styles.closeTouch} nativeID="expanded-video-close" onPress={onClose} testID="expanded-video-close" accessibilityRole="button" accessibilityLabel="Close video">
          <View style={styles.close}>
            <Ionicons name="close" size={24} color={colors.white} />
          </View>
        </Pressable>
      </View>
    </ViewportFixedOverlay>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'rgba(0,0,0,0.94)' },
  stage: { flex: 1 },
  room: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  closeTouch: { position: 'absolute', top: 4, right: 4, width: 48, height: 48, padding: 5, zIndex: 10 },
  close: { width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center', justifyContent: 'center' },
});

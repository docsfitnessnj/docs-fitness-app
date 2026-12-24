import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { LoadingImage } from './LoadingImage';
import { VideoThumbnailBox } from './VideoThumbnailBox';
import { afterPaint } from '../lib/afterPaint';
import { ViewableMedia } from '../lib/media';
import { colors } from '../theme';

// A small square of a log's photo, video or GIF. Its space is there from the
// first frame; the file itself is only asked for once the screen is showing.
export function AttemptThumbnail({ media, size, testID }: { media: ViewableMedia; size: number; testID: string }) {
  const [load, setLoad] = useState(false);
  useEffect(() => afterPaint(() => setLoad(true)), []);
  const box = { width: size, height: size };
  return (
    <View style={[styles.box, box]} testID={testID}>
      {load &&
        (media.type === 'video' ? (
          <VideoThumbnailBox uri={media.uri} width={size} borderRadius={8} playIconSize={22} testID={`${testID}-video`} style={box} />
        ) : (
          <LoadingImage uri={media.uri} resizeMode="cover" style={box} testID={`${testID}-image`} />
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: colors.hairline,
  },
});

import React, { useEffect, useRef, useState } from 'react';
import { Animated, ImageResizeMode, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { MediaLoadingOverlay } from './MediaLoadingOverlay';

const FADE_IN_MS = 150;

type Props = {
  uri: string;
  // Sizes the wrapping box -- width/height, aspectRatio, flex, whatever
  // the call site already used on its own <Image>. The real <Image> fills
  // it via absoluteFill underneath.
  style?: StyleProp<ViewStyle>;
  resizeMode?: ImageResizeMode;
  // See MediaLoadingOverlay's own comment -- 'light' (default) for an
  // ordinary light card/thumbnail, 'dark' for a full-bleed black viewer.
  tone?: 'light' | 'dark';
  onError?: () => void;
  // Applied to the real <Image> itself, never the wrapping box -- several
  // pre-existing suite checks already query a structurally-specific path
  // off a media testID (its own nested <img>/painted background div, see
  // Round 54/67's own comments elsewhere in this app), all built against
  // a bare <Image> with no extra wrapping ancestor. Keeping the testID on
  // the exact same component (react-native-web's own Image, which already
  // wraps itself in one outer View either way) preserves every one of
  // those assumptions untouched; this component's own new wrapping box
  // around it is simply never part of that path.
  testID?: string;
  spinnerSize?: number;
  // Only needed when `style` itself carries no borderRadius of its own
  // (a plain square/rect call site) -- clipping (overflow:'hidden') is
  // applied unconditionally below regardless, so a style that already
  // has its own radius never needs this at all.
  borderRadius?: number;
  // POLISH ROUND, item 3 -- an independent SENDING overlay, shown on top
  // regardless of whether the (already-local, near-instant-to-decode)
  // preview underneath has itself finished loading. `uploadProgress`
  // threads through to MediaLoadingOverlay's own real-progress sweep;
  // omitted means indeterminate, the same honest fallback every other
  // upload surface in this app already uses when no progress-tracked
  // path is available.
  uploading?: boolean;
  uploadProgress?: number;
};

// POLISH ROUND, item 1 -- a drop-in <Image> replacement for every "just
// show a photo/GIF/avatar/thumbnail, nothing more" call site: the real
// image fades in over FADE_IN_MS the instant it has genuinely decoded and
// painted (onLoad), with MediaLoadingOverlay filling the same box until
// then so there is never a blank frame in between. A call site that needs
// its own custom failure UI (the Round 79 "Photo unavailable" treatment,
// kept per item 4) still wires its own onError and renders that branch
// itself instead of using this component -- onError here just stops the
// spinner (the image simply never arrives) rather than inventing new
// failure copy nowhere asked for.
export function LoadingImage({
  uri,
  style,
  resizeMode,
  tone = 'light',
  onError,
  testID,
  spinnerSize,
  borderRadius,
  uploading,
  uploadProgress,
}: Props) {
  const [loaded, setLoaded] = useState(false);
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    setLoaded(false);
    opacity.setValue(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uri]);

  const handleLoad = () => {
    setLoaded(true);
    Animated.timing(opacity, { toValue: 1, duration: FADE_IN_MS, useNativeDriver: true }).start();
  };

  const handleError = () => {
    // Stops the spinner either way -- the load attempt is over, even
    // though it failed. A caller with its own onError decides what to
    // show instead; one without it is left with just the empty box, the
    // same as before this round for any surface that never had a fallback.
    setLoaded(true);
    onError?.();
  };

  return (
    <View style={[style, styles.clip, borderRadius != null && { borderRadius }]}>
      <Animated.Image
        testID={testID}
        source={{ uri }}
        style={[StyleSheet.absoluteFill, { opacity }]}
        resizeMode={resizeMode}
        onLoad={handleLoad}
        onError={handleError}
      />
      {!loaded && (
        <MediaLoadingOverlay tone={tone} size={spinnerSize} testID={testID ? `${testID}-loading` : undefined} />
      )}
      {uploading && (
        <MediaLoadingOverlay
          tone="dark"
          size={spinnerSize}
          progress={uploadProgress}
          testID={testID ? `${testID}-uploading` : 'media-uploading-overlay'}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  clip: {
    overflow: 'hidden',
  },
});

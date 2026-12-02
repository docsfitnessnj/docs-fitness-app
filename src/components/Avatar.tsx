import React, { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { MediaLoadingOverlay } from './MediaLoadingOverlay';
import { colors, fonts } from '../theme';

type Props = {
  name: string;
  uri?: string | null;
  size?: number;
  // POLISH ROUND, item 3 -- forces the sending overlay on top of the
  // already-visible local preview while the real avatar upload is in
  // flight (ProfileScreen's own SAVE flow, the one place a profile photo
  // is actually re-uploaded). Never set by any other call site.
  uploading?: boolean;
};

const FADE_IN_MS = 150;

// POLISH ROUND, item 2's own explicit carve-out -- "fall back to the
// existing initials avatar style instead of a spinner, for tiny avatar
// sizes." Every scattered member avatar in this app (group chat, post
// authors, comments, inbox threads) renders at 26-44px; the one genuinely
// large avatar is the editable profile photo itself (96px, ProfileScreen,
// both the signed-in member's own and a read-only other-member view) --
// exactly the "profile photos" item 2 lists as its own, separate bullet
// from "member avatars." This is the one threshold that tells the two
// apart: at or above it, a real loading spinner reads clearly without
// crowding the circle; below it, the initials fallback this component
// already had is the better "never blank" treatment, per the brief.
const SPINNER_THRESHOLD = 64;

// Avatar already fell back to initials when there was no uri at all --
// POLISH ROUND extends that same fallback to the brief window while a real
// uri is still loading (for a small avatar), rather than a blank/gray box
// in between. A failed load is treated as permanent for this mount -- the
// same "just fall back, no new error copy" rule LoadingImage.tsx uses
// elsewhere, since an avatar has no room for any failure text at all.
export function Avatar({ name, uri, size = 36, uploading }: Props) {
  const dimensionStyle = { width: size, height: size, borderRadius: size / 2 };
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    setLoaded(false);
    setFailed(false);
    opacity.setValue(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uri]);

  if (!uri || failed) {
    return (
      <View style={[styles.fallback, dimensionStyle]} testID="avatar-initials">
        <Text style={[styles.fallbackText, { fontSize: size * 0.42 }]}>{name.charAt(0).toUpperCase()}</Text>
      </View>
    );
  }

  const showSpinner = size >= SPINNER_THRESHOLD;

  return (
    <View style={[dimensionStyle, styles.clip]} testID="avatar-photo">
      {!loaded &&
        (showSpinner ? (
          <View style={[StyleSheet.absoluteFill, styles.fallback]} />
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.fallback]}>
            <Text style={[styles.fallbackText, { fontSize: size * 0.42 }]}>{name.charAt(0).toUpperCase()}</Text>
          </View>
        ))}
      <Animated.Image
        source={{ uri }}
        style={[StyleSheet.absoluteFill, styles.image, { opacity }]}
        onLoad={() => {
          setLoaded(true);
          Animated.timing(opacity, { toValue: 1, duration: FADE_IN_MS, useNativeDriver: true }).start();
        }}
        onError={() => setFailed(true)}
      />
      {!loaded && showSpinner && (
        <MediaLoadingOverlay tone="light" size={Math.round(size * 0.5)} testID="avatar-loading" />
      )}
      {!!uploading && <MediaLoadingOverlay tone="dark" size={Math.round(size * 0.5)} testID="avatar-uploading" />}
    </View>
  );
}

const styles = StyleSheet.create({
  clip: {
    overflow: 'hidden',
  },
  image: {
    backgroundColor: colors.hairline,
  },
  fallback: {
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackText: {
    color: colors.white,
    fontFamily: fonts.bodyBold,
  },
});

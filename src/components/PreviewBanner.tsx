import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppPressable } from './AppPressable';
import { previewLabel } from './MembershipToggle';
import { useMembership } from '../context/MembershipContext';
import { colors, fonts } from '../theme';

// Shown on every tab while Doc's account is looking at the app as another
// plan, so a preview left on is never mistaken for the real thing.
export function PreviewBanner() {
  const membership = useMembership();
  if (!membership.previewing) return null;
  return (
    <View style={styles.banner} testID="preview-banner">
      <Text style={styles.text} numberOfLines={1}>
        PREVIEWING: {previewLabel(membership)}
      </Text>
      <AppPressable onPress={membership.endPreview} style={styles.button} testID="end-preview">
        <Text style={styles.buttonText}>END PREVIEW</Text>
      </AppPressable>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.goldBright,
    paddingLeft: 16,
  },
  text: {
    flex: 1,
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.8,
  },
  button: {
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  buttonText: {
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.8,
    textDecorationLine: 'underline',
  },
});

import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTabBarHeight } from '../lib/tabBarHeight';
import { confirmUndo, useUndoToastState } from '../lib/undoToast';
import { colors, fonts } from '../theme';

// Mounted once near the app root (see App.tsx, right beside AlertHost) --
// the one shared "Deleted. UNDO" bar every delete in the app goes through
// (see undoToast.ts). Always mounted, renders nothing while no undo window
// is open, the same "always mounted, shows/hides itself" convention this
// app's other floating overlays already use. Floats above the bottom tab
// bar so it's never covered by it, and never blocks the rest of the screen
// (`pointerEvents="box-none"` on the wrapper -- only the pill itself, and
// its UNDO button, actually catches a tap).
export function UndoToastHost() {
  const message = useUndoToastState();
  const tabBarHeight = useTabBarHeight();
  if (!message) return null;
  return (
    <View style={[styles.wrap, { bottom: tabBarHeight + 16 }]} pointerEvents="box-none" testID="undo-toast-wrap">
      <View style={styles.bar} testID="undo-toast">
        <Text style={styles.text} numberOfLines={2}>
          {message}
        </Text>
        <Pressable onPress={confirmUndo} hitSlop={10} testID="undo-toast-button">
          <Text style={styles.undoText}>UNDO</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 10010,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    backgroundColor: colors.greenDeep,
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    maxWidth: 420,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  text: {
    flex: 1,
    color: colors.white,
    fontFamily: fonts.bodyMedium,
    fontSize: 14,
  },
  undoText: {
    color: colors.goldBright,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 0.8,
  },
});

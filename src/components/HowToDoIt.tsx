import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppPressable } from './AppPressable';
import { colors, fonts } from '../theme';

// The HOW TO DO IT line on an open workout: closed until it is tapped, with
// the same arrow LOG RESULTS uses. Nothing at all when there is no text.
export function HowToDoIt({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  if (!text) return null;
  return (
    <View style={styles.section}>
      <AppPressable
        style={styles.toggle}
        onPress={() => setOpen((now) => !now)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        testID="week-day-detail-how-to-toggle"
      >
        <Text style={styles.toggleText}>HOW TO DO IT</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textMuted} />
      </AppPressable>
      {open && (
        <Text style={styles.text} testID="week-day-detail-how-to-text">
          {text}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginTop: 8,
  },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
  },
  toggleText: {
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  text: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 16,
    lineHeight: 22,
  },
});

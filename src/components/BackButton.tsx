import React from 'react';
import { StyleProp, StyleSheet, Text, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppPressable } from './AppPressable';
import { colors, fonts } from '../theme';

type Props = {
  onPress: () => void;
  testID: string;
  color?: string;
  style?: StyleProp<ViewStyle>;
};

// BACK, top left, the same chevron and word as ModalHeader's, for the full
// screens with a header of their own: search, the post form, a photo or video,
// a story, a finished workout and its card.
export function BackButton({ onPress, testID, color = colors.text, style }: Props) {
  return (
    <AppPressable onPress={onPress} hitSlop={10} style={[styles.button, style]} testID={testID}>
      <Ionicons name="chevron-back" size={22} color={color} />
      <Text style={[styles.text, { color }]} numberOfLines={1}>
        BACK
      </Text>
    </AppPressable>
  );
}

const styles = StyleSheet.create({
  button: { flexDirection: 'row', alignItems: 'center', height: 40, paddingRight: 10 },
  text: { fontFamily: fonts.labelSemiBold, fontSize: 13, letterSpacing: 0.5, marginLeft: 2 },
});

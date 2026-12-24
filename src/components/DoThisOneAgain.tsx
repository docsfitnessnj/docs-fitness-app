import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { AppPressable } from './AppPressable';
import { colors, fonts } from '../theme';

// Under COMPLETED on a workout or card already done. Opens LOG RESULTS on a
// brand new attempt; the ones already there are never touched.
export function DoThisOneAgain({ onPress }: { onPress: () => void }) {
  return (
    <AppPressable style={styles.button} onPress={onPress} testID="do-this-one-again">
      <Text style={styles.text}>DO THIS ONE AGAIN</Text>
    </AppPressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignSelf: 'center',
    backgroundColor: '#ECEEED',
    borderRadius: 8,
    paddingVertical: 9,
    paddingHorizontal: 16,
    marginTop: 10,
  },
  text: {
    color: colors.textMuted,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 1,
  },
});

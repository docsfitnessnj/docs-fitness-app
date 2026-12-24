import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppPressable } from './AppPressable';
import { DoThisOneAgain } from './DoThisOneAgain';
import { colors, fonts } from '../theme';

type Props = {
  isComplete: boolean;
  onComplete: () => void;
  onLog: () => void;
  onAgain: () => void;
  completeTestID: string;
  logTestID: string;
};

// The buttons under a weekly workout. COMPLETED only says so: it is not a
// button, and nothing here can remove what a member has logged.
export function WorkoutActions({ isComplete, onComplete, onLog, onAgain, completeTestID, logTestID }: Props) {
  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        {isComplete ? (
          <View style={[styles.complete, styles.completeDone]} testID={completeTestID}>
            <Text style={styles.completeText}>COMPLETED ✓</Text>
          </View>
        ) : (
          <AppPressable style={styles.complete} onPress={onComplete} testID={completeTestID}>
            <Text style={styles.completeText}>MARK COMPLETE</Text>
          </AppPressable>
        )}
        <AppPressable style={styles.log} onPress={onLog} testID={logTestID}>
          <Text style={styles.logText}>LOG RESULTS</Text>
        </AppPressable>
      </View>
      {isComplete && <DoThisOneAgain onPress={onAgain} />}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: 16,
  },
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  complete: {
    flex: 1,
    backgroundColor: colors.green,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  completeDone: {
    backgroundColor: colors.greenDeep,
  },
  completeText: {
    color: colors.goldBright,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  log: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: colors.green,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  logText: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
});

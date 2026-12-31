import React from 'react';
import { StyleProp, StyleSheet, Text, TextStyle } from 'react-native';
import { AppPressable } from './AppPressable';
import { openMemberships } from '../lib/membershipsModal';
import { colors, fonts } from '../theme';

type Props = {
  line: string;
  body: string;
  // Defaults to opening Memberships directly -- ThisWeekLockedPopup
  // overrides this to close its own popup first (see that file).
  onPressButton?: () => void;
  lineTestID?: string;
  lineStyle?: StyleProp<TextStyle>;
  buttonTestID?: string;
};

// FIX ROUND: the shared inner content behind every "JOIN THE CREW" locked
// surface in the app -- ThisWeekLockedPopup's own modal sheet (Round 73)
// and the new LockedDayCard (an in-place, non-popup version used by YOUR
// WORKOUTS and the DOC'S WORKOUT OF THE DAY bar's own locked states) both
// render exactly this, so the headline/line/body/button copy and styling
// can never drift between the two -- "the two feel like one system" by
// construction, not by separately matching two sets of styles by eye.
// Headline is fixed; `line`/`body` are supplied by the caller so this
// component carries no day-of-week logic of its own.
export function JoinCrewCard({ line, body, onPressButton, lineTestID, lineStyle, buttonTestID }: Props) {
  return (
    <>
      <Text style={styles.headline}>JOIN THE CREW</Text>
      <Text style={[styles.line, lineStyle]} testID={lineTestID}>
        {line}
      </Text>
      <Text style={styles.body}>{body}</Text>
      <AppPressable
        style={styles.button}
        onPress={onPressButton ?? (() => openMemberships('unlock'))}
        testID={buttonTestID}
      >
        <Text style={styles.buttonText}>SEE MEMBERSHIPS</Text>
      </AppPressable>
    </>
  );
}

const styles = StyleSheet.create({
  headline: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 24,
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  line: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 0.8,
    marginBottom: 12,
  },
  body: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 21,
    marginBottom: 20,
  },
  button: {
    backgroundColor: colors.green,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
  },
  buttonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
});

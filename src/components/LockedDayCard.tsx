import React from 'react';
import { StyleSheet, View } from 'react-native';
import { JoinCrewCard } from './JoinCrewCard';
import { colors, fonts } from '../theme';

type Props = {
  line: string;
  body: string;
  // Prefixes every testID this card renders -- e.g. 'wods-locked-day' or
  // 'day-panel-locked-cow' -- so each of this card's several real call
  // sites keeps its own distinct, stable testIDs for Playwright.
  testIDPrefix: string;
};

// FIX ROUND: the in-place (non-popup) locked-day card -- replaces the old
// plain "Join to unlock this workout" message everywhere a locked
// workout shows TODAY (YOUR WORKOUTS' own locked day, and the DOC'S
// WORKOUT OF THE DAY bar's locked state), matching THIS WEEK card's own
// locked-row popup (ThisWeekLockedPopup) exactly, word for word and
// pixel for pixel, by sharing its own inner content component
// (JoinCrewCard) rather than a second, separately-maintained copy of it.
// The only real difference from the popup is structural, not visual: this
// renders inline, in the member's own ordinary card language (a plain
// bordered card, same shape as every other card on these two screens),
// with no backdrop/modal/close-X of its own -- there's nothing to dismiss,
// since it's not covering anything. SEE MEMBERSHIPS opens Memberships
// stacked on top of whatever's already on screen (the same mechanism the
// popup's own button uses); closing it (back) reveals this exact card
// again, on the exact day the member was already looking at -- nothing
// about navigation state is touched by opening or closing Memberships.
export function LockedDayCard({ line, body, testIDPrefix }: Props) {
  return (
    <View style={styles.card} testID={`${testIDPrefix}-card`}>
      <JoinCrewCard line={line} body={body} lineTestID={`${testIDPrefix}-line`} lineStyle={styles.dayLine} buttonTestID={`${testIDPrefix}-see-memberships`} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    padding: 20,
  },
  // The same size as the date on an open day (WeekDayDetail's cardLabel).
  dayLine: {
    fontFamily: fonts.headline,
    fontSize: 23,
    lineHeight: 26,
    letterSpacing: 0.5,
  },
});

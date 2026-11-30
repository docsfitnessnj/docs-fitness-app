import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppModal } from './AppModal';
import { JoinCrewCard } from './JoinCrewCard';
import { openMemberships } from '../lib/membershipsModal';
import { colors } from '../theme';

type Props = {
  visible: boolean;
  line: string;
  body: string;
  onClose: () => void;
};

// THIS WEEK card's own locked-row popup (ONLINE MEMBER JOURNEY ROUND). Same
// nested-Pressable backdrop convention AlertHost.tsx already established
// (Round 25) -- the dimmed backdrop itself is the dismiss target, an inner
// Pressable around the sheet claims the touch first so tapping the sheet's
// own body doesn't also dismiss it, and a top-right X calls the exact same
// close() as the backdrop. Neither escape hatch ever calls the button's own
// onPress -- dismissing never opens Memberships.
//
// Headline is fixed across both locked-Wednesday and locked-Thursday/Friday
// variants; `line`/`body` are supplied by the caller (ThisWeekCard) so this
// component carries no day-of-week logic of its own -- it only ever renders
// exactly the copy it's given, word for word. FIX ROUND: the headline/line/
// body/button block itself is now JoinCrewCard, shared verbatim with
// LockedDayCard (YOUR WORKOUTS' and the DOC'S WORKOUT OF THE DAY bar's own
// in-place locked states) -- "the two feel like one system" because they
// share one real component, not two separately-matched copies of it.
export function ThisWeekLockedPopup({ visible, line, body, onClose }: Props) {
  if (!visible) return null;
  return (
    <AppModal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} testID="this-week-locked-backdrop">
        <Pressable style={styles.sheet} onPress={() => {}}>
          <Pressable style={styles.closeButton} onPress={onClose} hitSlop={8} testID="this-week-locked-close">
            <Ionicons name="close" size={20} color={colors.textMuted} />
          </Pressable>
          <JoinCrewCard
            line={line}
            body={body}
            onPressButton={() => {
              onClose();
              openMemberships('unlock');
            }}
            lineTestID="this-week-locked-line"
            buttonTestID="this-week-locked-see-memberships"
          />
        </Pressable>
      </Pressable>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(18,33,28,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  sheet: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.hairline,
    padding: 22,
    paddingTop: 44,
  },
  closeButton: {
    position: 'absolute',
    top: 14,
    right: 14,
    zIndex: 1,
  },
});

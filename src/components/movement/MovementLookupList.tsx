import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppPressable } from '../AppPressable';
import { findMovementInText } from '../../lib/movementMatcher';
import { openMovementVault } from '../../lib/movementVaultModal';
import { colors, fonts } from '../../theme';

// CHECKPOINT 6, item 2: every movements line that genuinely matches the
// Movement Vault (the same findMovementInText check the admin form's own
// green check already uses) gets its own tappable row, in workout order --
// never an inline link inside the running workout text (item 1c), which is
// why this is a separate section rather than reusing TappableMovementText.
// Returns null outright when nothing in this workout matches anything, so
// a workout with no real matches shows no empty heading.
export function MovementLookupList({
  movements,
  returnLabel,
  testIDPrefix,
  onBeforeOpen,
}: {
  movements: string[];
  returnLabel: string;
  testIDPrefix: string;
  // Optional -- only ever needed by a caller rendered inside a true
  // AppModal (DeckCardDetailModal, MyCompletedWorkoutDetailPanel), since
  // Movement Vault is a ScreenOverlay (zIndex 500) and AppModal's own
  // shared portal always renders above every ScreenOverlay regardless of
  // mount order, confirmed directly -- the vault would open uninteractive
  // underneath an already-open modal unless that modal closes first.
  // Every existing caller (DayPanel/WeekDayDetail/ContentWorkoutForm) is a
  // plain in-page card, never a modal, so this stays undefined there with
  // zero behavior change.
  onBeforeOpen?: () => void;
}) {
  const matches = movements
    .map((line) => ({ line, movement: findMovementInText(line) }))
    .filter((entry): entry is { line: string; movement: NonNullable<ReturnType<typeof findMovementInText>> } => !!entry.movement);

  if (matches.length === 0) return null;

  return (
    <View style={styles.wrap} testID={`${testIDPrefix}-matches`}>
      {matches.map(({ line, movement }, index) => (
        <AppPressable
          key={`${movement.id}-${index}`}
          style={styles.row}
          onPress={() => {
            onBeforeOpen?.();
            openMovementVault(movement.id, returnLabel);
          }}
          testID={`${testIDPrefix}-match-${index}`}
        >
          <Ionicons name="play-circle" size={20} color={colors.green} />
          <Text style={styles.rowText} numberOfLines={1}>
            {line}
          </Text>
        </AppPressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 2,
    marginBottom: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairline,
  },
  rowText: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 15,
  },
});

import React from 'react';
import { StyleSheet, Text, View, ViewStyle } from 'react-native';
import { colors, fonts } from '../theme';

type Props = {
  count: number;
  style?: ViewStyle;
};

// CHECKPOINT 3 TUNE UP 3, item 1: the top bar bell's own red unread badge --
// a separate, plainly different color from the gold UnreadCountBadge group
// chat already uses, since a red dot reads as "something needs attention,"
// which is exactly what a new, unread notification is. Caps the displayed
// label at "9+" per the brief's own explicit wording (never "99+" the way
// the group chat badge does) -- the real count behind it is never clamped
// (see NotificationsContext's own unreadCount), purely a label choice.
// Renders nothing at all for a zero/negative count, same as every other
// unread badge in this app -- callers never need their own guard.
export function NotificationBellBadge({ count, style }: Props) {
  if (count <= 0) return null;
  const label = count > 9 ? '9+' : String(count);
  return (
    <View style={[styles.badge, style]} testID="notification-bell-badge">
      <Text style={styles.text} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    backgroundColor: colors.playingCardRed,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 10,
    letterSpacing: 0.2,
  },
});

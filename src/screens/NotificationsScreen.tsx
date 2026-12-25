import { useRowsToDraw, useStable } from '../lib/afterPaint';
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ModalHeader } from '../components/ModalHeader';
import { BackendErrorNotice } from '../components/BackendErrorNotice';
import { MediaLoadingOverlay } from '../components/MediaLoadingOverlay';
import { UnreadDot } from '../components/UnreadDot';
import { useNotifications, NotificationRow } from '../context/NotificationsContext';
import { colors, fonts } from '../theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  // Marks the row read and opens the exact screen the real push would
  // have -- see App.tsx's own openPushIntentDestination/
  // handleNotificationRowOpen, the single place that logic lives so a
  // real push tap and an inbox row tap are never two different code
  // paths to keep in sync.
  onOpenItem: (item: NotificationRow) => void;
};

function relativeTimeLabel(ms: number): string {
  const diffMs = Date.now() - ms;
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

// A small, plain-words icon per real notification type (migration_054's
// own enqueue_push call sites are the authoritative list of every type
// that actually exists) -- never a photo/avatar, since there's no member
// to show a face for; this is the one glyph this screen draws per row.
function iconForType(type: string): keyof typeof Ionicons.glyphMap {
  switch (type) {
    case 'class_reminder':
      return 'alarm-outline';
    case 'class_booked':
      return 'checkmark-circle-outline';
    case 'class_canceled':
      return 'close-circle-outline';
    case 'class_restored':
      return 'calendar-outline';
    case 'class_changed':
      return 'swap-horizontal-outline';
    case 'reply':
      return 'arrow-undo-outline';
    case 'mention':
      return 'at-outline';
    case 'trial_ending':
      return 'hourglass-outline';
    case 'new_cow':
      return 'trophy-outline';
    case 'new_wod':
      return 'flame-outline';
    case 'announcement':
      return 'megaphone-outline';
    default:
      return 'notifications-outline';
  }
}

// CHECKPOINT 3 TUNE UP 3, item 2 -- "grouped TODAY, THIS WEEK, EARLIER."
// notifications is already newest-first (NotificationsContext's own
// fetch order, kept that way by every later insert), so this is a single
// pass splitting that same order into three buckets, never a re-sort.
// TODAY is the real local calendar day; THIS WEEK is the 6 days before
// that start (a rolling window, not a Monday-anchored calendar week --
// there's no real precedent either way in the brief, and a rolling
// window needs no day-of-week math at all); EARLIER is everything older.
function groupNotifications(notifications: NotificationRow[]) {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfWeek = startOfToday - 6 * 24 * 60 * 60 * 1000;
  const today: NotificationRow[] = [];
  const thisWeek: NotificationRow[] = [];
  const earlier: NotificationRow[] = [];
  for (const n of notifications) {
    if (n.createdAt >= startOfToday) today.push(n);
    else if (n.createdAt >= startOfWeek) thisWeek.push(n);
    else earlier.push(n);
  }
  return { today, thisWeek, earlier };
}

const NotificationItemRow = React.memo(function NotificationItemRow({
  item,
  onOpenItem,
}: {
  item: NotificationRow;
  onOpenItem: (item: NotificationRow) => void;
}) {
  const unread = item.readAt === null;
  return (
    <Pressable style={styles.row} onPress={() => onOpenItem(item)} testID={`notification-row-${item.id}`}>
      <View style={styles.iconWrap}>
        <Ionicons name={iconForType(item.type)} size={20} color={unread ? colors.green : colors.textMuted} />
      </View>
      <View style={styles.textWrap}>
        <View style={styles.topRow}>
          <Text style={[styles.title, unread && styles.titleUnread]} numberOfLines={1}>
            {item.title}
          </Text>
          <Text style={styles.time}>{relativeTimeLabel(item.createdAt)}</Text>
        </View>
        <View style={styles.bodyRow}>
          {unread && <UnreadDot style={styles.unreadDot} />}
          <Text style={[styles.body, unread && styles.bodyUnread]} numberOfLines={2}>
            {item.body}
          </Text>
        </View>
      </View>
    </Pressable>
  );
});

function NotificationGroup({
  label,
  items,
  onOpenItem,
}: {
  label: string;
  items: NotificationRow[];
  onOpenItem: (item: NotificationRow) => void;
}) {
  if (items.length === 0) return null;
  return (
    <View style={styles.group}>
      <Text style={styles.groupLabel}>{label}</Text>
      {items.map((item) => (
        <NotificationItemRow key={item.id} item={item} onOpenItem={onOpenItem} />
      ))}
    </View>
  );
}

// CHECKPOINT 3 TUNE UP 3, item 2 -- the real notification inbox, every
// item this member was ever sent, regardless of their own push_prefs for
// that type (NotificationsContext's own top comment covers why). No tier
// gate at all -- unlike DOC'S GROUP CHAT, every signed-in account can
// receive a class reminder, a reply, an announcement, and so on.
export function NotificationsScreen({ visible, onClose, onOpenItem }: Props) {
  const { notifications, loading, error, markAllRead } = useNotifications();
  const rowsToDraw = useRowsToDraw(notifications.length, 10);
  const openItem = useStable(onOpenItem);

  if (!visible) return null;

  const markAllReadButton =
    notifications.length > 0 ? (
      <Pressable onPress={markAllRead} hitSlop={8} testID="notifications-mark-all-read">
        <Text style={styles.markAllReadText}>MARK ALL{'\n'}READ</Text>
      </Pressable>
    ) : null;

  if (loading) {
    return (
      <View style={styles.container}>
        <ModalHeader title="NOTIFICATIONS" onBack={onClose} backTestID="close-notifications" />
        <View style={styles.listLoading} testID="notifications-list-loading">
          <MediaLoadingOverlay />
        </View>
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.container}>
        <ModalHeader title="NOTIFICATIONS" onBack={onClose} backTestID="close-notifications" />
        <BackendErrorNotice message={error} />
      </View>
    );
  }

  const { today, thisWeek, earlier } = groupNotifications(notifications.slice(0, rowsToDraw));

  return (
    <View style={styles.container}>
      <ModalHeader title="NOTIFICATIONS" onBack={onClose} backTestID="close-notifications" rightElement={markAllReadButton} />
      {notifications.length === 0 ? (
        <ScrollView contentContainerStyle={styles.emptyWrap} testID="notifications-empty-state">
          <Ionicons name="notifications-outline" size={32} color={colors.textMuted} />
          <Text style={styles.emptyText}>You're all caught up.</Text>
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false}>
          <NotificationGroup label="TODAY" items={today} onOpenItem={openItem} />
          <NotificationGroup label="THIS WEEK" items={thisWeek} onOpenItem={openItem} />
          <NotificationGroup label="EARLIER" items={earlier} onOpenItem={openItem} />
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // No paddingTop here -- ScreenOverlay's own fill (topBasePadding={60})
  // provides it as a single additive source with the real top inset. See
  // AGENTS.md's "Web safe-area insets always report zero" writeup.
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  markAllReadText: {
    color: colors.green,
    fontFamily: fonts.labelSemiBold,
    fontSize: 10,
    letterSpacing: 0.3,
    textAlign: 'right',
    lineHeight: 13,
  },
  listLoading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyWrap: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  emptyText: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 14,
    textAlign: 'center',
  },
  scrollBody: {
    paddingHorizontal: 20,
    paddingBottom: 40,
  },
  group: {
    marginBottom: 8,
  },
  groupLabel: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 1.2,
    marginBottom: 8,
    marginTop: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 8,
    gap: 12,
  },
  iconWrap: {
    width: 20,
    alignItems: 'center',
    marginTop: 2,
  },
  textWrap: {
    flex: 1,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    flex: 1,
    color: colors.textMuted,
    fontFamily: fonts.bodyMedium,
    fontSize: 15,
    marginRight: 8,
  },
  titleUnread: {
    color: colors.text,
    fontFamily: fonts.bodyBold,
  },
  time: {
    color: colors.textMuted,
    fontFamily: fonts.label,
    fontSize: 11,
    letterSpacing: 0.3,
  },
  bodyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 3,
  },
  unreadDot: {
    marginRight: 6,
  },
  body: {
    flex: 1,
    color: colors.textMuted,
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
  },
  bodyUnread: {
    color: colors.text,
    fontFamily: fonts.bodyBold,
  },
});

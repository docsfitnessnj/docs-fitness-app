import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabaseClient';
import { colors, fonts } from '../theme';

type AnnouncementBannerRow = {
  id: string;
  title: string;
  message: string;
  urgent: boolean;
};

// CHECKPOINT 3, item 5: "every announcement also shows as a banner at the
// top of Community until the member dismisses it, so people without
// notifications still see it." Deliberately NOT filtered by the same
// Audience the send itself targets -- that field only ever decides who
// gets the real PUSH (admin_create_announcement, migration_054); this
// banner is the universal backstop the brief's own wording describes, so
// every signed-in member sees every announcement here regardless of
// which audience it was pushed to. Reported as a judgment call rather
// than silently re-deriving the server's own audience-matching rule
// (how_train/in_person_plan/class pack/subscription) a second time on the
// client, which would only risk drifting out of sync with it.
//
// `announcements` itself is readable by any signed-in member (migration_
// 054's own "any signed-in member reads announcements" policy); dismissal
// is a real database row (announcement_dismissals), not local storage, so
// it follows the member across devices the same way every other account
// level preference in this app already does.
export function AnnouncementBanner() {
  const { user } = useAuth();
  const [rows, setRows] = useState<AnnouncementBannerRow[]>([]);

  const load = useCallback(async () => {
    if (!user) {
      setRows([]);
      return;
    }
    const [announcementsResult, dismissalsResult] = await Promise.all([
      supabase
        .from('announcements')
        .select('id, title, message, urgent')
        .order('created_at', { ascending: false })
        .limit(20),
      supabase.from('announcement_dismissals').select('announcement_id').eq('user_id', user.id),
    ]);
    if (announcementsResult.error) {
      setRows([]);
      return;
    }
    const dismissedIds = new Set(
      ((dismissalsResult.data ?? []) as { announcement_id: string }[]).map((d) => d.announcement_id)
    );
    setRows(
      ((announcementsResult.data ?? []) as AnnouncementBannerRow[]).filter((row) => !dismissedIds.has(row.id))
    );
  }, [user]);

  useEffect(() => {
    load();
  }, [load]);

  const dismiss = (announcementId: string) => {
    // Optimistic -- the member tapped the X, it's gone from their own
    // screen immediately, with the real write a best effort afterward
    // (same convention every other dismiss-style write in this app
    // already uses, e.g. the Story viewer's own close).
    setRows((prev) => prev.filter((row) => row.id !== announcementId));
    if (!user) return;
    supabase
      .from('announcement_dismissals')
      .upsert({ announcement_id: announcementId, user_id: user.id }, { onConflict: 'announcement_id,user_id' })
      .then(() => {});
  };

  if (rows.length === 0) return null;

  return (
    <View style={styles.wrap} testID="announcement-banner-wrap">
      {rows.map((row) => (
        <View
          key={row.id}
          style={[styles.banner, row.urgent && styles.bannerUrgent]}
          testID={`announcement-banner-${row.id}`}
        >
          <Ionicons
            name={row.urgent ? 'alert-circle' : 'megaphone'}
            size={18}
            color={row.urgent ? colors.playingCardRed : colors.gold}
          />
          <View style={styles.textColumn}>
            <Text style={styles.title}>{row.title}</Text>
            <Text style={styles.message}>{row.message}</Text>
          </View>
          <Pressable
            onPress={() => dismiss(row.id)}
            hitSlop={10}
            testID={`announcement-banner-dismiss-${row.id}`}
          >
            <Ionicons name="close" size={18} color={colors.textMuted} />
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  // CHECKPOINT 3 TUNE UP 2, item 4: the shared scroll container
  // (CommunityPullToRefresh's own scrollContent) already applies
  // paddingHorizontal: 20 -- the exact inset StatusBanner's own card
  // relies on alone, with no horizontal padding/margin of its own. This
  // wrap used to ALSO apply its own paddingHorizontal: 16 on top of
  // that, making the banner sit 36px in from each edge instead of 20 --
  // narrower than, and inset further than, the card below it. Removed
  // entirely so the banner's own left/right edges land on the exact
  // same 20px the cards below it already use, with nothing of its own
  // to double up. marginBottom: 16 matches StatusBanner's own crewCard
  // convention (the gap it leaves before whatever comes after it), so
  // the banner stack no longer sits almost touching the card below; the
  // same 16 is reused for gap (between stacked announcements) rather
  // than a separate, smaller number, per the brief's own "same gap
  // between stacked announcements" wording.
  wrap: {
    gap: 16,
    paddingTop: 10,
    marginBottom: 16,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.gold,
    borderRadius: 12,
    padding: 12,
  },
  bannerUrgent: {
    borderColor: colors.playingCardRed,
  },
  textColumn: {
    flex: 1,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    marginBottom: 2,
  },
  message: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
  },
});

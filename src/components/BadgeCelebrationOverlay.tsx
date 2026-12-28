import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppPressable } from './AppPressable';
import { ConfettiBurst } from './ConfettiBurst';
import { BadgeIcon } from './icons/BadgeIcon';
import { useAuth } from '../context/AuthContext';
import { useBadges } from '../context/BadgeContext';
import { useMembership } from '../context/MembershipContext';
import { useDisplayName } from '../context/ProfileContext';
import { BADGE_MAP, BadgeId, badgeEarnedLine } from '../data/badges';
import { isAlertOpen } from '../lib/alert';
import { isCardCollectedOpen } from '../lib/cardCollected';
import { isCheckoutRedirectPending } from '../lib/checkoutRedirectGate';
import { isCompletionShareCardOpen, openCompletionShareCard } from '../lib/completionShareCard';
import { canShowInterruption, claimInterruption, releaseInterruption, useInterruptionOwner } from '../lib/interruptionGate';
import { loadJSON, saveJSON } from '../lib/storage';
import { supabase } from '../lib/supabaseClient';
import { colors, fonts } from '../theme';

const storageKey = (userId: string) => `docsfitness.badgesCelebrated.v1:${userId}`;

// A new badge, celebrated once per member on whichever device they are using.
// badge_celebrations (migration_066) is what remembers. Until it has been read
// nothing celebrates, so without a connection, or before the migration has
// run, this shows nothing rather than a pile of old badges.
export function BadgeCelebrationOverlay() {
  const { user } = useAuth();
  const userId = user?.id;
  const { myBadgeIds, legacyMilestone, loading } = useBadges();
  const { justPurchased } = useMembership();
  const displayName = useDisplayName();
  const owner = useInterruptionOwner();
  const [celebrated, setCelebrated] = useState<Set<string> | null>(null);
  const [current, setCurrent] = useState<BadgeId | null>(null);

  const remember = useCallback(
    (ids: string[]) =>
      supabase
        .from('badge_celebrations')
        .upsert(ids.map((badge_id) => ({ user_id: userId, badge_id })), { onConflict: 'user_id,badge_id', ignoreDuplicates: true })
        .then(() => {}),
    [userId]
  );

  // Kept on the device too, so DONE without a connection still counts here and
  // reaches the member's other devices the next time this one is online.
  const read = useCallback(async () => {
    if (!userId) return null;
    const { data, error } = await supabase.from('badge_celebrations').select('badge_id').eq('user_id', userId);
    if (error || !data) return null;
    const saved = data.map((row) => row.badge_id as string);
    const here = loadJSON<string[]>(storageKey(userId), []);
    const unsent = here.filter((id) => !saved.includes(id));
    if (unsent.length) remember(unsent);
    const all = new Set([...saved, ...here]);
    setCelebrated((prev) => (prev && prev.size === all.size ? prev : all));
    return all;
  }, [userId, remember]);

  useEffect(() => {
    read();
    if (typeof document === 'undefined') return;
    // DONE on another device while this one was put away.
    const onVisible = () => {
      if (document.visibilityState === 'visible') read();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [read]);

  const next = celebrated && !loading ? myBadgeIds.find((id) => !celebrated.has(id)) ?? null : null;
  const showing = current !== null && owner === 'badge' && !!celebrated && !celebrated.has(current);

  // Waits its turn: never over the payment screen, the tour, a workout's own
  // share card, a dialog, or something being typed.
  const nextRef = useRef(next);
  nextRef.current = next;
  const purchasedRef = useRef(justPurchased);
  purchasedRef.current = justPurchased;
  useEffect(() => {
    if (!next || showing) return;
    let clearFor = 0;
    let checking = false;
    const timer = setInterval(async () => {
      const typing = typeof document !== 'undefined' && /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '');
      const clear =
        !typing && !purchasedRef.current && !isCheckoutRedirectPending() && !isAlertOpen() && !isCompletionShareCardOpen() && !isCardCollectedOpen() && canShowInterruption('badge');
      clearFor = clear ? clearFor + 1 : 0;
      if (clearFor < 2 || checking) return;
      checking = true;
      const latest = await read();
      checking = false;
      const id = nextRef.current;
      if (!latest || !id || latest.has(id) || isAlertOpen() || isCompletionShareCardOpen() || isCardCollectedOpen() || !canShowInterruption('badge')) {
        // No answer from the server: ask again in a while, not in a moment.
        clearFor = latest ? 0 : -30;
        return;
      }
      clearInterval(timer);
      claimInterruption('badge');
      setCurrent(id);
    }, 300);
    return () => clearInterval(timer);
  }, [next, showing, read]);

  // Celebrated on another device while this was up: put it away here too.
  useEffect(() => {
    if (current && celebrated?.has(current)) {
      releaseInterruption('badge');
      setCurrent(null);
    }
  }, [current, celebrated]);
  useEffect(() => () => releaseInterruption('badge'), []);

  if (!showing || !current || !userId) return null;

  const line = badgeEarnedLine(current, legacyMilestone);
  const done = () => {
    saveJSON(storageKey(userId), [...new Set([...loadJSON<string[]>(storageKey(userId), []), current])]);
    remember([current]);
    setCelebrated((prev) => new Set([...(prev ?? []), current]));
  };

  return (
    <View style={styles.root} testID="badge-celebration">
      <ConfettiBurst key={current} />
      <View style={styles.card}>
        <Text style={styles.eyebrow}>NEW BADGE</Text>
        <BadgeIcon id={current} earned size={112} legacyMilestone={legacyMilestone} />
        <Text style={styles.title} testID="badge-celebration-name">
          {BADGE_MAP[current].name}
        </Text>
        <Text style={styles.line} testID="badge-celebration-line">
          {line}
        </Text>
        <AppPressable
          style={[styles.button, styles.share]}
          onPress={() => openCompletionShareCard({ kind: 'badge', badgeId: current, memberName: displayName, line, legacyMilestone, date: new Date() })}
          testID="badge-celebration-share"
        >
          <Text style={styles.shareText}>SHARE</Text>
        </AppPressable>
        <AppPressable style={[styles.button, styles.done]} onPress={done} testID="badge-celebration-done">
          <Text style={styles.doneText}>DONE</Text>
        </AppPressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Under the share card (9000), which opens on top of it.
  root: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 8900,
    backgroundColor: colors.greenDeep,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  card: {
    backgroundColor: colors.white,
    borderRadius: 20,
    paddingVertical: 30,
    paddingHorizontal: 28,
    alignItems: 'center',
    width: '100%',
    maxWidth: 340,
  },
  eyebrow: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 2.5,
    marginBottom: 18,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 34,
    letterSpacing: 0.5,
    textAlign: 'center',
    marginTop: 18,
    marginBottom: 6,
  },
  line: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 21,
    textAlign: 'center',
    marginBottom: 24,
  },
  button: {
    alignSelf: 'stretch',
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: 1.5,
    paddingVertical: 14,
  },
  share: {
    backgroundColor: colors.gold,
    borderColor: colors.gold,
    marginBottom: 10,
  },
  shareText: {
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 15,
    letterSpacing: 1.5,
  },
  done: {
    borderColor: colors.green,
  },
  doneText: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 15,
    letterSpacing: 1.5,
  },
});

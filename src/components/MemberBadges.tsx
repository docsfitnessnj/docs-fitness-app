import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppModal } from './AppModal';
import { AppPressable } from './AppPressable';
import { SaveConfirmation } from './SaveConfirmation';
import { BadgeIcon } from './icons/BadgeIcon';
import { LEGACY_MILESTONES, useBadges } from '../context/BadgeContext';
import { BADGE_DEFS, BADGE_MAP, BadgeId } from '../data/badges';
import { showAlert } from '../lib/alert';
import { AdminMember } from '../lib/useAdminMembers';
import { useSaveConfirmation } from '../lib/useSaveConfirmation';
import { colors, fonts } from '../theme';

const IN_ORDER = [...BADGE_DEFS].sort((a, b) => a.order - b.order);
// The app gives these out by itself, so one that was really earned comes back.
const EARNED_BY_APP: BadgeId[] = ['on_fire', 'the_regular', 'upstairs', 'day_one_doug', 'hundred_down', 'legacy'];

type Held = { id: BadgeId; periodKey: string | null; milestone: number; name: string; note: string };

// Doc gives a member any badge, and takes one back. The database lets only an
// admin do either (see badge_grants in setup.sql).
export function MemberBadges({ member }: { member: AdminMember }) {
  const { getMemberGrants, hasFoundingSpot, grantBadge, revokeBadge } = useBadges();
  const [picker, setPicker] = useState<'badges' | 'milestones' | null>(null);
  const saved = useSaveConfirmation();
  useEffect(() => {
    saved.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [member.id]);

  const grants = getMemberGrants(member.id);
  const held: Held[] = [];
  for (const def of IN_ORDER) {
    const plan = (def.id === 'crew' && member.hasFullAccess) || (def.id === 'founding_50' && hasFoundingSpot(member.id));
    if (plan) held.push({ id: def.id, periodKey: null, milestone: 0, name: def.name, note: 'Comes with their membership' });
    for (const grant of grants.filter((g) => g.badgeId === def.id)) {
      const milestone = def.id === 'legacy' ? Number(grant.periodKey) || 0 : 0;
      held.push({
        id: def.id,
        periodKey: grant.periodKey,
        milestone,
        name: milestone ? `${def.name} ${milestone}` : def.name,
        note: `${grant.byDoc ? 'Granted by Doc' : 'Earned'} ${new Date(grant.grantedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`,
      });
    }
  }
  const has = (id: BadgeId, periodKey?: string) => held.some((h) => h.id === id && (!periodKey || h.periodKey === periodKey));

  const save = async (work: Promise<{ error: string | null }>) => {
    saved.start();
    const { error } = await work;
    if (error) saved.fail(error);
    else saved.succeed();
  };

  const confirmGrant = (id: BadgeId, milestone?: number) => {
    setPicker(null);
    const name = milestone ? `${BADGE_MAP[id].name} ${milestone}` : BADGE_MAP[id].name;
    showAlert(
      `Grant ${name}?`,
      `${member.displayName} gets this badge right away.${BADGE_MAP[id].kind === 'weekly' ? ' It lasts until Monday, like an earned one.' : ''}`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Grant', onPress: () => save(grantBadge(member.id, id, milestone)) },
      ]
    );
  };

  const confirmRemove = (h: Held) =>
    showAlert(
      `Remove ${h.name}?`,
      `${member.displayName} loses this badge right away.${EARNED_BY_APP.includes(h.id) ? ' If they really earned it, the app gives it back the next time they open it.' : ''}`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => save(revokeBadge(member.id, h.id, h.periodKey ?? '')) },
      ]
    );

  return (
    <View testID="member-badges">
      {held.length === 0 && <Text style={styles.none}>No badges yet.</Text>}
      {held.map((h) => (
        <View key={`${h.id}:${h.periodKey}`} style={styles.row} testID={`member-badge-${h.id}${h.milestone ? `-${h.milestone}` : ''}`}>
          <BadgeIcon id={h.id} earned size={40} legacyMilestone={h.milestone || undefined} />
          <View style={styles.rowText}>
            <Text style={styles.name}>{h.name}</Text>
            <Text style={styles.note}>{h.note}</Text>
          </View>
          {h.periodKey !== null && (
            <AppPressable style={styles.remove} onPress={() => confirmRemove(h)} accessibilityRole="button" accessibilityLabel={`Remove ${h.name}`} testID={`remove-badge-${h.id}`}>
              <Text style={styles.removeText}>REMOVE</Text>
            </AppPressable>
          )}
        </View>
      ))}
      <AppPressable style={styles.grant} onPress={() => setPicker('badges')} accessibilityRole="button" testID="grant-badge">
        <Text style={styles.grantText}>GRANT BADGE</Text>
      </AppPressable>
      <View style={styles.saved}>
        <SaveConfirmation state={saved.state} errorMessage={saved.errorMessage} />
      </View>

      <AppModal visible={picker !== null} transparent animationType="fade" onRequestClose={() => setPicker(null)}>
        <View style={styles.backdrop}>
          <AppPressable style={StyleSheet.absoluteFill} pressedStyle={null} onPress={() => setPicker(null)} accessibilityLabel="Close" testID="badge-picker-backdrop" />
          <View style={styles.sheet} testID="badge-picker">
            <View style={styles.sheetHead}>
              <Text style={styles.sheetTitle}>{picker === 'milestones' ? 'WHICH MILESTONE?' : 'GRANT BADGE'}</Text>
              <AppPressable style={styles.close} onPress={() => setPicker(null)} accessibilityRole="button" accessibilityLabel="Close" testID="badge-picker-close">
                <Ionicons name="close" size={22} color={colors.textMuted} />
              </AppPressable>
            </View>
            <Text style={styles.sheetFor}>For {member.displayName}</Text>
            <ScrollView showsVerticalScrollIndicator={false}>
              {picker === 'milestones'
                ? LEGACY_MILESTONES.map((n) => (
                    <PickRow key={n} id="legacy" milestone={n} name={`LEGACY ${n}`} held={has('legacy', String(n))} onPress={() => confirmGrant('legacy', n)} testID={`pick-legacy-${n}`} />
                  ))
                : IN_ORDER.map((def) => (
                    <PickRow
                      key={def.id}
                      id={def.id}
                      name={def.name}
                      more={def.id === 'legacy'}
                      // COW CHAMP stacks, one for each week won.
                      held={def.id !== 'cow_champ' && def.id !== 'legacy' && has(def.id)}
                      onPress={() => (def.id === 'legacy' ? setPicker('milestones') : confirmGrant(def.id))}
                      testID={`pick-badge-${def.id}`}
                    />
                  ))}
            </ScrollView>
          </View>
        </View>
      </AppModal>
    </View>
  );
}

function PickRow({ id, name, milestone, held, more, onPress, testID }: { id: BadgeId; name: string; milestone?: number; held: boolean; more?: boolean; onPress: () => void; testID: string }) {
  return (
    <AppPressable style={[styles.pick, held && styles.pickHeld]} disabled={held} onPress={onPress} accessibilityRole="button" testID={testID}>
      <BadgeIcon id={id} earned size={40} legacyMilestone={milestone} />
      <Text style={[styles.name, styles.rowText]}>{name}</Text>
      {held && <Text style={styles.note}>HAS IT</Text>}
      {more && <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />}
    </AppPressable>
  );
}

const styles = StyleSheet.create({
  none: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 14,
    marginBottom: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairline,
  },
  rowText: {
    flex: 1,
  },
  name: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 18,
    letterSpacing: 0.5,
  },
  note: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 12,
  },
  remove: {
    minHeight: 40,
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.card,
  },
  removeText: {
    color: colors.playingCardRed,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 1,
  },
  grant: {
    marginTop: 16,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: colors.green,
  },
  grantText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 14,
    letterSpacing: 1,
  },
  saved: {
    marginTop: 8,
    alignItems: 'flex-start',
  },
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: 'rgba(18,33,28,0.55)',
  },
  sheet: {
    width: '100%',
    maxWidth: 380,
    maxHeight: '84%',
    padding: 18,
    borderRadius: 16,
    backgroundColor: colors.card,
  },
  sheetHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetTitle: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 24,
    letterSpacing: 0.5,
  },
  close: {
    width: 44,
    height: 44,
    marginRight: -10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetFor: {
    color: colors.textMuted,
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    marginBottom: 8,
  },
  pick: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
  },
  pickHeld: {
    opacity: 0.45,
  },
});

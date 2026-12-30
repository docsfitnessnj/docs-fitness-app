import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { ModalHeader } from '../components/ModalHeader';
import { BackendErrorNotice } from '../components/BackendErrorNotice';
import { BadgeIcon } from '../components/icons/BadgeIcon';
import { SaveConfirmation } from '../components/SaveConfirmation';
import { BadgeId, visibleBadgeDefs } from '../data/badges';
import { useBadges } from '../context/BadgeContext';
import { useFoundingFifty } from '../context/FoundingFiftyContext';
import { AdminMember, AdminMemberStatusKind, MEMBER_GROUPS, useAdminMembers } from '../lib/useAdminMembers';
import { useLeadMagnetCounts } from '../lib/useLeadMagnetCounts';
import { useSaveConfirmation } from '../lib/useSaveConfirmation';
import { isBackendUnavailableError, supabase } from '../lib/supabaseClient';
import { colors, fonts } from '../theme';

type ResyncState = 'idle' | 'running' | 'done' | 'error';

type Props = {
  visible: boolean;
  onClose: () => void;
};

function formatJoinDate(ms: number): string {
  return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).toUpperCase();
}

function statusColor(kind: AdminMemberStatusKind): string {
  switch (kind) {
    case 'trial':
      return colors.gold;
    case 'active':
      return colors.green;
    case 'canceling':
    case 'canceled':
      return colors.scoreboardRed;
    default:
      return colors.textMuted;
  }
}

// This is how Doc approves a verified physical-deck owner: search for the
// real member's account, open it, flip THE JOKER on. Reads/writes the
// shared `profiles` and `badge_grants` tables — see supabase/setup.sql for
// the admin-only enforcement (a non-admin's grant/revoke call is rejected
// by Row Level Security regardless of what this screen shows).
//
// The roster below is grouped by real plan (online: the real Stripe-backed
// subscriptions table via admin_list_members(); in-person: the
// profiles.in_person_plan column, which the Stripe webhook now keeps in
// sync for real too — see useAdminMembers) rather than one flat list, so
// Doc can tell at a glance who's paying, trialing, or lapsed.
export function MemberManagerScreen({ visible, onClose }: Props) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<AdminMember | null>(null);
  const { grouped, counts, loading, error, setMemberMuted, setLegacyStartingCount, setPackCredits } =
    useAdminMembers(visible);
  const { counts: leadMagnetCounts, refetch: refetchLeadMagnetCounts } = useLeadMagnetCounts(visible);
  const [resyncState, setResyncState] = useState<ResyncState>('idle');
  const [resyncResult, setResyncResult] = useState('');
  const badges = useBadges();
  // CREW is never a badge_grants row, and looking badges up by name alone
  // cannot find it. The roster already carries the server's own answer.
  const badgesOf = (m: AdminMember): Set<BadgeId> => {
    const ids = new Set(badges.getBadgesForAuthor(m.displayName, m.id));
    if (m.hasFullAccess) ids.add('crew');
    return ids;
  };
  const founding50 = useFoundingFifty();
  const jokerSaveConfirm = useSaveConfirmation();
  const muteSaveConfirm = useSaveConfirmation();
  const legacySaveConfirm = useSaveConfirmation();
  const packSaveConfirm = useSaveConfirmation();
  const [legacyDraft, setLegacyDraft] = useState('');
  const [packDraft, setPackDraft] = useState('');

  // A stale SAVED/error from a previous member shouldn't linger once Doc
  // moves on to look at someone else, and the legacy count/pack balance
  // drafts should start out showing this member's own real saved value,
  // not whatever the previous member's field held.
  useEffect(() => {
    jokerSaveConfirm.reset();
    muteSaveConfirm.reset();
    legacySaveConfirm.reset();
    packSaveConfirm.reset();
    setLegacyDraft(selected ? String(selected.legacyStartingCount) : '');
    setPackDraft(selected ? String(selected.packCreditsRemaining) : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id]);

  // FIX ROUND -- RESYNC FAILED SIGNUPS, a permanent admin feature (not a
  // one-time step): re-attempts whichever half of the real two-step
  // delivery (Resend segment sync, the guide email) any failed
  // lead_magnet_signups row hasn't yet confirmed, the exact same code
  // path the signup endpoint itself uses. This is also this round's own
  // one-time backfill mechanism -- Doc runs it once right after this
  // round's fix deploys to deliver the guide to whatever failed under the
  // old, broken Resend calls.
  const runResync = async () => {
    setResyncState('running');
    setResyncResult('');
    const { data, error } = await supabase.functions.invoke('resync-lead-magnet-signups', { body: {} });
    if (error) {
      setResyncState('error');
      setResyncResult(isBackendUnavailableError(error) ? "Can't reach the backend right now." : error.message);
      return;
    }
    const payload = data as { sent?: boolean; attempted?: number; fixed?: number; stillFailing?: number; error?: string } | null;
    if (!payload?.sent) {
      setResyncState('error');
      setResyncResult(payload?.error ?? 'Resync failed.');
      return;
    }
    setResyncState('done');
    const attempted = payload.attempted ?? 0;
    const fixed = payload.fixed ?? 0;
    setResyncResult(
      attempted === 0
        ? 'Nothing to resync. Every signup is already synced and delivered.'
        : `Fixed ${fixed} of ${attempted}.${payload.stillFailing ? ` ${payload.stillFailing} still failing, check again later.` : ''}`
    );
    refetchLeadMagnetCounts();
  };

  const trimmedQuery = query.trim().toLowerCase();
  const matchesQuery = (m: AdminMember) =>
    !trimmedQuery || m.displayName.toLowerCase().includes(trimmedQuery) || (m.email ?? '').toLowerCase().includes(trimmedQuery);

  const sections = useMemo(
    () =>
      grouped
        .map((g) => ({ ...g, visibleMembers: g.members.filter(matchesQuery) }))
        .filter((g) => (trimmedQuery ? g.visibleMembers.length > 0 : true)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [grouped, trimmedQuery]
  );

  if (!visible) return null;

  if (loading) {
    return (
      <View style={styles.container}>
        <ModalHeader title="MEMBER MANAGER" onBack={onClose} backTestID="close-member-manager" />
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.container}>
        <ModalHeader title="MEMBER MANAGER" onBack={onClose} backTestID="close-member-manager" />
        <BackendErrorNotice message={error} />
      </View>
    );
  }

  if (selected) {
    const selectedBadges = badgesOf(selected);
    const memberJoker = selectedBadges.has('joker');
    const groupTitle = MEMBER_GROUPS.find((g) => g.key === selected.group)?.title ?? 'FREE ACCOUNTS';
    return (
      <View style={styles.container}>
        <ModalHeader title={selected.displayName} onBack={() => setSelected(null)} backTestID="member-detail-back" />
        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          {!!selected.email && <Text style={styles.detailEmail}>{selected.email}</Text>}
          <Text style={[styles.planLabel, { marginTop: 12 }]}>PLAN</Text>
          <View style={styles.planRow}>
            <Text style={styles.planValue}>{groupTitle}</Text>
            {selected.founding && (
              <View style={styles.foundingTag}>
                <Text style={styles.foundingTagText}>FOUNDING</Text>
              </View>
            )}
          </View>
          {!!selected.statusLabel && (
            <Text style={[styles.statusText, { color: statusColor(selected.statusKind) }]}>{selected.statusLabel}</Text>
          )}
          <Text style={styles.joinDate}>MEMBER SINCE {formatJoinDate(selected.createdAt)}</Text>

          <Text style={[styles.planLabel, styles.badgesLabel]}>BADGES</Text>
          <View style={styles.badgeGrid}>
            {visibleBadgeDefs(founding50.isLive || selected.founding || selectedBadges.has('founding_50'), selectedBadges.has('og')).map(
              (def) => {
                const earned = selectedBadges.has(def.id);
                return (
                  <View key={def.id} style={styles.badgeCell}>
                    <BadgeIcon
                      id={def.id}
                      earned={earned}
                      size={44}
                      legacyMilestone={def.id === 'legacy' ? badges.getLegacyMilestone(selected.displayName) : undefined}
                    />
                    <Text style={styles.badgeCellLabel} numberOfLines={2}>
                      {def.name}
                    </Text>
                  </View>
                );
              }
            )}
          </View>

          <View style={styles.grantRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.grantTitle}>THE JOKER</Text>
              <Text style={styles.grantSubtext}>Verified physical Deck of WODs owner.</Text>
              <View style={styles.jokerSaveConfirmWrap}>
                <SaveConfirmation state={jokerSaveConfirm.state} errorMessage={jokerSaveConfirm.errorMessage} />
              </View>
            </View>
            <Pressable
              style={[styles.grantButton, memberJoker && styles.revokeButton]}
              onPress={async () => {
                jokerSaveConfirm.start();
                const { error: grantError } = memberJoker
                  ? await badges.revokeJoker(selected.id)
                  : await badges.grantJoker(selected.id);
                if (grantError) {
                  jokerSaveConfirm.fail(grantError);
                  return;
                }
                jokerSaveConfirm.succeed();
              }}
              testID={memberJoker ? 'revoke-joker-button' : 'grant-joker-button'}
            >
              <Text style={[styles.grantButtonText, memberJoker && styles.revokeButtonText]}>
                {memberJoker ? 'REVOKE' : 'GRANT'}
              </Text>
            </Pressable>
          </View>

          <View style={styles.grantRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.grantTitle}>GROUP CHAT</Text>
              <Text style={styles.grantSubtext}>
                {selected.groupChatMuted ? 'Posting is turned off for this member.' : 'This member can post normally.'}
              </Text>
              <View style={styles.jokerSaveConfirmWrap}>
                <SaveConfirmation state={muteSaveConfirm.state} errorMessage={muteSaveConfirm.errorMessage} />
              </View>
            </View>
            <Pressable
              style={[styles.grantButton, selected.groupChatMuted && styles.revokeButton]}
              onPress={async () => {
                muteSaveConfirm.start();
                const nextMuted = !selected.groupChatMuted;
                const { error: muteError } = await setMemberMuted(selected.id, nextMuted);
                if (muteError) {
                  muteSaveConfirm.fail(muteError);
                  return;
                }
                setSelected((prev) => (prev ? { ...prev, groupChatMuted: nextMuted } : prev));
                muteSaveConfirm.succeed();
              }}
              testID={selected.groupChatMuted ? 'unmute-group-chat-button' : 'mute-group-chat-button'}
            >
              <Text style={[styles.grantButtonText, selected.groupChatMuted && styles.revokeButtonText]}>
                {selected.groupChatMuted ? 'UNMUTE' : 'MUTE'}
              </Text>
            </Pressable>
          </View>

          <View style={styles.grantRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.grantTitle}>LEGACY STARTING COUNT</Text>
              <Text style={styles.grantSubtext}>
                Classes this member took before this app existed — added to their real in-app bookings for LEGACY.
              </Text>
              <TextInput
                style={styles.legacyInput}
                value={legacyDraft}
                onChangeText={setLegacyDraft}
                keyboardType="number-pad"
                placeholder="0"
                placeholderTextColor={colors.textMuted}
                testID="legacy-starting-count-input"
              />
              <View style={styles.jokerSaveConfirmWrap}>
                <SaveConfirmation state={legacySaveConfirm.state} errorMessage={legacySaveConfirm.errorMessage} />
              </View>
            </View>
            <Pressable
              style={styles.grantButton}
              onPress={async () => {
                const parsed = Math.max(0, Math.trunc(Number(legacyDraft)));
                if (!Number.isFinite(parsed)) {
                  legacySaveConfirm.fail('Enter a whole number.');
                  return;
                }
                legacySaveConfirm.start();
                const { error: countError } = await setLegacyStartingCount(selected.id, parsed);
                if (countError) {
                  legacySaveConfirm.fail(countError);
                  return;
                }
                setSelected((prev) => (prev ? { ...prev, legacyStartingCount: parsed } : prev));
                setLegacyDraft(String(parsed));
                legacySaveConfirm.succeed();
              }}
              testID="save-legacy-starting-count"
            >
              <Text style={styles.grantButtonText}>SAVE</Text>
            </Pressable>
          </View>

          <View style={styles.grantRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.grantTitle}>CLASS PACK BALANCE</Text>
              <Text style={styles.grantSubtext}>
                For migrating an existing Somble member — sets their real class-pack credits, a fresh 1-year expiry
                from today, no payment attached. They book and cancel against it exactly like a purchased pack.
              </Text>
              <TextInput
                style={styles.legacyInput}
                value={packDraft}
                onChangeText={setPackDraft}
                keyboardType="number-pad"
                placeholder="0"
                placeholderTextColor={colors.textMuted}
                testID="pack-credits-input"
              />
              <View style={styles.jokerSaveConfirmWrap}>
                <SaveConfirmation state={packSaveConfirm.state} errorMessage={packSaveConfirm.errorMessage} />
              </View>
            </View>
            <Pressable
              style={styles.grantButton}
              onPress={async () => {
                const parsed = Math.max(0, Math.trunc(Number(packDraft)));
                if (!Number.isFinite(parsed)) {
                  packSaveConfirm.fail('Enter a whole number.');
                  return;
                }
                packSaveConfirm.start();
                const { error: packError } = await setPackCredits(selected.id, parsed);
                if (packError) {
                  packSaveConfirm.fail(packError);
                  return;
                }
                setSelected((prev) => (prev ? { ...prev, packCreditsRemaining: parsed } : prev));
                setPackDraft(String(parsed));
                packSaveConfirm.succeed();
              }}
              testID="save-pack-credits"
            >
              <Text style={styles.grantButtonText}>SAVE</Text>
            </Pressable>
          </View>
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ModalHeader title="MEMBER MANAGER" onBack={onClose} backTestID="close-member-manager" />
      <View style={styles.countsCard} testID="member-manager-counts">
        <Text style={styles.countsTotal} testID="member-manager-total-count">
          TOTAL MEMBERS: {counts.total}
        </Text>
        <View style={styles.countsSplitRow}>
          <Text style={styles.countsSplitItem} testID="member-manager-crew-count">
            THE CREW: {counts.crew}
          </Text>
          <Text style={styles.countsSplitItem} testID="member-manager-dockside-count">
            DOCKSIDE: {counts.dockside}
          </Text>
        </View>
      </View>
      <View style={styles.leadMagnetCard} testID="lead-magnet-counts">
        <Text style={styles.leadMagnetLabel}>LEAD MAGNET</Text>
        <View style={styles.countsSplitRow}>
          <Text style={styles.countsSplitItem} testID="lead-magnet-today-count">
            TODAY: {leadMagnetCounts.today}
          </Text>
          <Text style={styles.countsSplitItem} testID="lead-magnet-week-count">
            THIS WEEK: {leadMagnetCounts.thisWeek}
          </Text>
          <Text style={styles.countsSplitItem} testID="lead-magnet-all-time-count">
            ALL TIME: {leadMagnetCounts.allTime}
          </Text>
          <Text
            style={[styles.countsSplitItem, leadMagnetCounts.failed > 0 && styles.leadMagnetFailedCount]}
            testID="lead-magnet-failed-count"
          >
            FAILED: {leadMagnetCounts.failed}
          </Text>
        </View>
        {leadMagnetCounts.failed > 0 && (
          <Pressable
            style={[styles.resyncButton, resyncState === 'running' && styles.disabled]}
            disabled={resyncState === 'running'}
            onPress={runResync}
            testID="lead-magnet-resync-button"
          >
            <Text style={styles.resyncButtonText}>{resyncState === 'running' ? 'RESYNCING...' : 'RESYNC FAILED SIGNUPS'}</Text>
          </Pressable>
        )}
        {resyncState === 'done' && (
          <Text style={styles.resyncResultSuccess} testID="lead-magnet-resync-success">
            {resyncResult}
          </Text>
        )}
        {resyncState === 'error' && (
          <Text style={styles.resyncResultError} testID="lead-magnet-resync-error">
            {resyncResult}
          </Text>
        )}
      </View>
      <View style={styles.searchWrap}>
        <TextInput
          style={styles.searchInput}
          value={query}
          onChangeText={setQuery}
          placeholder="Search members by name or email"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          aria-label="Search members"
          testID="member-manager-search"
        />
      </View>
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {sections.length === 0 ? (
          <Text style={styles.emptyText}>No members found.</Text>
        ) : (
          sections.map((section) => (
            <View key={section.key} style={styles.section} testID={`member-group-${section.key}`}>
              <View style={styles.sectionHeaderRow}>
                <Text style={styles.sectionHeaderText}>{section.title}</Text>
                {section.simulated && (
                  <View style={styles.simulatedTag}>
                    <Text style={styles.simulatedTagText}>SIMULATED</Text>
                  </View>
                )}
                <Text style={styles.sectionCount}>{section.members.length}</Text>
              </View>
              {section.visibleMembers.length === 0 ? (
                <Text style={styles.emptySectionText}>No members in this group yet.</Text>
              ) : (
                section.visibleMembers.map((m) => {
                  const earnedIds = badgesOf(m);
                  return (
                    <Pressable
                      key={m.id}
                      style={styles.memberRow}
                      onPress={() => setSelected(m)}
                      testID={`member-row-${m.displayName}`}
                    >
                      <View style={{ flex: 1 }}>
                        <View style={styles.memberNameRow}>
                          <Text style={styles.memberName}>{m.displayName}</Text>
                          {m.founding && (
                            <View style={styles.foundingTag}>
                              <Text style={styles.foundingTagText}>FOUNDING</Text>
                            </View>
                          )}
                        </View>
                        {!!m.email && (
                          <Text style={styles.memberEmail} numberOfLines={1}>
                            {m.email}
                          </Text>
                        )}
                        <Text style={styles.memberMeta}>JOINED {formatJoinDate(m.createdAt)}</Text>
                        {!!m.statusLabel && (
                          <Text style={[styles.memberStatus, { color: statusColor(m.statusKind) }]}>{m.statusLabel}</Text>
                        )}
                        <View style={styles.miniBadgeRow}>
                          {visibleBadgeDefs(founding50.isLive || m.founding || earnedIds.has('founding_50'), earnedIds.has('og')).map((def) => (
                            <BadgeIcon
                              key={def.id}
                              id={def.id}
                              earned={earnedIds.has(def.id)}
                              size={18}
                              legacyMilestone={def.id === 'legacy' ? badges.getLegacyMilestone(m.displayName) : undefined}
                            />
                          ))}
                        </View>
                      </View>
                    </Pressable>
                  );
                })
              )}
            </View>
          ))
        )}
      </ScrollView>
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
  // SMALL ROUND -- TOTAL MEMBERS / THE CREW / DOCKSIDE, read straight off
  // admin_list_members()'s own has_full_access column (migration_042,
  // itself calling the real has_full_content_access() rather than a
  // second, possibly-drifted re-derivation). Admin's own row is already
  // excluded by countMembers() before this ever renders.
  countsCard: {
    paddingHorizontal: 20,
    marginBottom: 14,
  },
  countsTotal: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 20,
    letterSpacing: 0.5,
  },
  countsSplitRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 18,
    rowGap: 4,
    marginTop: 4,
  },
  countsSplitItem: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 13,
    letterSpacing: 0.5,
  },
  // LEAD MAGNET ROUND -- the KB Size Guide landing page's own signup
  // counts, read live from lead_magnet_signup_counts() (migration_051).
  // Same card shape as countsCard just above, so the two read as one
  // family of admin stats rather than two different visual languages.
  leadMagnetCard: {
    paddingHorizontal: 20,
    marginBottom: 14,
  },
  leadMagnetLabel: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 20,
    letterSpacing: 0.5,
  },
  // FIX ROUND -- real failures must be visible, per the brief's own item
  // 3, so FAILED gets a distinct color the moment it's nonzero, rather
  // than reading as just another neutral stat alongside TODAY/THIS WEEK/
  // ALL TIME.
  leadMagnetFailedCount: {
    color: colors.scoreboardRed,
    fontFamily: fonts.labelBold,
  },
  resyncButton: {
    backgroundColor: colors.green,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 10,
  },
  resyncButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  resyncResultSuccess: {
    color: colors.green,
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    marginTop: 8,
  },
  resyncResultError: {
    color: colors.playingCardRed,
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    marginTop: 8,
  },
  disabled: {
    opacity: 0.6,
  },
  searchWrap: {
    paddingHorizontal: 20,
    marginBottom: 8,
  },
  searchInput: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 16,
  },
  body: {
    paddingHorizontal: 20,
    paddingBottom: 40,
  },
  section: {
    marginBottom: 22,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
    gap: 8,
  },
  sectionHeaderText: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 16,
    letterSpacing: 0.5,
  },
  simulatedTag: {
    backgroundColor: colors.hairline,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  simulatedTagText: {
    color: colors.textMuted,
    fontFamily: fonts.labelBold,
    fontSize: 9,
    letterSpacing: 0.5,
  },
  sectionCount: {
    marginLeft: 'auto',
    color: colors.textMuted,
    fontFamily: fonts.bodyBold,
    fontSize: 13,
  },
  emptySectionText: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
    fontStyle: 'italic',
    paddingVertical: 4,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginBottom: 8,
  },
  memberNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  memberName: {
    color: colors.text,
    fontFamily: fonts.bodyBold,
    fontSize: 15,
  },
  memberEmail: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 12,
    marginTop: 2,
  },
  memberMeta: {
    color: colors.textMuted,
    fontFamily: fonts.label,
    fontSize: 11,
    letterSpacing: 0.3,
    marginTop: 2,
  },
  memberStatus: {
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    letterSpacing: 0.3,
    marginTop: 4,
  },
  foundingTag: {
    backgroundColor: colors.gold,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  foundingTagText: {
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 9,
    letterSpacing: 0.5,
  },
  miniBadgeRow: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 8,
  },
  emptyText: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 14,
    textAlign: 'center',
    marginTop: 24,
  },
  detailEmail: {
    color: colors.textMuted,
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
  },
  planLabel: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 1,
    marginBottom: 4,
  },
  planRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  planValue: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 22,
    letterSpacing: 0.5,
  },
  statusText: {
    fontFamily: fonts.labelSemiBold,
    fontSize: 13,
    letterSpacing: 0.3,
    marginTop: 4,
  },
  joinDate: {
    color: colors.textMuted,
    fontFamily: fonts.label,
    fontSize: 12,
    letterSpacing: 0.5,
    marginTop: 4,
  },
  badgesLabel: {
    marginTop: 20,
    marginBottom: 12,
  },
  badgeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-start',
    gap: 18,
  },
  badgeCell: {
    width: 64,
    alignItems: 'center',
  },
  badgeCellLabel: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 9,
    letterSpacing: 0.3,
    textAlign: 'center',
    marginTop: 6,
  },
  grantRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    padding: 16,
    marginTop: 24,
  },
  grantTitle: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 18,
    letterSpacing: 0.5,
  },
  jokerSaveConfirmWrap: {
    marginTop: 8,
    alignItems: 'flex-start',
  },
  grantSubtext: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 12,
    marginTop: 2,
  },
  legacyInput: {
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 16,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 10,
    width: 100,
  },
  grantButton: {
    backgroundColor: colors.green,
    borderRadius: 10,
    paddingHorizontal: 18,
    paddingVertical: 11,
  },
  revokeButton: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  grantButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 1,
  },
  revokeButtonText: {
    color: colors.textMuted,
  },
});

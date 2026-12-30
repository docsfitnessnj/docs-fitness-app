import { useCallback, useEffect, useMemo, useState } from 'react';
import { isBackendUnavailableError, supabase } from './supabaseClient';

export type MemberGroupKey =
  | 'admin'
  | 'founding'
  | 'monthly_online'
  | 'annual_online'
  | 'monthly_unlimited'
  | 'ten_pack'
  | 'drop_in'
  | 'free';

export type AdminMemberStatusKind = 'trial' | 'active' | 'canceling' | 'canceled' | 'none';

export type AdminMember = {
  id: string;
  displayName: string;
  email: string | null;
  howTrain: 'online' | 'boathouse' | null;
  createdAt: number;
  isAdmin: boolean;
  founding: boolean;
  group: MemberGroupKey;
  statusKind: AdminMemberStatusKind;
  statusLabel: string | null;
  groupChatMuted: boolean;
  // LEGACY badge (Round 45) — classes this member took on the old,
  // pre-app system, admin-editable here. Added to their real in-app
  // class_bookings count for the badge's lifetime total.
  legacyStartingCount: number;
  // Round 65 Part 3.2 — the real balance on this member's own
  // admin-granted class pack row (migration_035), for migrating existing
  // Somble members. 0 if one was never granted.
  packCreditsRemaining: number;
  // SMALL ROUND (migration_042) — the real has_full_content_access()
  // result for this member, read straight off admin_list_members() rather
  // than re-derived here from sub_status/is_admin a second time. Drives
  // the THE CREW / DOCKSIDE split at the top of the screen.
  hasFullAccess: boolean;
};

// SMALL ROUND — the roster's own real total/crew/dockside counts, with
// Doc's own admin row excluded (she's the one looking at this screen, not
// a member of either group). Exported so the screen's own derivation
// stays this one function, not a second, possibly-drifted reimplementation.
export type MemberCounts = { total: number; crew: number; dockside: number };

export function countMembers(members: AdminMember[]): MemberCounts {
  const real = members.filter((m) => !m.isAdmin);
  const crew = real.filter((m) => m.hasFullAccess).length;
  return { total: real.length, crew, dockside: real.length - crew };
}

// ADMIN first, then the 7 plan sections Member Manager groups the roster into, in the exact order
// Doc wants them shown, each carrying its own header copy. Monthly
// Unlimited and 10 Class Pack are both real, Stripe-backed plans as of
// round two (see profiles.in_person_plan / the stripe-webhook Edge
// Function) — only DROP IN AND GUESTS stays flagged `simulated`: Drop In
// is a real $25-per-class charge, but never a persistent plan a member is
// grouped under here (see MembershipContext — 'drop_in' is only ever the
// account's actual tier during Doc's own dev-preview).
export const MEMBER_GROUPS: { key: MemberGroupKey; title: string; simulated?: boolean }[] = [
  { key: 'admin', title: 'ADMIN' },
  { key: 'founding', title: 'MONTHLY (ONLINE) FOUNDING 50' },
  { key: 'monthly_online', title: 'MONTHLY (ONLINE)' },
  { key: 'annual_online', title: 'ANNUAL (ONLINE)' },
  { key: 'monthly_unlimited', title: 'MONTHLY UNLIMITED (IN PERSON)' },
  { key: 'ten_pack', title: '10 CLASS PACK (IN PERSON)' },
  { key: 'drop_in', title: 'DROP IN AND GUESTS', simulated: true },
  { key: 'free', title: 'FREE ACCOUNTS' },
];

type Row = {
  id: string;
  display_name: string | null;
  email: string | null;
  how_train: 'online' | 'boathouse' | null;
  in_person_plan: 'monthly_unlimited' | 'ten_pack' | 'drop_in' | null;
  is_admin: boolean;
  created_at: string;
  founding_member: boolean;
  sub_status: string | null;
  // SOMBLE SWITCHOVER ROUND: widened to include 'in_person_monthly' -- the
  // real admin_list_members() SQL has always returned s.plan with no
  // filter at all, so a real in-person Monthly Unlimited subscription
  // (switchover or not) was already reaching this type, just previously
  // narrowed away from it and silently miscategorized by mapRow() below
  // (now fixed).
  sub_plan: 'monthly' | 'annual' | 'founding' | 'in_person_monthly' | null;
  sub_current_period_end: string | null;
  sub_trial_end: string | null;
  sub_cancel_at_period_end: boolean | null;
  group_chat_muted: boolean | null;
  legacy_starting_count: number | null;
  pack_credits_remaining: number | null;
  has_full_access: boolean | null;
};

function formatDate(iso: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).toUpperCase();
}

// The real subscriptions table is the only truth for online plan + status —
// never any simulated/local flag (see supabase/setup.sql's admin_list_members
// and SubscriptionContext). In-person plan grouping comes from
// profiles.in_person_plan, which the Stripe webhook now keeps in sync for
// real (Monthly Unlimited while that subscription is active, 10 Class Pack
// the moment a pack is purchased) — see enforce_in_person_plan_service_role_only()
// in setup.sql, which locks the column to the webhook's service-role key
// alone. A member only ever lands in exactly one group, so the FOUNDING tag
// is tied 1:1 to `group === 'founding'` rather than the historical
// founding_fifty_members row alone — a founding member whose subscription
// has fully ended moves to FREE ACCOUNTS like any other lapsed member.
function mapRow(row: Row): AdminMember {
  const status = row.sub_status;
  const onlineActive = status === 'trialing' || status === 'active';

  let group: MemberGroupKey;
  let statusKind: AdminMemberStatusKind;
  let statusLabel: string | null = null;

  // SOMBLE SWITCHOVER ROUND: in-person Monthly Unlimited is checked FIRST,
  // regardless of its own real Stripe status -- before this fix, ANY
  // in-person Monthly Unlimited subscription (switchover or not) with a
  // real `sub_status` of 'trialing'/'active' fell into the generic
  // onlineActive branch below, since it never checked the plan at all --
  // landing every in-person member under MONTHLY (ONLINE) instead of
  // MONTHLY UNLIMITED (IN PERSON), and, for a switchover member whose
  // deferred-charge period genuinely reports 'trialing', showing a
  // "TRIAL · ENDS ..." label that's flatly wrong for an app rule that says
  // these members must never be shown as on a trial anywhere. Both bugs
  // are the same shape, fixed the same way: always group an in-person
  // Monthly Unlimited subscription correctly, with a plain ACTIVE status,
  // never a trial label.
  if (row.sub_plan === 'in_person_monthly' && onlineActive) {
    group = 'monthly_unlimited';
    statusKind = 'active';
  } else if (onlineActive) {
    group = row.sub_plan === 'founding' ? 'founding' : row.sub_plan === 'annual' ? 'annual_online' : 'monthly_online';
    if (status === 'trialing') {
      statusKind = 'trial';
      statusLabel = `TRIAL · ENDS ${formatDate(row.sub_trial_end)}`;
    } else if (row.sub_cancel_at_period_end) {
      statusKind = 'canceling';
      statusLabel = `CANCELS ON ${formatDate(row.sub_current_period_end)}`;
    } else {
      statusKind = 'active';
      statusLabel = `ACTIVE · RENEWS ${formatDate(row.sub_current_period_end)}`;
    }
  } else if (row.in_person_plan === 'monthly_unlimited') {
    group = 'monthly_unlimited';
    statusKind = 'active';
  } else if (row.in_person_plan === 'ten_pack') {
    group = 'ten_pack';
    statusKind = 'active';
  } else if (row.in_person_plan === 'drop_in') {
    group = 'drop_in';
    statusKind = 'active';
  } else {
    group = 'free';
    if (status === 'canceled') {
      statusKind = 'canceled';
      statusLabel = `CANCELED${row.sub_current_period_end ? ` · ${formatDate(row.sub_current_period_end)}` : ''}`;
    } else {
      statusKind = 'none';
    }
  }

  // Admins are not on a plan. They get their own section, never a member's.
  if (row.is_admin) group = 'admin';

  return {
    id: row.id,
    displayName: row.display_name?.trim() || 'Member',
    email: row.email,
    howTrain: row.how_train,
    createdAt: new Date(row.created_at).getTime(),
    isAdmin: row.is_admin,
    founding: group === 'founding',
    group,
    statusKind,
    statusLabel,
    groupChatMuted: row.group_chat_muted ?? false,
    legacyStartingCount: row.legacy_starting_count ?? 0,
    packCreditsRemaining: row.pack_credits_remaining ?? 0,
    hasFullAccess: row.has_full_access ?? false,
  };
}

// Doc's Member Manager roster — one RPC call joining profiles, real email,
// Founding 50 membership, and the real Stripe-backed subscriptions row (see
// admin_list_members() in supabase/setup.sql). Returns zero rows for a
// non-admin caller rather than erroring.
export function useAdminMembers(active: boolean) {
  const [members, setMembers] = useState<AdminMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    const { data, error: rpcError } = await supabase.rpc('admin_list_members');
    if (rpcError) {
      setError(isBackendUnavailableError(rpcError) ? "Can't load members right now." : rpcError.message);
      return;
    }
    setError(null);
    setMembers(((data ?? []) as Row[]).map(mapRow));
  }, []);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    setLoading(true);
    refetch().finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [active, refetch]);

  const grouped = useMemo(
    () =>
      MEMBER_GROUPS.map((g) => ({
        ...g,
        members: members.filter((m) => m.group === g.key),
      })),
    [members]
  );

  const counts = useMemo(() => countMembers(members), [members]);

  // Doc's Group Chat mute toggle — same admin-writes-another-profile path as
  // badge grants, allowed by migration_012.sql's "admin can update any
  // profile" policy. Live for the muted member within seconds regardless
  // (see useGroupChat's own realtime subscription on their row) — this is
  // just what makes Member Manager's own view reflect the change instantly
  // too, without waiting on a full roster refetch.
  const setMemberMuted = async (id: string, muted: boolean): Promise<{ error: string | null }> => {
    const { error: updateError } = await supabase.from('profiles').update({ group_chat_muted: muted }).eq('id', id);
    if (updateError) return { error: updateError.message };
    setMembers((prev) => prev.map((m) => (m.id === id ? { ...m, groupChatMuted: muted } : m)));
    return { error: null };
  };

  // LEGACY badge (Round 45) — same shape as setMemberMuted above, allowed
  // by migration_029.sql's "admin can update any profile" policy; the
  // profiles_legacy_starting_count_admin_only trigger is the real
  // enforcement that this column is admin-only, regardless of what a
  // non-admin client might try to send.
  const setLegacyStartingCount = async (id: string, count: number): Promise<{ error: string | null }> => {
    const { error: updateError } = await supabase.from('profiles').update({ legacy_starting_count: count }).eq('id', id);
    if (updateError) return { error: updateError.message };
    setMembers((prev) => prev.map((m) => (m.id === id ? { ...m, legacyStartingCount: count } : m)));
    return { error: null };
  };

  // Round 65 Part 3.2 — migrating an existing Somble member's remaining
  // class-pack balance. Unlike the plain profile-column writes above, this
  // has to go through a real security-definer RPC (migration_035): there's
  // no insert/update policy on class_packs for `authenticated` at all, by
  // design (migration_019) — the function's own admin check is the real
  // gate, not RLS.
  const setPackCredits = async (id: string, credits: number): Promise<{ error: string | null }> => {
    const { error: rpcError } = await supabase.rpc('admin_grant_class_pack_credits', {
      p_user_id: id,
      p_credits: credits,
    });
    if (rpcError) return { error: rpcError.message };
    setMembers((prev) => prev.map((m) => (m.id === id ? { ...m, packCreditsRemaining: credits } : m)));
    return { error: null };
  };

  return { members, grouped, counts, loading, error, refetch, setMemberMuted, setLegacyStartingCount, setPackCredits };
}

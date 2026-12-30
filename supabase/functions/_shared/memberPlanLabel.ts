import { getSupabaseAdmin } from './supabaseAdmin.ts';

type SupabaseAdmin = ReturnType<typeof getSupabaseAdmin>;

// Round 76: a server-side mirror of src/context/MembershipContext.tsx's
// own exported planLabel(tier) -- that function's own comment already
// names its intended use ("the admin roster / booking notifications").
// This does NOT replicate the client's own `isAdminPreview`/`setDevTier`
// branch at all -- that's Doc's own local dev-preview toggle, pure
// client-side state that never touches the database, and irrelevant here
// since this always asks about a real booking member's own real server
// truth. Every other branch below mirrors that function's real precedence
// exactly: a real admin always reads "Admin" regardless of what else is
// true; otherwise the richest ACTIVE plan wins (trialing, then the two
// 'active'-with-a-specific-plan cases, then any other 'active' plan),
// falling through to an active class pack, and finally "Online (Free)"
// for everyone else.
export async function deriveMemberPlanLabel(admin: SupabaseAdmin, userId: string): Promise<string> {
  const [{ data: profile }, { data: subscription }, { data: packs }] = await Promise.all([
    admin.from('profiles').select('is_admin').eq('id', userId).maybeSingle(),
    admin.from('subscriptions').select('status, plan').eq('user_id', userId).maybeSingle(),
    admin.from('class_packs').select('credits_remaining, expires_at').eq('user_id', userId),
  ]);

  if (profile?.is_admin) return 'Admin';

  const status = subscription?.status ?? null;
  const plan = subscription?.plan ?? null;
  // Before the trial line: a member from Somble is trialing until their paid
  // through date, and is a full Monthly Unlimited member all along.
  if (plan === 'in_person_monthly' && (status === 'active' || status === 'trialing')) return 'Monthly Unlimited';
  if (status === 'trialing') return 'Online Trial';
  if (status === 'active' && plan === 'founding') return 'The Founding 50';
  if (status === 'active') return 'Online Member';

  const now = Date.now();
  const hasActivePack = (packs ?? []).some(
    (p: { credits_remaining: number; expires_at: string }) => p.credits_remaining > 0 && new Date(p.expires_at).getTime() > now
  );
  if (hasActivePack) return '10 Class Pack';

  return 'Online (Free)';
}

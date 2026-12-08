import { supabase } from './supabaseClient';

export type SwitchoverMatch = {
  id: string;
  // ISO timestamp, already Eastern-noon-adjusted server side -- see
  // switchover_find_match_for_me() in migration_053.sql. Null for a match
  // with no saved paid_through date at all.
  paidThroughNoonEt: string | null;
  discount: 'none' | 'family' | 'hybrid';
  credits: number | null;
};

type RpcRow = {
  id: string;
  paid_through_noon_et: string | null;
  discount: string;
  credits: number | null;
};

// SOMBLE SWITCHOVER ROUND: the one client-side read of
// switchover_find_match_for_me() (migration_053) -- auth.uid()-scoped, so
// it can only ever return THIS signed-in account's own match, never
// anyone else's, and only ever a row that isn't already done. Used purely
// to decide copy (the checkout confirmation, the success screen) before a
// real checkout starts -- create-checkout re-checks this exact same thing
// itself, server side, as the real source of truth for what actually
// happens; a client that somehow read this wrong can never grant itself
// anything it isn't actually eligible for.
export async function checkSwitchoverMatch(type: 'monthly' | 'class_pack'): Promise<SwitchoverMatch | null> {
  const { data, error } = await supabase.rpc('switchover_find_match_for_me', { p_type: type });
  if (error) {
    console.error('checkSwitchoverMatch: RPC failed', error);
    return null;
  }
  const rows = (data ?? []) as RpcRow[];
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    paidThroughNoonEt: row.paid_through_noon_et,
    discount: row.discount as SwitchoverMatch['discount'],
    credits: row.credits,
  };
}

// The brief's own exact wording, reused wherever this round shows the
// deferred-first-charge copy -- the checkout confirmation and the success
// screen alike, so the two never say it two different ways. Null when
// there's no real deferral to describe (no saved paid_through date at
// all, or it's already today/past) -- exactly mirroring create-checkout's
// own `paidThroughMs > Date.now()` check, so the copy only ever claims a
// delay the real checkout is actually going to apply. A null here means
// the caller should fall back to its own ordinary, non-switchover copy.
export function switchoverWelcomeLine(paidThroughNoonEt: string | null): string | null {
  if (!paidThroughNoonEt) return null;
  const ms = new Date(paidThroughNoonEt).getTime();
  if (!(ms > Date.now())) return null;
  const date = new Date(paidThroughNoonEt).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
  return `Welcome over from Somble. Your card won't be charged until ${date}.`;
}

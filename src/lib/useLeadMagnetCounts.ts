import { useEffect, useState } from 'react';
import { supabase } from './supabaseClient';

// LEAD MAGNET ROUND: Member Manager's own small LEAD MAGNET count, reading
// migration_051's admin-gated lead_magnet_signup_counts() RPC directly --
// the one way anything outside the lead-magnet-signup Edge Function's own
// service-role client ever sees this data at all (the raw
// lead_magnet_signups table has no policy granting anon/authenticated
// access, including a signed-in member's own). A non-admin call returns
// zero rows (the function's own `if not is_admin then return;` branch),
// which this hook reads the same as "nothing to show yet" rather than an
// error -- this screen is admin-only to begin with, so that branch should
// never actually be reached in practice.
export type LeadMagnetCounts = { today: number; thisWeek: number; allTime: number };

const ZERO_COUNTS: LeadMagnetCounts = { today: 0, thisWeek: 0, allTime: 0 };

export function useLeadMagnetCounts(active: boolean) {
  const [counts, setCounts] = useState<LeadMagnetCounts>(ZERO_COUNTS);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const { data } = await supabase.rpc('lead_magnet_signup_counts');
        if (cancelled) return;
        const row = Array.isArray(data) ? data[0] : null;
        setCounts(
          row
            ? { today: Number(row.today) || 0, thisWeek: Number(row.this_week) || 0, allTime: Number(row.all_time) || 0 }
            : ZERO_COUNTS
        );
      } catch {
        if (!cancelled) setCounts(ZERO_COUNTS);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [active]);

  return { counts, loading };
}

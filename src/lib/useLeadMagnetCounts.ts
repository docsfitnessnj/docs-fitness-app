import { useCallback, useEffect, useState } from 'react';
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
//
// FIX ROUND: a fourth number, `failed` -- a real signup that never fully
// landed in the Resend segment and/or never actually got the guide email
// (migration_052's own contact_synced/email_sent columns). `refetch` lets
// the RESYNC FAILED SIGNUPS button pull the real, just-updated numbers
// right after it runs, instead of Doc having to close and reopen this
// screen to see FAILED drop back to zero.
export type LeadMagnetCounts = { today: number; thisWeek: number; allTime: number; failed: number };

const ZERO_COUNTS: LeadMagnetCounts = { today: 0, thisWeek: 0, allTime: 0, failed: 0 };

export function useLeadMagnetCounts(active: boolean) {
  const [counts, setCounts] = useState<LeadMagnetCounts>(ZERO_COUNTS);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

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
            ? {
                today: Number(row.today) || 0,
                thisWeek: Number(row.this_week) || 0,
                allTime: Number(row.all_time) || 0,
                failed: Number(row.failed) || 0,
              }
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
  }, [active, refreshKey]);

  const refetch = useCallback(() => setRefreshKey((k) => k + 1), []);

  return { counts, loading, refetch };
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { isBackendUnavailableError, supabase } from './supabaseClient';
import { ParsedSwitchoverRow } from './switchoverParser';

export type SwitchoverSignupStatus = 'not_signed_up' | 'signed_up' | 'done';

export type SwitchoverRow = {
  id: string;
  email: string;
  name: string;
  type: 'monthly' | 'class_pack';
  paidThrough: string | null;
  discount: 'none' | 'family' | 'hybrid';
  credits: number | null;
  linkedUserId: string | null;
  linkedDisplayName: string | null;
  done: boolean;
  doneAt: string | null;
  createdAt: string;
  // Live-computed server-side (admin_switchover_status, migration_053) --
  // never a stored column, so it can never go stale the moment someone
  // actually signs up.
  signupStatus: SwitchoverSignupStatus;
  // When Doc ticked that he cancelled this person's old Somble plan.
  sombleCancelledAt: string | null;
};

type Row = {
  id: string;
  email: string;
  name: string;
  type: string;
  paid_through: string | null;
  discount: string;
  credits: number | null;
  linked_user_id: string | null;
  linked_display_name: string | null;
  done: boolean;
  done_at: string | null;
  created_at: string;
  signup_status: string;
  // Missing until migration_078 has run.
  somble_cancelled_at?: string | null;
};

function mapRow(r: Row): SwitchoverRow {
  return {
    id: r.id,
    email: r.email,
    name: r.name,
    type: r.type as 'monthly' | 'class_pack',
    paidThrough: r.paid_through,
    discount: r.discount as 'none' | 'family' | 'hybrid',
    credits: r.credits,
    linkedUserId: r.linked_user_id,
    linkedDisplayName: r.linked_display_name,
    done: r.done,
    doneAt: r.done_at,
    createdAt: r.created_at,
    signupStatus: r.signup_status as SwitchoverSignupStatus,
    sombleCancelledAt: r.somble_cancelled_at ?? null,
  };
}

// Doc's SWITCHOVER admin screen — one RPC for the real roster (migration_053's
// admin_switchover_status(), zero rows back for a non-admin caller), plus
// the two real writes: a bulk CSV replace, and manually linking a row to an
// existing member (which also runs the real class-pack grant immediately,
// server-side, for a class_pack row).
export function useSwitchoverList(active: boolean) {
  const [rows, setRows] = useState<SwitchoverRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    const { data, error: rpcError } = await supabase.rpc('admin_switchover_status');
    if (rpcError) {
      setError(isBackendUnavailableError(rpcError) ? "Can't load the switchover list right now." : rpcError.message);
      return;
    }
    setError(null);
    setRows(((data ?? []) as Row[]).map(mapRow));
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

  // "Re-uploading replaces any row that isn't DONE yet" — the real
  // replace-and-preserve-done logic all lives server-side
  // (admin_switchover_replace_pending), so this is just the one RPC call
  // plus a refetch to show the real, new state.
  const replacePending = async (parsedRows: ParsedSwitchoverRow[]): Promise<{ error: string | null }> => {
    const payload = parsedRows.map((r) => ({
      email: r.email,
      name: r.name,
      type: r.type,
      paid_through: r.paidThrough,
      discount: r.discount,
      credits: r.credits == null ? null : String(r.credits),
    }));
    const { error: rpcError } = await supabase.rpc('admin_switchover_replace_pending', { p_rows: payload });
    if (rpcError) return { error: rpcError.message };
    await refetch();
    return { error: null };
  };

  const linkMember = async (rowId: string, userId: string): Promise<{ error: string | null }> => {
    const { error: rpcError } = await supabase.rpc('admin_switchover_link', { p_row_id: rowId, p_user_id: userId });
    if (rpcError) return { error: rpcError.message };
    await refetch();
    return { error: null };
  };

  // The row changes at once and the save follows. Saves go one after another,
  // so two quick taps always end on the second one. If one fails, the row goes
  // back to what the server still has.
  const saves = useRef<Promise<unknown>>(Promise.resolve());
  const lastTap = useRef<Record<string, number>>({});
  const onServer = useRef<Record<string, boolean>>({});
  const setSombleCancelled = useCallback(async (rowId: string, cancelled: boolean): Promise<{ error: string | null }> => {
    const put = (at: string | null) => setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, sombleCancelledAt: at } : r)));
    const tap = (lastTap.current[rowId] ?? 0) + 1;
    lastTap.current[rowId] = tap;
    onServer.current[rowId] ??= !cancelled;
    put(cancelled ? new Date().toISOString() : null);
    const save = saves.current.then(() =>
      supabase.rpc('admin_switchover_set_somble_cancelled', { p_row_id: rowId, p_cancelled: cancelled })
    );
    saves.current = save.then(() => undefined, () => undefined);
    const { error: rpcError } = await save;
    if (!rpcError) onServer.current[rowId] = cancelled;
    if (lastTap.current[rowId] === tap) {
      if (rpcError) put(onServer.current[rowId] ? new Date().toISOString() : null);
      delete onServer.current[rowId];
    }
    if (!rpcError) return { error: null };
    return { error: isBackendUnavailableError(rpcError) ? "Couldn't reach the server. Check your connection and try again." : rpcError.message };
  }, []);

  return { rows, loading, error, refetch, replacePending, linkMember, setSombleCancelled };
}

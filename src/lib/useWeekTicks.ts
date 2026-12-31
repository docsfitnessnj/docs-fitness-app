import { useCallback, useEffect, useRef, useState } from 'react';
import { isBackendUnavailableError, supabase } from './supabaseClient';

export type WeekSlot = 'mon' | 'tue' | 'cow' | 'thu' | 'fri';
type Ticks = Record<string, WeekSlot[]>;

const TABLE = 'scheduled_week_ticks';

// Doc's own checklist on WEEKLY RELEASES: which day bubbles he has ticked in
// each week. A row in the table is a tick. It has nothing to do with videos.
export function useWeekTicks() {
  const [ticks, setTicks] = useState<Ticks>({});
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    let gone = false;
    supabase
      .from(TABLE)
      .select('week_id, slot')
      .then(({ data, error }) => {
        if (gone) return;
        const next: Ticks = {};
        for (const row of (data ?? []) as { week_id: string; slot: WeekSlot }[]) (next[row.week_id] ??= []).push(row.slot);
        setTicks(next);
        setLoadFailed(!!error);
        setLoaded(true);
      });
    return () => {
      gone = true;
    };
  }, []);

  // The bubble changes at once and the save follows. Saves go one after
  // another, so two quick taps always end on the second one. If one fails, the
  // bubble goes back to what the server still has.
  const saves = useRef<Promise<unknown>>(Promise.resolve());
  const lastTap = useRef<Record<string, number>>({});
  const onServer = useRef<Record<string, boolean>>({});
  const setTicked = useCallback(async (weekId: string, slot: WeekSlot, ticked: boolean): Promise<string | null> => {
    const key = `${weekId} ${slot}`;
    const put = (on: boolean) =>
      setTicks((prev) => {
        const others = (prev[weekId] ?? []).filter((s) => s !== slot);
        return { ...prev, [weekId]: on ? [...others, slot] : others };
      });
    const tap = (lastTap.current[key] ?? 0) + 1;
    lastTap.current[key] = tap;
    onServer.current[key] ??= !ticked;
    put(ticked);
    const save = saves.current.then(async () =>
      ticked
        ? supabase.from(TABLE).upsert({ week_id: weekId, slot }, { onConflict: 'week_id,slot', ignoreDuplicates: true })
        : supabase.from(TABLE).delete().eq('week_id', weekId).eq('slot', slot)
    );
    saves.current = save.then(() => undefined, () => undefined);
    const { error } = await save;
    if (!error) onServer.current[key] = ticked;
    if (lastTap.current[key] === tap) {
      if (error) put(onServer.current[key]);
      delete onServer.current[key];
    }
    if (!error) return null;
    return isBackendUnavailableError(error) ? "Couldn't reach the server. Check your connection and try again." : error.message;
  }, []);

  return { ticks, loaded, loadFailed, setTicked };
}

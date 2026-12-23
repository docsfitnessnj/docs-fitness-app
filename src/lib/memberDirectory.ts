import { useSyncExternalStore } from 'react';
import { supabase } from './supabaseClient';

// CHECKPOINT 8 TUNE UP 14, item 6 -- every member's name and photo, read
// once and shared by the @mention picker and by the text that shows a
// mention in green. Any signed in member can already read these columns.
export type DirectoryMember = { id: string; name: string; avatarUrl: string | null };

const PAGE = 1000;
const STALE_AFTER_MS = 5 * 60000;

let members: DirectoryMember[] = [];
let loadedAt = 0;
let inFlight = false;
const listeners = new Set<() => void>();

export function loadMemberDirectory() {
  if (inFlight || Date.now() - loadedAt < STALE_AFTER_MS) return;
  inFlight = true;
  void (async () => {
    try {
      const next: DirectoryMember[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase
          .from('profiles')
          .select('id, display_name, avatar_url')
          .order('id')
          .range(from, from + PAGE - 1);
        if (error) throw error;
        for (const row of data ?? []) {
          const name = row.display_name?.trim();
          if (row.id && name) next.push({ id: row.id, name, avatarUrl: row.avatar_url ?? null });
        }
        if (!data || data.length < PAGE) break;
      }
      members = next;
    } catch (e) {
      console.warn('[memberDirectory] load failed', e);
    } finally {
      // Set on failure too, so text on screen can never retry in a loop.
      loadedAt = Date.now();
      inFlight = false;
      listeners.forEach((l) => l());
    }
  })();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const useMemberDirectory = () => useSyncExternalStore(subscribe, () => members, () => members);

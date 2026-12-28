import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { clearDraft, DraftSource, dropSavedDrafts, LogDraft } from './logDrafts';
import { ViewableMedia } from './media';
import { describeChatFailure, isBackendUnavailableError, supabase } from './supabaseClient';
import { showUndoToast } from './undoToast';
import { uploadMedia } from './uploadMedia';
import { keepSame } from './keepSame';

// Every saved log is its own row in `wod_completions` or `deck_completions`
// (CHECKPOINT 8 TUNE UP 17). A row is only ever changed or deleted by its own
// id, never by the day or card it belongs to, because several rows can share
// one. This is the one place both tables are read and written.
const TABLES = {
  wod: { name: 'wod_completions', key: 'day_key', extra: 'workout_title, date_label, workout_timestamp, ' },
  deck: { name: 'deck_completions', key: 'card_id', extra: '' },
};

const RESULT_COLUMNS = 'id, rounds, reps, time_taken, kettlebell_kg, notes, media_url, media_type, is_pb, edited_at, completed_at';

export type AttemptRow = {
  id: string;
  // The weekday slot ('mon') or deck card id ('A-spade').
  key: string;
  rounds: string;
  reps: string | null;
  time_taken: string;
  // Free text: "2x24", "16/20", "24kg". Never parsed as a number.
  kettlebell_kg: string | null;
  notes: string;
  media_url: string | null;
  media_type: ViewableMedia['type'] | null;
  is_pb: boolean;
  // Null until the first edit after it was saved, then never cleared.
  edited_at: string | null;
  completed_at: string;
  workout_title?: string;
  date_label?: string;
  workout_timestamp?: number;
};

export type WorkoutFields = { workout_title: string; date_label: string; workout_timestamp: number };

export const newAttemptId = (): string =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

// Until migration_064 has run, the database still allows one row per day or
// card. A second attempt made in that window is saved under "mon#<id>", which
// the old limit accepts, so nothing is lost or replaced. It is read back as
// "mon" here, and the migration renames it to "mon" for good.
const plainKey = (key: string) => key.split('#')[0];

export async function insertAttempt(source: DraftSource, row: Record<string, unknown> & { id: string; key: string }) {
  const table = TABLES[source];
  const { key, ...fields } = row;
  const { error } = await supabase.from(table.name).insert({ ...fields, [table.key]: key });
  if (error?.code !== '23505') return error;
  return (await supabase.from(table.name).insert({ ...fields, [table.key]: `${key}#${row.id}` })).error;
}

export function useAttempts(source: DraftSource, words: { load: string; save: string; remove: string; deleted: string }) {
  const table = TABLES[source];
  const { user, authReady } = useAuth();
  const [rows, setRows] = useState<AttemptRow[]>([]);
  const [loading, setLoading] = useState(true);
  // Reading it all again on the way back into the app is not loading.
  const loadedFor = useRef<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [writeError, setWriteError] = useState<string | null>(null);

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      loadedFor.current = null;
      setRows([]);
      setLoading(false);
      return;
    }
    if (loadedFor.current !== user.id) {
      loadedFor.current = user.id;
      setLoading(true);
    }
    let cancelled = false;
    supabase
      .from(table.name)
      .select(`${table.key}, ${table.extra}${RESULT_COLUMNS}`)
      .eq('user_id', user.id)
      .then(({ data, error: fetchError }) => {
        if (cancelled) return;
        setLoading(false);
        if (fetchError) {
          setError(isBackendUnavailableError(fetchError) ? words.load : fetchError.message);
          return;
        }
        const loaded = ((data ?? []) as unknown as Record<string, unknown>[]).map(
          (r) => ({ ...r, key: plainKey(String(r[table.key])) }) as unknown as AttemptRow
        );
        dropSavedDrafts(source, loaded);
        setRows(keepSame(loaded));
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user]);

  // Newest first.
  const attempts = useMemo(
    () => [...rows].sort((a, b) => new Date(b.completed_at).getTime() - new Date(a.completed_at).getTime()),
    [rows]
  );

  // Shows the new attempt right away and takes it back if it never reached
  // the database. Throws in that case, so the caller can say what happened;
  // the draft is only cleared once the attempt is really saved.
  const create = async (key: string, log: LogDraft, workout?: WorkoutFields): Promise<AttemptRow> => {
    if (!user) throw new Error(words.save);
    let row: AttemptRow = {
      id: newAttemptId(),
      key,
      ...workout,
      rounds: '',
      reps: null,
      time_taken: '',
      kettlebell_kg: null,
      notes: log.notes,
      media_url: log.media?.uri ?? null,
      media_type: log.media?.type ?? null,
      is_pb: false,
      edited_at: null,
      completed_at: new Date().toISOString(),
    };
    setRows((prev) => [...prev, row]);
    try {
      const media = log.media && (await uploadMedia(user.id, log.media));
      row = { ...row, media_url: media?.uri ?? null };
      const { edited_at: _none, ...fields } = row;
      const insertError = await insertAttempt(source, { ...fields, user_id: user.id });
      if (insertError) throw insertError;
    } catch (e) {
      setRows((prev) => prev.filter((r) => r.id !== row.id));
      throw new Error(describeChatFailure(e, words.save));
    }
    setRows((prev) => prev.map((r) => (r.id === row.id ? row : r)));
    clearDraft(source, key);
    return row;
  };

  // Changes the notes and attachment of one attempt. Any numbers, PB tag and
  // date it was saved with stay exactly as they are.
  const update = async (id: string, log: LogDraft, markEdited: boolean): Promise<AttemptRow> => {
    const before = rows.find((r) => r.id === id);
    if (!user || !before) throw new Error(words.save);
    let patch: Partial<AttemptRow>;
    try {
      const media = log.media && (await uploadMedia(user.id, log.media));
      patch = {
        notes: log.notes,
        media_url: media?.uri ?? null,
        media_type: media?.type ?? null,
        ...(markEdited ? { edited_at: new Date().toISOString() } : {}),
      };
      const { error: updateError } = await supabase.from(table.name).update(patch).eq('user_id', user.id).eq('id', id);
      if (updateError) throw updateError;
    } catch (e) {
      throw new Error(describeChatFailure(e, words.save));
    }
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    return { ...before, ...patch };
  };

  // Gone from the screen at once, with the shared undo bar as the safety net:
  // the real delete only runs when that closes without an undo.
  const remove = (id: string) => {
    const removed = rows.find((r) => r.id === id);
    if (!user || !removed) return;
    const putBack = () => setRows((prev) => (prev.some((r) => r.id === id) ? prev : [...prev, removed]));
    setRows((prev) => prev.filter((r) => r.id !== id));
    showUndoToast(words.deleted, putBack, async () => {
      const { error: deleteError } = await supabase.from(table.name).delete().eq('user_id', user.id).eq('id', id);
      if (deleteError) {
        putBack();
        setWriteError(describeChatFailure(deleteError, words.remove));
      }
    });
  };

  return { user, attempts, loading, error, writeError, setWriteError, create, update, remove };
}

import React, { createContext, useContext, useMemo } from 'react';
import { getWeekStart } from '../data/content';
import { formatKettlebellKg } from '../lib/kettlebellDisplay';
import { getDraft, LogDraft } from '../lib/logDrafts';
import { ViewableMedia } from '../lib/media';
import { AttemptRow, useAttempts, WorkoutFields } from '../lib/useAttempts';
import { workoutWeek } from '../lib/workoutWeek';

export type WorkoutLog = {
  rounds: string;
  // Round 44 — an overall AMRAP partial-reps count, alongside `rounds`.
  // Optional, free text, same convention as every other score field.
  reps: string;
  time: string;
  kettlebell: string;
  notes: string;
  media: ViewableMedia | null;
};

// One saved attempt at a workout or a Deck of WODs card. The same one can
// have any number of these, one per time the member logged it.
export type Attempt = {
  id: string;
  // The weekday slot ('mon') or the deck card's id ('A-spade').
  key: string;
  completedAt: number;
  // The Monday of the week it belongs to: the workout's own week for a weekly
  // workout, the week it was done for a card.
  week: number;
  log: WorkoutLog;
  // Exactly as saved; never recomputed here.
  isPb: boolean;
  edited: boolean;
};

export type CompletedWorkout = Attempt & {
  dayKey: string;
  workoutTitle: string;
  dateLabel: string;
  timestamp: number;
};

export function rowToAttempt(row: AttemptRow): Attempt {
  // A blob: address was only ever good on the page that picked the file.
  const reachable = row.media_url && !row.media_url.startsWith('blob:');
  return {
    id: row.id,
    key: row.key,
    completedAt: new Date(row.completed_at).getTime(),
    week: workoutWeek(row),
    log: {
      rounds: row.rounds,
      reps: row.reps ?? '',
      time: row.time_taken,
      kettlebell: row.kettlebell_kg ?? '',
      notes: row.notes,
      media: reachable ? { uri: row.media_url!, type: row.media_type ?? 'image' } : null,
    },
    isPb: row.is_pb,
    edited: row.edited_at != null,
  };
}

const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// Whether two WOD logs are for the same workout. A weekday slot holds a
// different workout every week, so it is the name that decides.
export const isSameWorkout = (w: CompletedWorkout, dayKey: string, title: string) =>
  title.trim() ? sameTitle(w.workoutTitle, title) : w.dayKey === dayKey;

// A weekday slot comes round every week, so a weekly workout is known by its
// slot and its week together. Several attempts can share one.
const occurrence = (dayKey: string, week: number) => `${dayKey}:${week}`;

export const isSameOccurrence = (w: CompletedWorkout, dayKey: string, date: Date) =>
  w.dayKey === dayKey && w.week === getWeekStart(date).getTime();

// CHECKPOINT 7, item 12 -- "Deck and WOD results: show whatever was
// logged (rounds, time, bells), each only if present, with no stray dots
// or labels." Returns the plain, label-free score line only (e.g. "14
// rounds + 3 reps · 9:42 · 24kg") -- notes are deliberately NOT folded in
// here anymore, since the new MY COMPLETED WORKOUTS detail panel shows
// results and notes as two separate, clearly distinct pieces (item 11);
// a caller that wants the member's own notes reads log.notes directly.
// Never a label ("Rounds:"/"Time:"/"KB:") and never a dot with nothing on
// one side -- every one of the three parts is included only when it
// genuinely has a value, matching the COW results line's own established
// style (see lib/challengeResultsLine.ts) for one consistent look across
// both kinds of completed-workout result. Kettlebell size is still free
// text ("2x24", "16/20", "24kg", plain pounds -- never reliably just a
// number); formatKettlebellKg only ever adds "KG" when the member typed a
// bare number, never a second unit on top of one already typed.
export function formatLogSummary(log: WorkoutLog): string {
  const rounds = log.rounds.trim()
    ? `${log.rounds.trim()} rounds${log.reps.trim() ? ` + ${log.reps.trim()} reps` : ''}`
    : undefined;
  const time = log.time.trim() || undefined;
  const kettlebell = log.kettlebell.trim() ? formatKettlebellKg(log.kettlebell.trim()) : undefined;
  return [rounds, time, kettlebell].filter((p): p is string => !!p).join(' · ');
}

// Whether anything at all was logged with a completion. Notes and an
// attachment count: since Checkpoint 8 Tune Up 15 they are all a new log has.
export function hasLoggedResults(log: WorkoutLog): boolean {
  return !!formatLogSummary(log) || !!log.notes.trim() || !!log.media;
}

// Condensed "RESULTS:" line for a workout post — combines bell size(s) and
// score. Returns undefined when no result fields are filled, since results
// are optional and a post can be subject + notes only.
export function formatResultsLine(log: WorkoutLog): string | undefined {
  // CHECKPOINT 8 TUNE UP 10 item 4: this used to force every member-typed
  // field through .toUpperCase() before storing it, which is why a member's
  // own "20kg, 16kg, 12kg x 12kg" ended up stored (and later displayed) as
  // "20KG, 16KG, 12KG X 12KG" -- a member's own text is never rewritten
  // here anymore, only app-controlled words ("rounds") stay lowercase to
  // match formatLogSummary's own already-correct style. The "RESULTS: "
  // prefix is kept exactly as before so every already-saved post's own
  // stored string has the identical shape a brand new one gets -- see
  // splitResultsLine below, the one place that prefix is ever read back.
  const parts = [
    log.kettlebell.trim(),
    log.rounds.trim() && `${log.rounds.trim()} rounds${log.reps.trim() ? ` + ${log.reps.trim()}` : ''}`,
    log.time.trim(),
  ].filter(Boolean) as string[];
  if (parts.length === 0) return undefined;
  return `RESULTS: ${parts.join(' · ')}`;
}

/**
 * CHECKPOINT 8 TUNE UP 10 item 4: the one shared, display-time helper every
 * screen that renders a stored resultsLine reads through, so the small
 * "RESULTS" label and the member's own actual text are always split the
 * same way, regardless of which screen is showing it. Works on both a
 * brand new line (built by formatResultsLine above, member casing intact)
 * and an older, already-saved line from before this fix (which may still
 * carry the old, all-caps member text) -- neither case is rewritten here,
 * this only ever separates the fixed "RESULTS:" label from whatever comes
 * after it, never touches the member's own characters.
 */
export function splitResultsLine(line: string): { label: string; value: string } {
  const trimmed = line.trim();
  const match = trimmed.match(/^results:\s*/i);
  if (match) {
    return { label: 'RESULTS', value: trimmed.slice(match[0].length) };
  }
  return { label: '', value: trimmed };
}

type WorkoutLogContextValue = {
  loading: boolean;
  error: string | null;
  // Done means at least one attempt in the same week as `date`.
  isCompleted: (dayKey: string, date: Date) => boolean;
  // MARK COMPLETE. Returns true when it recorded a new attempt. It never
  // removes one: that only happens from My Completed Workouts.
  markCompleted: (dayKey: string, workoutTitle: string, dateLabel: string, date: Date) => boolean;
  // Every attempt, newest first.
  completedWorkouts: CompletedWorkout[];
  // Weekly workouts done, each counted once per week it was done. Badges and
  // totals read this, so doing one again in the same week never counts twice.
  weeklyWorkoutCount: number;
  saveAttempt: (dayKey: string, log: LogDraft, workout: WorkoutFields) => Promise<Attempt>;
  updateAttempt: (id: string, log: LogDraft, markEdited: boolean) => Promise<Attempt>;
  deleteAttempt: (id: string) => void;
  // Why the last MARK COMPLETE or delete did not reach the database.
  writeError: string | null;
  clearWriteError: () => void;
};

const WorkoutLogContext = createContext<WorkoutLogContextValue | undefined>(undefined);

export function WorkoutLogProvider({ children }: { children: React.ReactNode }) {
  const { user, attempts, loading, error, writeError, setWriteError, create, update, remove } = useAttempts('wod', {
    load: "Can't load your WOD history right now.",
    save: "Couldn't save that. Check your connection and try again.",
    remove: "Couldn't delete that completion. Check your connection and try again.",
    deleted: 'Workout completion deleted.',
  });

  const value = useMemo<WorkoutLogContextValue>(() => {
    const completedWorkouts = attempts.map(
      (row): CompletedWorkout => ({
        ...rowToAttempt(row),
        dayKey: row.key,
        workoutTitle: row.workout_title ?? '',
        dateLabel: row.date_label ?? '',
        timestamp: row.workout_timestamp ?? 0,
      })
    );
    const done = new Set(completedWorkouts.map((w) => occurrence(w.dayKey, w.week)));
    const isCompleted = (dayKey: string, date: Date) => done.has(occurrence(dayKey, getWeekStart(date).getTime()));
    return {
      loading,
      error,
      isCompleted,
      markCompleted: (dayKey, workoutTitle, dateLabel, date) => {
        if (!user || isCompleted(dayKey, date)) return false;
        create(dayKey, getDraft('wod', dayKey) ?? { notes: '', media: null }, {
          workout_title: workoutTitle,
          date_label: dateLabel,
          workout_timestamp: date.getTime(),
        }).catch((e: Error) => setWriteError(e.message));
        return true;
      },
      completedWorkouts,
      weeklyWorkoutCount: done.size,
      saveAttempt: async (dayKey, log, workout) => rowToAttempt(await create(dayKey, log, workout)),
      updateAttempt: async (id, log, markEdited) => rowToAttempt(await update(id, log, markEdited)),
      deleteAttempt: remove,
      writeError,
      clearWriteError: () => setWriteError(null),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempts, loading, error, writeError, user]);

  return <WorkoutLogContext.Provider value={value}>{children}</WorkoutLogContext.Provider>;
}

export function useWorkoutLog() {
  const ctx = useContext(WorkoutLogContext);
  if (!ctx) {
    throw new Error('useWorkoutLog must be used within a WorkoutLogProvider');
  }
  return ctx;
}

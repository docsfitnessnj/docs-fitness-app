import type { Attempt, CompletedWorkout } from '../context/WorkoutLogContext';
import { formatDateKey } from '../data/content';
import { dateFromLabel, workoutSlotKey } from './workoutWeek';

// Everything needed to find the community post a saved workout already has.
export type AttemptPostRef = {
  attemptId: string;
  // What a post for it is filed under from now on.
  key: string;
  // What it was filed under before posts carried the attempt's id. Only the
  // first attempt of that workout and day can own one.
  datedKey?: string;
  title: string;
  from: number;
  until: number;
};

export type AttemptPost = { id: string; key: string | null; title: string; workoutTitle: string; createdAt: number };

// A post is made after its workout is saved. The hour allows for a phone
// whose clock runs ahead of the server's.
const CLOCK_SLACK_MS = 60 * 60 * 1000;

// The day a weekly workout is for. The written date comes first: until
// Round 134, a workout saved from LOG RESULTS kept the moment it was logged
// as its workout day, and only the label had the real one.
export function workoutDay(w: Pick<CompletedWorkout, 'dateLabel' | 'timestamp' | 'completedAt'>): Date {
  return dateFromLabel(w.dateLabel, w.completedAt) ?? new Date(w.timestamp || w.completedAt);
}

// `attempts` are all the times this same workout or card was logged.
export function attemptPostRef(row: Attempt, title: string, attempts: Attempt[]): AttemptPostRef {
  const weekly = 'dateLabel' in row;
  const dated = (a: Attempt) =>
    weekly ? `wod:${a.key}:${formatDateKey(workoutDay(a as CompletedWorkout))}` : `deck:${a.key}:${formatDateKey(new Date(a.completedAt))}`;
  const others = attempts.filter((a) => a.id !== row.id);
  const datedKey = dated(row);
  return {
    attemptId: row.id,
    // A weekly workout's post also says which workout it is for, so it can be
    // shown under that workout on YOUR WORKOUTS.
    key: weekly ? `attempt:${row.id}@${workoutSlotKey(row.key, workoutDay(row as CompletedWorkout))}` : `attempt:${row.id}`,
    datedKey: others.some((a) => a.completedAt < row.completedAt && dated(a) === datedKey) ? undefined : datedKey,
    title,
    from: row.completedAt - CLOCK_SLACK_MS,
    until: Math.min(Infinity, ...others.map((a) => a.completedAt).filter((t) => t > row.completedAt)),
  };
}

// The post this saved workout already has, among the member's own workout
// posts. By key first. A post from before keys, or whose key has no date, is
// known by its workout's name and being made between this attempt and the
// next. If there are two, the first one made is the post.
export function findAttemptPost<T extends AttemptPost>(posts: T[], ref: AttemptPostRef): T | undefined {
  const mine = `attempt:${ref.attemptId}`;
  const name = ref.title.trim().toUpperCase();
  const named = (t: string) => t.trim().toUpperCase() === name || t.trim().toUpperCase().startsWith(`${name} · `);
  const byKey = posts.filter((p) => p.key && (p.key === mine || p.key.startsWith(`${mine}@`) || (p.key === ref.datedKey && p.createdAt >= ref.from)));
  const found = byKey.length
    ? byKey
    : posts.filter(
        (p) =>
          (!p.key || /^deck:[^:]+$/.test(p.key)) &&
          p.createdAt >= ref.from &&
          p.createdAt < ref.until &&
          (named(p.workoutTitle) || named(p.title))
      );
  return found.sort((a, b) => a.createdAt - b.createdAt)[0];
}

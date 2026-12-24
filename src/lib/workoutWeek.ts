import { formatDateKey, getWeekStart } from '../data/content';

const HALF_DAY_MS = 12 * 60 * 60 * 1000;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// "Monday, December 21" carries no year, so it is the one closest to when it
// was logged.
export function dateFromLabel(label: string, near: number): Date | null {
  const match = label.match(/([A-Za-z]{3,})\s+(\d{1,2})(?:,\s*(\d{4}))?/);
  const month = match ? MONTHS.indexOf(match[1].slice(0, 3).toLowerCase()) : -1;
  if (!match || month < 0) return null;
  const year = new Date(near).getFullYear();
  const years = match[3] ? [Number(match[3])] : [year - 1, year, year + 1];
  return years
    .map((y) => new Date(y, month, Number(match[2])))
    .sort((a, b) => Math.abs(a.getTime() - near) - Math.abs(b.getTime() - near))[0];
}

// The Monday (local midnight, in ms) of the week a saved weekly workout
// belongs to: the workout's own day first, then its written date, and only
// then the moment it was logged. Every row ever saved gets a week this way.
export function workoutWeek(row: { workout_timestamp?: number; date_label?: string; completed_at: string }): number {
  const workoutDay = Number(row.workout_timestamp);
  // Saved as midnight on the phone it was logged from. Read at noon, so a
  // member who has since travelled west does not see it slip into last week.
  if (workoutDay > 1e12) return getWeekStart(new Date(workoutDay + HALF_DAY_MS)).getTime();
  const logged = new Date(row.completed_at);
  return getWeekStart(dateFromLabel(row.date_label ?? '', logged.getTime()) ?? logged).getTime();
}

const MONTH_LABELS = MONTHS.map((m) => m.toUpperCase());

export function formatWeek(week: number): string {
  const d = new Date(week);
  return `WEEK OF ${MONTH_LABELS[d.getMonth()]} ${d.getDate()}`;
}

// How a weekly workout's post says which workout it is for: its weekday slot
// and that week's Monday, "mon:2026-12-21".
export function workoutSlotKey(dayKey: string, date: Date): string {
  return `${dayKey}:${formatDateKey(getWeekStart(date))}`;
}

type WorkoutPost = {
  kind: string;
  title: string;
  createdAt: number;
  workoutKey?: string | null;
  meta?: { workoutTitle: string };
};

// Whether a Community post is a result for the workout in this slot, that
// week. Newer posts say so outright ("attempt:<id>@mon:2026-12-21"), and the
// oldest carry the workout's own date ("wod:mon:2026-12-21"). The ones in
// between only have the workout's name, with its date in the title the app
// writes; without a date, the week the post was made in is the week.
export function isPostForWorkout(post: WorkoutPost, slot: { dayKey: string; date: Date; name: string }): boolean {
  if (post.kind !== 'wod') return false;
  const key = post.workoutKey ?? '';
  const week = getWeekStart(slot.date);
  if (key.includes('@')) return key.endsWith(`@${workoutSlotKey(slot.dayKey, slot.date)}`);
  if (key.startsWith('deck:')) return false;
  const dated = key.match(/^wod:(.+):(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (dated) {
    const day = new Date(Number(dated[2]), Number(dated[3]) - 1, Number(dated[4]));
    return dated[1] === slot.dayKey && getWeekStart(day).getTime() === week.getTime();
  }
  const name = slot.name.trim().toUpperCase();
  const titles = [post.meta?.workoutTitle ?? '', post.title].map((t) => t.trim().toUpperCase());
  if (!titles.some((t) => t === name || t.startsWith(`${name} · `))) return false;
  const inTitle = dateFromLabel(post.title.split(' · ').pop() ?? '', post.createdAt);
  return getWeekStart(inTitle ?? new Date(post.createdAt)).getTime() === week.getTime();
}

import { getWeekStart } from '../data/content';

const HALF_DAY_MS = 12 * 60 * 60 * 1000;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// "Monday, December 21" carries no year, so it is the one closest to when it
// was logged.
function dateFromLabel(label: string, near: number): Date | null {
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

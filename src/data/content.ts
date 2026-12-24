import { dateFormatter } from '../lib/dateFormat';

export type DayWod = {
  key: string;
  title: string;
  moves: string[];
  // No breakdown video exists yet for any of these five — left unset
  // rather than invented, so WorkoutVideoBreakdown correctly shows
  // nothing until a real video URL is actually added here.
  videoUrl?: string;
  // CHECKPOINT 6: Doc's workout form already holds these for every real
  // workout (a scheduled-system ScheduledWod or a local ContentWorkout) --
  // the member screen used to drop them on the floor. None of the 5 legacy
  // WEEKDAY_WODS entries above carry any of these (they predate the real
  // form), so they're optional here, never invented for a workout that
  // genuinely has none.
  format?: string;
  formatDescription?: string;
  notes?: string;
  // CHECKPOINT 6 TUNE UP 1: Doc's own manual override for the numbered vs
  // bulleted movements list -- true forces numbers on, false forces them
  // off, undefined/null lets shouldNumberMovements() decide automatically
  // from the format text. None of the 5 legacy WEEKDAY_WODS entries set
  // this, so the automatic rule always applies to them.
  numberedList?: boolean | null;
};

// CHECKPOINT 6 TUNE UP 1: a WOD is a timed interval workout when its own
// FORMAT text names one of these shapes -- "45sec On 15sec Off" style
// interval timing, or EMOM / Tabata / Interval by name. Checked on the
// format text alone, never the movements or notes, and matched loosely on
// casing/spacing since Doc types this by hand. Doc's own numberedList
// switch always wins over this automatic guess when it is set either way.
export function shouldNumberMovements(format: string | undefined | null, override: boolean | null | undefined): boolean {
  if (override === true) return true;
  if (override === false) return false;
  const text = (format ?? '').toLowerCase();
  if (!text) return false;
  const hasOnOff = /\bon\b/.test(text) && /\boff\b/.test(text);
  const hasNamedInterval = /\b(emom|tabata|interval)\b/.test(text);
  return hasOnOff || hasNamedInterval;
}

// CHECKPOINT 6 TUNE UP 1: several of Doc's own real timed interval WODs
// already have her OWN hand typed "1. ", "2. " etc. at the start of each
// movements line (a personal habit, typed before this app ever rendered
// numbers for her) -- rendering our own generated number marker on top of
// a line that's already numbered would show two numbers in a row ("1.
// 1. FLOW Right: ..."), which the brief's own worked example never shows.
// shouldNumberMovements/this function together are what make the switch
// from bullets to numbers never touch, rewrite, or duplicate a single
// character of Doc's own movements text -- when a line already carries its
// own number, no separate marker is rendered for that one line at all.
export function movementAlreadyNumbered(move: string): boolean {
  return /^\s*\d+\.\s/.test(move);
}

// Monday-Friday workouts only — Saturday (Steady State Saturday) and Sunday
// (Sunday Setup) have their own admin-managed content instead, see
// weekendContent.ts, and no entry here.
export const WEEKDAY_WODS: DayWod[] = [
  { key: 'mon', title: 'THE GAUNTLET', moves: ['5 Rounds', '10 Kettlebell Swings', '10 Goblet Squats', '10 Push-Ups', '200m Run'] },
  { key: 'tue', title: 'IRON GRIP', moves: ['4 Rounds', '15 Farmer Carries (50m)', '12 Pull-Ups', '20 Sit-Ups'] },
  { key: 'wed', title: 'THE GRINDER', moves: ['AMRAP 20', '10 Burpees', '15 Wall Balls', '20 Lunges'] },
  { key: 'thu', title: 'SWING SET', moves: ['21-15-9', 'Kettlebell Swings', 'Box Jumps', 'Push-Press'] },
  { key: 'fri', title: 'FRIDAY FURY', moves: ['3 Rounds for Time', '400m Run', '20 Kettlebell Snatches', '15 Toes-to-Bar'] },
];

const DAY_LABELS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

// Saturday is STEADY STATE SATURDAY (a Zone 2 cardio day, loggable like a
// WOD); Sunday is SUNDAY SETUP (prep + a quote, no workout to log). Set
// alongside `isRestDay` below, which keeps its original meaning — "not one
// of the 5 weekday WODs" — unchanged, since ON FIRE and the free tier's
// Mon/Tue unlock both key off that exact meaning. `weekendKind` is the
// separate, additive flag consumers use to know a weekend day now has its
// own real content instead of being a true rest day.
export type WeekendKind = 'saturday' | 'sunday';

export type WeekDay = {
  date: Date;
  label: string;
  dateNumber: number;
  isToday: boolean;
  isRestDay: boolean;
  wod?: DayWod;
  weekendKind?: WeekendKind;
};

// The two weekend days' fixed, never-changing display names — used
// wherever they're shown as a heading and for the auto-filled post title
// pattern (e.g. "STEADY STATE SATURDAY · SEP 19, 2026").
export const STEADY_STATE_SATURDAY_NAME = 'STEADY STATE SATURDAY';
export const SUNDAY_SETUP_NAME = 'SUNDAY SETUP';

// Stable log/completion key for Steady State Saturday, parallel to the
// weekday WODs' own 'mon'..'fri' keys — used wherever a Saturday's workout
// log or completion state needs a dayKey. Sunday has no such key: Sunday
// Setup has nothing to log or mark complete, only a post to share.
export const STEADY_STATE_SATURDAY_KEY = 'sat';

// True once a day has *something* to show — a weekday WOD or a weekend
// day's own content — false only for a genuine empty rest day. Every day
// of the week now has content, so this is the one place UI should check
// instead of `isRestDay` when deciding whether to render a lock/complete
// state or the old plain "Rest day" card.
export function dayHasContent(day: WeekDay): boolean {
  return !!day.wod || !!day.weekendKind;
}

// ACCESS ROUND, owner decision, final: there is no middle ground anymore —
// Dockside (online_free, 10 Class Pack, Drop In, guest) gets zero workouts,
// every day of the week, including the two (Monday/Tuesday) this used to
// unlock for free. FREE_UNLOCKED_WOD_KEYS and the old 'partial' access
// level are both retired outright, not left dormant — neither has any
// remaining reader once this function collapses to a plain 'full' check.
export type WodAccessLevel = 'full' | 'none';

// Also the correct gate for Steady State Saturday and Sunday Setup: a
// weekend WeekDay's `wod` is always undefined, so a locked (Dockside)
// account falls through to `false` here for either one too, same as any
// other locked weekday.
export function isDayWodUnlocked(day: WeekDay, wodAccessLevel: WodAccessLevel): boolean {
  return wodAccessLevel === 'full';
}

function dayInfoForDate(date: Date, today: Date): WeekDay {
  const jsDay = date.getDay(); // 0 = Sunday
  const mondayIndexed = jsDay === 0 ? 6 : jsDay - 1;
  const isRestDay = mondayIndexed >= 5;
  return {
    date,
    label: DAY_LABELS[mondayIndexed],
    dateNumber: date.getDate(),
    isToday: isSameDay(date, today),
    isRestDay,
    wod: isRestDay ? undefined : WEEKDAY_WODS[mondayIndexed],
    weekendKind: mondayIndexed === 5 ? 'saturday' : mondayIndexed === 6 ? 'sunday' : undefined,
  };
}

// This week and next week, Monday-Sunday, 14 days back to back — the full
// schedule's calendar grid. `isToday` on every entry is still computed
// against the real `now`, not whichever week it falls in, so next week's
// days are never mismarked.
export function getTwoWeekCalendar(now: Date = new Date()): WeekDay[] {
  const weekStart = getWeekStart(now);
  return Array.from({ length: 14 }, (_, i) => {
    const date = new Date(weekStart);
    date.setDate(date.getDate() + i);
    return dayInfoForDate(date, now);
  });
}

// A full Mon-Sun week (with each weekday's real WOD/weekend flags
// attached), anchored to an EXPLICIT Monday rather than one derived from
// `today` — used by any screen that must follow a real, released
// Round 46 scheduled week's own Monday rather than today's literal
// calendar-week Monday (see weekendContent.ts's own releasedWeekMonday/
// useReleasedWeek, and FIX ROUND's AGENTS.md writeup on the Sunday-night
// week mismatch this exists to fix). getCurrentWeek() below is now a thin
// wrapper that computes today's own Monday and delegates here — nothing
// about its own behavior changed for any caller that still wants the
// literal calendar week.
export function getWeekFromMonday(monday: Date, today: Date = new Date()): WeekDay[] {
  const base = new Date(monday);
  base.setHours(0, 0, 0, 0);
  return DAY_LABELS.map((_label, index) => {
    const date = new Date(base);
    date.setDate(base.getDate() + index);
    return dayInfoForDate(date, today);
  });
}

// Returns the Monday-Sunday week containing `today`, with each weekday's real WOD attached.
export function getCurrentWeek(today: Date = new Date()): WeekDay[] {
  return getWeekFromMonday(getWeekStart(today), today);
}

// Rolling range starting today and running `count` days forward — used by the booking
// date strip, which needs to scroll well past the current Mon-Sun week.
export function getUpcomingDays(count: number, today: Date = new Date()): WeekDay[] {
  const start = new Date(today);
  start.setHours(0, 0, 0, 0);

  return Array.from({ length: count }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    return dayInfoForDate(date, today);
  });
}

// Monday 12:00 AM local for the week containing `today` — the shared clock
// weekly badges reset against. Nothing needs to run at midnight Monday to
// "reset" them: every read just re-derives "this week" from the current
// date, so a badge earned last week naturally stops qualifying once the
// date rolls past the new Monday.
export function getWeekStart(today: Date = new Date()): Date {
  const dayOfWeek = today.getDay();
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(today);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() + mondayOffset);
  return monday;
}

// The next Sunday at/after `from`, at local midnight — "upcoming" is
// inclusive of today, so calling this on a Sunday returns that same day.
// Used both to seed the Sunday quote cycle's starting point and to jump it
// back to the top when Doc restarts it.
export function getNextSunday(from: Date = new Date()): Date {
  const d = new Date(from);
  d.setHours(0, 0, 0, 0);
  const jsDay = d.getDay(); // 0 = Sunday
  if (jsDay !== 0) d.setDate(d.getDate() + (7 - jsDay));
  return d;
}

export function isThisWeek(timestamp: number, today: Date = new Date()): boolean {
  const start = getWeekStart(today).getTime();
  const end = start + 7 * 24 * 60 * 60 * 1000;
  return timestamp >= start && timestamp < end;
}

export function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

// CHECKPOINT 6 TUNE UP 2: the shared "which of THIS WEEK's five rows does
// this calendar date land on" lookup — Monday through Friday only, since
// those are the only five days THIS WEEK list (ThisWeekCard) ever shows.
// Used both to turn a date strip's own selected date into the matching row
// to highlight, and to turn a tapped row's own key back into the real date
// it stands for.
export type WeekdayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri';
export const WEEKDAY_KEYS: WeekdayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri'];

export function weekdayKeyForDate(date: Date, monday: Date): WeekdayKey | null {
  for (let i = 0; i < WEEKDAY_KEYS.length; i++) {
    const d = new Date(monday);
    d.setDate(d.getDate() + i);
    if (isSameDay(date, d)) return WEEKDAY_KEYS[i];
  }
  return null;
}

export function dateForWeekdayKey(monday: Date, key: WeekdayKey): Date {
  const index = WEEKDAY_KEYS.indexOf(key);
  const d = new Date(monday);
  d.setDate(d.getDate() + Math.max(index, 0));
  return d;
}

// True for any calendar day strictly after today — the "tomorrow onward"
// window SHOW TOMORROW'S WORKOUT applies to. Today's own workout always
// shows regardless of that preference, so this deliberately excludes it.
export function isFutureDay(day: WeekDay, today: Date = new Date()): boolean {
  const startOfToday = new Date(today);
  startOfToday.setHours(0, 0, 0, 0);
  return day.date.getTime() > startOfToday.getTime();
}

export function formatDateKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export function formatFullDate(d: Date): string {
  return dateFormatter({ weekday: 'long', month: 'long', day: 'numeric' }).format(d);
}

// Short, all-caps date used in auto-filled post titles, e.g. "AUG 17, 2026".
export function formatShortDate(d: Date): string {
  return dateFormatter({ month: 'short', day: 'numeric', year: 'numeric' }).format(d).toUpperCase();
}

// Splits a movement string like "10 Kettlebell Swings" into a right-aligned
// rep count and the movement name, for the "THE WORK" style movement rows.
export function parseMoveRow(move: string): { reps?: string; name: string } {
  const match = move.match(/^(\d[\w:+/-]*)\s+(.+)/);
  if (match) return { reps: match[1], name: match[2] };
  return { name: move };
}

// CHECKPOINT 6: a line Doc writes for her own records at the top of a
// workout's NOTES, e.g. "Doc's WOD: 3/3/25 Strength" or, with the curly
// apostrophe her own keyboard actually types, "Doc’s WOD: 3/3/25 Strength"
// -- an old dated label for Doc, never meant for a member to read. Case
// insensitive on purpose: the rule is "a line that starts with this label,"
// never "a line that starts with this exact casing."
const DOC_WOD_LABEL_LINE = /^doc['’]s wod:/i;

// Doc's own NOTES text, word for word, with its own line breaks kept --
// minus any line matching the label above. Never touches any other line,
// including "Building Basic Strength" or the full "Execution:" text that
// follows it in the real seed data. If removing the label line leaves a
// blank line (or several) at the very top, those collapse away too, so a
// member's first visible line is always real content, never an empty gap.
export function filterWodNotesForMembers(notes: string | undefined): string {
  if (!notes) return '';
  const lines = notes.split('\n').filter((line) => !DOC_WOD_LABEL_LINE.test(line.trim()));
  let start = 0;
  while (start < lines.length && lines[start].trim() === '') start++;
  return lines.slice(start).join('\n');
}

// CHECKPOINT 8 TUNE UP 12, item 4 -- LOG RESULTS' own "HOW TO DO IT" row
// needs the exact same text the live workout screen already shows under
// that same heading (see DayPanel.tsx/WeekDayDetail.tsx): the format
// description first, then Doc's own notes with the "Doc's WOD:" label line
// filtered out, joined with a blank line between them when both exist.
// Returns '' when there is nothing at all to show, so the row never
// appears for a workout that genuinely has no how-to text.
export function combineHowToText(formatDescription: string | undefined, notes: string | undefined): string {
  const filteredNotes = filterWodNotesForMembers(notes);
  const parts = [formatDescription?.trim(), filteredNotes.trim()].filter((part): part is string => !!part);
  return parts.join('\n\n');
}

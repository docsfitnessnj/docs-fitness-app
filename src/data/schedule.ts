import type { ClassSession } from '../context/ClassBookingContext';
import { dateFormatter } from '../lib/dateFormat';
import { formatDateKey } from './content';

export type ClassType = 'Kettlebell Strength' | 'Kettlebell Cardio' | 'Hybrid' | 'Group Mat Pilates';

export type ClassRow = {
  id: string;
  time: string;
  className: string;
  classType: string;
};

export type ScheduleSection = {
  key: 'mwf' | 'tth' | 'saturday' | 'sunday';
  heading: string;
  rows: ClassRow[];
  note?: string;
};

// Real weekly class calendar at the Boathouse. Dawn Patrol is the 5:30 AM
// name only — every 9:30 AM class is Yawn Patrol, never Dawn Patrol.
const MWF_ROWS: ClassRow[] = [
  { id: 'mwf-530a', time: '5:30 AM', className: 'Dawn Patrol', classType: 'Kettlebell Strength' },
  { id: 'mwf-930a', time: '9:30 AM', className: 'Yawn Patrol', classType: 'Kettlebell Strength' },
];

const TTH_ROWS: ClassRow[] = [
  { id: 'tth-930a', time: '9:30 AM', className: 'Yawn Patrol', classType: 'Kettlebell Cardio' },
];

const SATURDAY_ROWS: ClassRow[] = [
  { id: 'sat-815a', time: '8:15 AM', className: 'The Saturday Special', classType: 'Hybrid' },
];

// Downbeach Pilates with Marina -- real class_key 'pilates-wed-830a',
// Wednesday only (migration_023.sql's own class_templates seed: weekdays
// array[3], Monday=1). Kept as its own row, separate from MWF_ROWS, so
// adding it never touches Monday/Friday.
const PILATES_ROWS: ClassRow[] = [
  { id: 'pilates-wed-830a', time: '8:30 AM', className: 'Downbeach Pilates with Marina', classType: 'Group Mat Pilates' },
];

// FIX ROUND: final, word for word -- the BOATHOUSE SCHEDULE day popup's
// own description line, keyed by class NAME (Yawn Patrol's one entry
// covers both its Mon/Wed/Fri strength rows and its Tue/Thu cardio row --
// same name, same description, different days).
export const CLASS_DESCRIPTIONS: Record<string, string> = {
  'Dawn Patrol': 'Kettlebell strength at first light.',
  'Yawn Patrol': 'Kettlebell strength on Monday, Wednesday, Friday. Kettlebell cardio on Tuesday and Thursday.',
  'The Saturday Special': 'The wild card. Partners, chippers, and plenty of fun.',
  'Downbeach Pilates with Marina': 'Group mat Pilates with Marina. $20 a class for everyone.',
};

export const SCHEDULE: ScheduleSection[] = [
  { key: 'mwf', heading: 'MONDAY, WEDNESDAY, FRIDAY', rows: MWF_ROWS },
  { key: 'tth', heading: 'TUESDAY, THURSDAY', rows: TTH_ROWS },
  { key: 'saturday', heading: 'SATURDAY', rows: SATURDAY_ROWS },
  { key: 'sunday', heading: 'SUNDAY', rows: [], note: 'Rest day. Community events posted week to week.' },
];

// Returns the class rows for a given Mon-Sun week index (0=Mon ... 6=Sun).
export function rowsForWeekdayIndex(index: number): ClassRow[] {
  if (index === 0 || index === 2 || index === 4) return MWF_ROWS;
  if (index === 1 || index === 3) return TTH_ROWS;
  if (index === 5) return SATURDAY_ROWS;
  return [];
}

// Same lookup keyed off a real Date, for the rolling booking date strip.
export function rowsForDate(date: Date): ClassRow[] {
  const jsDay = date.getDay(); // 0 = Sunday
  const mondayIndexed = jsDay === 0 ? 6 : jsDay - 1;
  return rowsForWeekdayIndex(mondayIndexed);
}

// FIX ROUND: the BOATHOUSE SCHEDULE grid's own view -- every real class on
// a given day, Downbeach Pilates included. Deliberately a SEPARATE pair
// of functions from rowsForWeekdayIndex/rowsForDate above, which
// DayPanel.tsx's own class sign-up card also reads: that card already
// renders Pilates through its own dedicated `pilatesSession` lookup,
// straight off the real class_sessions table (Pilates was never in this
// static schedule.ts template at all before this round) -- folding
// Pilates into the shared function would show it TWICE there. These two
// are read only by FullScheduleScreen's own grid, which has no separate
// Pilates card of its own.
export function rowsForWeekdayIndexWithPilates(index: number): ClassRow[] {
  const base = rowsForWeekdayIndex(index);
  if (index !== 2) return base;
  return [...base, ...PILATES_ROWS].sort((a, b) => parseTimeToMinutes(a.time) - parseTimeToMinutes(b.time));
}

export function rowsForDateWithPilates(date: Date): ClassRow[] {
  const jsDay = date.getDay();
  const mondayIndexed = jsDay === 0 ? 6 : jsDay - 1;
  return rowsForWeekdayIndexWithPilates(mondayIndexed);
}

export const LOCATION_NAME = "Dr. John W. Holland Boathouse";
export const LOCATION_CITY = 'Ventnor City, NJ';

function parseTimeToMinutes(time: string): number {
  const match = time.match(/(\d+):(\d+)\s*(AM|PM)/i);
  if (!match) return 0;
  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const meridiem = match[3].toUpperCase();
  if (meridiem === 'PM' && hours !== 12) hours += 12;
  if (meridiem === 'AM' && hours === 12) hours = 0;
  return hours * 60 + minutes;
}

export type DayClass = { row: ClassRow; session?: ClassSession };

// Every class on a day, in order of start time. The real classes from the
// server are the list, so one that happens only once, or was moved to another
// time, shows like any other. The weekly timetable above stands in only for a
// day the server sent nothing for: still loading, an error, or a past day.
export function classesForDate(date: Date, sessions: ClassSession[]): DayClass[] {
  const dateKey = formatDateKey(date);
  const real = sessions.filter((s) => s.dateKey === dateKey).sort((a, b) => a.startAt - b.startAt);
  if (real.length === 0) return rowsForDateWithPilates(date).map((row) => ({ row }));
  const time = dateFormatter({ timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hour12: true });
  return real.map((session) => ({
    session,
    row: {
      id: session.classKey,
      // Some browsers put a narrow space before AM.
      time: time.format(session.startAt).replace(/\s/g, ' '),
      className: session.className,
      classType: session.classType,
    },
  }));
}

// When a class starts. The real class from the server says so exactly; until it
// has loaded, the timetable does. Late in the evening the server no longer
// sends today's classes, so this has to work without one.
export function classStart(date: Date, row: ClassRow, session?: { startAt: number }): number {
  if (session) return session.startAt;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, parseTimeToMinutes(row.time)).getTime();
}

export type NextClass = DayClass & { date: Date };

// The next class starting from `from` — today's remaining classes first
// (time-aware, so a class earlier today doesn't show as "next"), otherwise
// the first class on the next day that has any. Sunday has none, so this
// always resolves within a week.
// Pilates is left out: it is a separate class with its own price.
export function findNextClass(from: Date, sessions: ClassSession[]): NextClass | null {
  for (let offset = 0; offset < 8; offset++) {
    const date = new Date(from);
    date.setDate(date.getDate() + offset);
    const next = classesForDate(date, sessions).find(
      ({ row, session }) => row.classType !== 'Group Mat Pilates' && classStart(date, row, session) > from.getTime()
    );
    if (next) return { date, ...next };
  }
  return null;
}

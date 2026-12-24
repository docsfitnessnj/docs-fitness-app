import { useEffect, useState } from 'react';
import { WeekdayKey, WEEKDAY_KEYS } from '../data/content';

// Which workout YOUR WORKOUTS has open. The tab is a plain Tab.Screen, so
// App.tsx (the back arrow, the address bar) reads it from here instead of a
// prop, the same as docsCowsBackOrigin.ts and scheduleModal.ts.
//
// "mon" is this week's Monday. "2026-12-14-mon" is the Monday of a past week,
// written as that week's own Monday date and the day. The same text is the
// last part of the screen's web address.
export type OpenWorkoutDay = string;

export function pastWorkoutDay(week: number, key: WeekdayKey): OpenWorkoutDay {
  const d = new Date(week);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${key}`;
}

// Null for anything that is not one of the two shapes above. `week` is the
// past week's Monday (local midnight, in ms), or null for this week.
export function parseWorkoutDay(value: string): { week: number | null; key: WeekdayKey } | null {
  const match = value.match(/^(?:(\d{4})-(\d{2})-(\d{2})-)?([a-z]{3})$/);
  if (!match || !(WEEKDAY_KEYS as string[]).includes(match[4])) return null;
  const week = match[1] ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).getTime() : null;
  return { week, key: match[4] as WeekdayKey };
}

let openDay: OpenWorkoutDay | null = null;
const subscribers = new Set<() => void>();

function set(next: OpenWorkoutDay | null) {
  if (openDay === next) return;
  openDay = next;
  subscribers.forEach((fn) => fn());
}

export function openDocsWodsDay(day: OpenWorkoutDay) {
  set(day);
}

export function closeDocsWodsDay() {
  set(null);
}

export function useDocsWodsOpenDay(): OpenWorkoutDay | null {
  const [state, setState] = useState(openDay);
  useEffect(() => {
    const fn = () => setState(openDay);
    subscribers.add(fn);
    fn();
    return () => {
      subscribers.delete(fn);
    };
  }, []);
  return state;
}

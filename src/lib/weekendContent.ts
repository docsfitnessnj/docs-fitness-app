import { ContentWorkout, ContentWorkoutType, useContentLibrary } from '../context/ContentLibraryContext';
import { useMembership } from '../context/MembershipContext';
import { useProfile } from '../context/ProfileContext';
import { ScheduledDayOfWeek, ScheduledWeek, useScheduledContent } from '../context/ScheduledContentContext';
import { DayWod, getWeekFromMonday, getWeekStart, isFutureDay, isSameDay, WeekDay } from '../data/content';
import { defaultQuoteIndexForSunday, SUNDAY_QUOTES, SundayQuote } from '../data/sundayQuotes';

export type SteadyStateSaturdayContent = {
  title: string;
  description: string;
  movements: string[];
  videoUrl: string;
  // CHECKPOINT 6: entry.format/entry.notes, carried through the same way
  // useWeekdayWod carries them -- previously dropped here too.
  format?: string;
  notes?: string;
  numberedList?: boolean | null;
};

export type SundaySetupContent = {
  // null means Doc hasn't written this week's prep focus yet — render the
  // fixed name with a quiet "Coming this week" line, never placeholder text.
  prepFocus: string | null;
  quote: SundayQuote;
};

function isSameCalendarDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

// The one published entry of `type` whose release date lands on this exact
// calendar day, if any — matched by day, not "most recently published,"
// since Steady State Saturday and Sunday Setup are each tied to one
// specific date a week, unlike the rolling Weekly Challenge.
function findPublishedFor(workouts: ContentWorkout[], type: ContentWorkoutType, date: Date): ContentWorkout | null {
  return workouts.find((w) => w.type === type && w.status === 'published' && isSameCalendarDay(new Date(w.releaseAt), date)) ?? null;
}

export function useSteadyStateSaturday(date: Date): SteadyStateSaturdayContent | null {
  const { workouts } = useContentLibrary();
  const entry = findPublishedFor(workouts, 'steady_state', date);
  if (!entry) return null;
  return {
    title: entry.name,
    description: entry.formatDescription,
    movements: entry.movements,
    videoUrl: entry.videoUrl,
    format: entry.format || undefined,
    notes: entry.notes || undefined,
    numberedList: entry.numberedList ?? null,
  };
}

// Does a real, released Round 46 scheduled week cover the calendar week
// `day` falls in? A plain function, not a hook — DateStrip needs this
// computed once per cell of a 7-day week inside a loop (DocsWodsScreen/
// CommunityScreen), which a hook can't be called inside without violating
// the rules of hooks; both useWeekdayWod and useIsCowDay below also share
// this same check against whichever single `currentWeek` their own caller
// already fetched once via useScheduledContent().
export function coveringScheduledWeek(day: WeekDay, currentWeek: ScheduledWeek | null): ScheduledWeek | null {
  if (!currentWeek) return null;
  return currentWeek.weekStartDate === getWeekStart(day.date).getTime() ? currentWeek : null;
}

// The released week a date falls in, this one or any before it. Doc's own
// account can also read weeks that are not out yet, so those are left out.
export function releasedWeekOf(date: Date, weeks: ScheduledWeek[]): ScheduledWeek | null {
  const monday = getWeekStart(date).getTime();
  const now = Date.now();
  return weeks.find((w) => w.weekStartDate === monday && w.releaseAt <= now) ?? null;
}

// Plain, non-hook version of useIsCowDay — for a caller (DateStrip's own
// per-cell loop) that already has `currentWeek` in hand and can't call a
// hook per cell.
export function isCowDayFor(day: WeekDay, currentWeek: ScheduledWeek | null): boolean {
  return !!day.wod && day.wod.key === 'wed' && !!coveringScheduledWeek(day, currentWeek)?.cow;
}

// A week on the server schedule can have fewer than five workouts. A day it
// leaves out is a rest day, never one of the built in workouts.
export function isLeftOutOfWeek(day: WeekDay, currentWeek: ScheduledWeek | null): boolean {
  const week = coveringScheduledWeek(day, currentWeek);
  if (!week || !day.wod) return false;
  return day.wod.key === 'wed' ? !week.cow : !week.wods.some((w) => w.dayOfWeek === day.wod!.key);
}

// FIX ROUND: the real Monday "this week" should be built from -- the
// latest RELEASED scheduled week's own Monday when one exists, else
// today's literal calendar-week Monday. Every member-facing screen that
// decides "which week's workouts/COW to show" (YOUR WORKOUTS, search's
// WORKOUTS result, Movement Vault's APPEARS IN WOD reference) must read
// this, not getWeekStart(today)/getCurrentWeek() directly -- otherwise, in
// the window right after a real Sunday 6pm ET release but before local
// midnight, it's stranded showing the week that just ended (getWeekStart's
// own literal calendar week still includes today, Sunday) instead of
// jumping to the new one the release just made current. Every ordinary
// day, the two agree exactly, so this is never a second, competing
// schedule. Plain, non-hook function -- usable both inside a hook
// (useReleasedWeek below) and from a component that already has
// `currentWeek` in hand (e.g. SearchModal, which also needs the raw
// ScheduledWeek for isCowDayFor).
export function releasedWeekMonday(currentWeek: ScheduledWeek | null, today: Date = new Date()): Date {
  return currentWeek ? new Date(currentWeek.weekStartDate) : getWeekStart(today);
}

// The full Mon-Sun week (with weekday WODs + weekend flags, exactly like
// getCurrentWeek()) anchored to the released week's own Monday instead of
// today's literal calendar-week Monday -- see releasedWeekMonday above.
export function useReleasedWeek(): WeekDay[] {
  const { currentWeek } = useScheduledContent();
  return getWeekFromMonday(releasedWeekMonday(currentWeek));
}

// A weekday's real WOD, as shown to members. Priority order: (1) a real,
// released Round 46 scheduled week covering this calendar week — the new
// server-side system, Mon/Tue/Thu/Fri only; Wednesday returns undefined
// here even though `day.wod` (the legacy fallback) still has one, since a
// covered week's Wednesday is COW day now (see useIsCowDay) — (2) Doc's
// admin-published local Content Library entry for this exact calendar date
// (the pre-existing single-entry override, still fully live for any week
// the new system hasn't covered), otherwise (3) the standing default from
// WEEKDAY_WODS. Per the brief: "the 4-WOD shape applies to scheduled weeks
// going forward only" — a week with no real scheduled-system coverage is
// completely unaffected, still 5 real WOD days exactly as before.
export function useWeekdayWod(day: WeekDay): DayWod | undefined {
  const { workouts } = useContentLibrary();
  const { weeks } = useScheduledContent();
  if (!day.wod) return undefined;

  const scheduled = releasedWeekOf(day.date, weeks);
  if (scheduled) {
    if (day.wod.key === 'wed') return undefined;
    const match = scheduled.wods.find((w) => w.dayOfWeek === (day.wod!.key as ScheduledDayOfWeek));
    if (match) {
      return {
        key: day.wod.key,
        title: match.name,
        moves: match.movements,
        videoUrl: match.videoUrl || undefined,
        format: match.format || undefined,
        formatDescription: match.formatDescription || undefined,
        notes: match.notes || undefined,
        numberedList: match.numberedList ?? null,
      };
    }
    return undefined;
  }

  const override = findPublishedFor(workouts, 'wod', day.date);
  if (!override) return day.wod;
  return {
    key: day.wod.key,
    title: override.name,
    moves: override.movements,
    videoUrl: override.videoUrl || undefined,
    format: override.format || undefined,
    formatDescription: override.formatDescription || undefined,
    notes: override.notes || undefined,
    numberedList: override.numberedList ?? null,
  };
}

// True only for Wednesday, only when a real released scheduled week covers
// this calendar week — the signal DocsWodsScreen/DayPanel use to render
// "this is COW day, go post your score" instead of the legacy "Rest day."
export function useIsCowDay(day: WeekDay): boolean {
  const { weeks } = useScheduledContent();
  return isCowDayFor(day, releasedWeekOf(day.date, weeks));
}

// Whether Monthly Unlimited's SHOW TOMORROW'S WORKOUT preference is
// currently hiding this specific day's workout — only ever true for a day
// after today (today's own workout always shows) and only for a member on
// the in_person_unlimited tier who has turned the preference off. Every
// other tier sees no change at all.
export function useTomorrowsWorkoutHidden(day: WeekDay): boolean {
  const { tier } = useMembership();
  const { showTomorrowsWorkout } = useProfile();
  return tier === 'in_person_unlimited' && !showTomorrowsWorkout && isFutureDay(day);
}

const WEEKDAY_FULL_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// FIX ROUND: the hidden-day card always read "Revealed tomorrow." for
// every future day the preference hides -- true for the very next day,
// but a genuine mismatch for any day further out (this app's own date
// strips reach several days ahead, not just one). Exactly one calendar
// day out still reads "Revealed tomorrow."; any later day names the real
// weekday instead ("Revealed Thursday."). Reveal timing itself: a hidden
// day becomes visible the instant the member's own DEVICE clock crosses
// local midnight into that calendar date -- isFutureDay/this function
// both compare against `new Date()` at local-midnight granularity, same
// as every other day-boundary check in data/content.ts. This has no
// connection to Eastern time or the Sunday 6pm release mechanism
// (Round 46/ScheduledContentContext) -- it's purely the viewer's own
// device calendar rolling over.
export function revealLabelFor(day: WeekDay, today: Date = new Date()): string {
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (isSameDay(day.date, tomorrow)) return 'Revealed tomorrow.';
  return `Revealed ${WEEKDAY_FULL_NAMES[day.date.getDay()]}.`;
}

export function useSundaySetup(date: Date): SundaySetupContent {
  const { workouts, quoteCycleAnchor } = useContentLibrary();
  const entry = findPublishedFor(workouts, 'sunday_setup', date);
  const quoteIndex = entry?.quoteOverrideIndex ?? defaultQuoteIndexForSunday(date, new Date(quoteCycleAnchor));
  return {
    prepFocus: entry?.formatDescription.trim() ? entry.formatDescription.trim() : null,
    quote: SUNDAY_QUOTES[quoteIndex],
  };
}

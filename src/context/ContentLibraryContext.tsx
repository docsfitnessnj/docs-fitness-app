import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useProfile } from './ProfileContext';
import { getNextSunday, getWeekStart } from '../data/content';
import { CONTENT_LIBRARY_SEED, CONTENT_LIBRARY_SEED_VERSION } from '../data/contentLibrarySeed';
import { getChallengeCycle } from '../lib/challengeSchedule';
import { loadJSON, loadSeededArray, resetToSeedArray, saveJSON } from '../lib/storage';
import { supabase } from '../lib/supabaseClient';

// Deliberately NOT prefixed "docsfitness." (see storage.ts's clearAppStorage,
// which sweeps every key under that prefix on sign-out). Doc's draft content
// calendar isn't per-account app state — it's Doc's own working data, and
// nothing about a demo sign-out (kept around for showing the app off) should
// be able to wipe out weeks of drafted workouts.
const STORAGE_KEY = 'contentLibraryDrafts.v1';

// 'steady_state' is STEADY STATE SATURDAY (the Zone 2 cardio day) and
// 'sunday_setup' is SUNDAY SETUP (prep focus + a quote, no workout) — see
// weekendContent.ts, which is what actually reads these for members. Both
// live in this same local drafts system as WOD/COW, one entry per calendar
// Saturday/Sunday, matched by exact release date rather than "most recent."
export type ContentWorkoutType = 'wod' | 'cow' | 'steady_state' | 'sunday_setup';
// 'published' is what members can actually see, once a real backend is
// wired up — "scheduled" is a manual, single-entry-only intermediate state
// (set from the workout form); the bulk PUBLISH/UNPUBLISH THIS WEEK and
// per-day controls in the SCHEDULE tab only ever move an entry directly
// between 'draft' and 'published'.
export type ContentWorkoutStatus = 'draft' | 'scheduled' | 'published';
// How a Challenge of the Week is scored on the live leaderboard (see
// LeaderboardEntry in ChallengeContext) — only meaningful for type 'cow';
// a WOD entry leaves this unset. Required to save a COW entry (enforced in
// ContentWorkoutForm) since the leaderboard can't render without knowing
// which column(s) to show.
//
// Round 44: the owner-facing names are FOR TIME / AMRAP / EMOM — but the
// underlying stored VALUES for the first two are left exactly as they were
// ('time' / 'rounds_reps'), never renamed, since this is purely a display
// label change and renaming the value itself would mean rewriting every
// already-saved Content Library entry and the already-mirrored
// `challenges.scoring_type` rows in Supabase for no functional benefit.
// 'emom' is the one genuinely new value (migration_028 widened the
// database's own check constraint to allow it) — an endless-EMOM Challenge
// scores on completed minutes (stored in challenge_entries.rounds, the
// same column AMRAP already uses for round count) plus the reps reached in
// the minute the member broke (challenge_entries.reps) — no new column
// needed. 'rounds' stays the existing legacy fallback, never offered as a
// new choice (see ContentWorkoutForm's own SCORING_TYPE_OPTIONS).
export type ContentCowScoringType = 'time' | 'rounds' | 'rounds_reps' | 'emom';

export const SCORING_TYPE_LABELS: Record<ContentCowScoringType, string> = {
  time: 'FOR TIME',
  rounds: 'ROUNDS',
  rounds_reps: 'AMRAP',
  emom: 'EMOM',
};

// Round 39: THE COW's own "prescribed kettlebells" line — Rx/Scaled/
// Modified, one set for DUDES and one for FEMALES. Free text per level
// (not a number), same reasoning as every other kettlebell-size field in
// this app (see migration_021/AGENTS.md) — Doc writes "32kg", not "32".
export type KettlebellLevels = { rx: string; scaled: string; modified: string };

export type ContentWorkout = {
  id: string;
  name: string;
  // The raw source title (e.g. straight off YouTube), unmodified — kept
  // alongside the cleaned `name` in case the cleanup is ever imperfect,
  // same reasoning as Movement's `originalTitle`.
  originalTitle: string;
  type: ContentWorkoutType;
  // e.g. "30min AMRAP", "5 Rounds", "EMOM 12".
  format: string;
  formatDescription: string;
  // One movement per line, free text — matched against THE MOVEMENT VAULT
  // by name/alias wherever possible (see movementMatcher.ts) so the tappable
  // video links work automatically once this is real WOD/COW content.
  movements: string[];
  videoUrl: string;
  notes: string;
  // CHECKPOINT 6 TUNE UP 1: null/undefined lets shouldNumberMovements()
  // decide automatically from `format`; true/false always wins. No form
  // writes this today (only the server-side scheduled system's own
  // WodEditor does -- see ScheduledWeeksScreen.tsx -- since that's where
  // Doc's real, going-forward WOD content actually lives), but the field
  // is here so a 'wod'/'steady_state' entry's own render stays consistent
  // if a future round ever adds a matching switch to this form too.
  numberedList?: boolean | null;
  scoringType?: ContentCowScoringType;
  // Round 39: THE COW's own structured body — DOC'S PRESCRIBED
  // KETTLEBELLS, THE WORK, and THE CATCH, as rendered sections rather than
  // free-form `notes` text. 'cow' only; every field optional so an older
  // or simpler Challenge (nothing set here) falls back to the plain
  // format/movements display DocsCowsScreen already had. The penalty
  // list and `theWork`'s own movement mentions are matched against THE
  // MOVEMENT VAULT exactly like every other movement text in this app —
  // see TappableMovementText.
  kettlebellsDudes?: KettlebellLevels;
  kettlebellsFemales?: KettlebellLevels;
  // The main task, e.g. "50 Pull Ups, for time.\nSubs: ...". DocsCowsScreen
  // renders its own first line bold.
  theWork?: string;
  // "Every time you drop off the bar, pay the toll:"
  catchIntro?: string;
  // One penalty per line, e.g. "8 Swings" — rendered in a boxed list.
  catchPenalties?: string[];
  // The plain line after the penalty box, e.g. "Then get back on the bar
  // right where you left off."
  catchFollowUp?: string;
  // The closing note, e.g. "Your time stops when you finish the toll
  // after your final pull up." DocsCowsScreen renders its own first
  // sentence bold.
  finishNote?: string;
  // 'sunday_setup' only — a specific pick from SUNDAY_QUOTES for this one
  // week, overriding the automatic cycle. Undefined means "use whatever
  // the cycle assigns this Sunday" (the normal case).
  quoteOverrideIndex?: number;
  // Epoch ms — the moment this workout is meant to go live.
  releaseAt: number;
  status: ContentWorkoutStatus;
  // True once this entry occupies an actual day in the SCHEDULE tab's
  // calendar (releaseAt is then that day, not just a placeholder default).
  // A freshly-added entry (single form or bulk import) starts unscheduled
  // — it shows as UNUSED in the WODS/COWS inventory list until it's placed.
  scheduled?: boolean;
  createdAt: number;
  updatedAt: number;
};

export type ContentWorkoutInput = Omit<ContentWorkout, 'id' | 'createdAt' | 'updatedAt'>;

let idCounter = 0;
function nextId(): string {
  idCounter += 1;
  return `content-${Date.now()}-${idCounter}`;
}

type ContentLibraryContextValue = {
  workouts: ContentWorkout[];
  addWorkout: (input: ContentWorkoutInput) => void;
  updateWorkout: (id: string, input: ContentWorkoutInput) => void;
  deleteWorkout: (id: string) => void;
  // Bulk paste import — already-parsed entries, appended as new drafts.
  importWorkouts: (inputs: ContentWorkoutInput[]) => void;
  // Sets every scheduled workout whose releaseAt falls inside
  // [weekStart, weekStart+7d) to PUBLISHED, or back to DRAFT — the bulk
  // per-week actions in the SCHEDULE tab.
  publishWeek: (weekStart: number) => void;
  unpublishWeek: (weekStart: number) => void;
  // Per-day equivalent, acting on one entry directly by id.
  publishDay: (id: string) => void;
  unpublishDay: (id: string) => void;
  // Discards every local draft/edit and reloads CONTENT_LIBRARY_SEED
  // exactly as shipped — the admin "RESET TO SEED" control, for a device
  // whose local drafts have drifted too far to trust (or just to start
  // clean after testing). Distinct from the automatic merge loadSeededArray
  // does on load, which only ever *adds* missing seed entries and never
  // discards anything.
  resetToSeed: () => void;
  // The Sunday whose quote counts as #1 in the 12-week cycle — every other
  // Sunday's default quote is computed relative to this one (see
  // defaultQuoteIndexForSunday in sundayQuotes.ts). Exposed as a plain
  // epoch-ms number so the admin screen can display and reset it.
  quoteCycleAnchor: number;
  // Doc's RESTART QUOTES FROM THE TOP control — jumps the anchor to the
  // next upcoming Sunday so the cycle starts over at quote #1 from there.
  restartQuoteCycle: () => void;
};

const ContentLibraryContext = createContext<ContentLibraryContextValue | undefined>(undefined);

// Not "docsfitness."-prefixed for the same reason as STORAGE_KEY above —
// this is Doc's own admin setting, not per-account state a demo sign-out
// should ever clear.
const QUOTE_CYCLE_ANCHOR_KEY = 'sundayQuoteCycleAnchor.v1';

export function ContentLibraryProvider({ children }: { children: React.ReactNode }) {
  const { isAdmin } = useProfile();
  const [workouts, setWorkouts] = useState<ContentWorkout[]>(() =>
    loadSeededArray(STORAGE_KEY, CONTENT_LIBRARY_SEED, CONTENT_LIBRARY_SEED_VERSION)
  );
  // Defaults to the first upcoming Sunday as of whenever this device first
  // loads the app — "starting with the first upcoming Sunday" — then stays
  // put across reloads once saved, regardless of what day it happens to be
  // when read back.
  const [quoteCycleAnchor, setQuoteCycleAnchor] = useState<number>(() =>
    loadJSON<number | null>(QUOTE_CYCLE_ANCHOR_KEY, null) ?? getNextSunday().getTime()
  );

  useEffect(() => {
    saveJSON(STORAGE_KEY, workouts);
  }, [workouts]);

  // Mirrors every published Challenge of the Week's title/scoring/week
  // window into Supabase's `challenges` table — the local Content Library
  // (this whole file) is otherwise device-only, so without this the
  // Saturday-close backend job that awards COW CHAMP (see
  // supabase/migration_004.sql) would have no way to know which challenge
  // just closed, how it's scored, or which challenge_entries rows belong to
  // it. Best-effort, same fire-and-forget pattern as every badge_grants
  // write elsewhere in this app — a member who isn't Doc can't write here
  // anyway (see the migration's admin-only insert/update policy).
  useEffect(() => {
    // Only ever attempted from Doc's own signed-in session — the backend
    // rejects anyone else's write anyway (see the migration's admin-only
    // insert/update policy), so this just skips a pointless network call
    // for every other member's client.
    if (!isAdmin) return;
    const publishedCows = workouts.filter((w) => w.type === 'cow' && w.status === 'published' && w.scoringType);
    if (publishedCows.length === 0) return;
    const rows = publishedCows.map((w) => {
      // Each Challenge is scored against the Sunday-6pm-ET-to-Saturday-
      // 12pm-ET cycle it was actually released into, not a Monday-anchored
      // week — see lib/challengeSchedule.ts. A releaseAt that lands inside
      // an already-CLOSED window (Doc publishing next week's Challenge
      // during the Saturday-to-Sunday freeze) belongs to the cycle that
      // hasn't opened yet, not the one that's already closing — otherwise
      // it would sync with a week_end already in the past and the award
      // job would immediately (and wrongly) mark it scored with zero
      // entries, before its real run ever starts.
      let cycle = getChallengeCycle(new Date(w.releaseAt));
      if (cycle.isClosed) cycle = getChallengeCycle(cycle.nextCycleStart);
      return {
        id: w.id,
        title: w.name,
        scoring_type: w.scoringType,
        week_start: cycle.cycleStart.toISOString(),
        week_end: cycle.closeAt.toISOString(),
      };
    });
    supabase
      .from('challenges')
      .upsert(rows, { onConflict: 'id' })
      .then(() => {});
  }, [workouts, isAdmin]);

  useEffect(() => {
    saveJSON(QUOTE_CYCLE_ANCHOR_KEY, quoteCycleAnchor);
  }, [quoteCycleAnchor]);

  const value = useMemo<ContentLibraryContextValue>(
    () => ({
      workouts,
      addWorkout: (input) => {
        const now = Date.now();
        setWorkouts((prev) => [...prev, { ...input, id: nextId(), createdAt: now, updatedAt: now }]);
      },
      updateWorkout: (id, input) => {
        setWorkouts((prev) =>
          prev.map((w) => (w.id === id ? { ...w, ...input, id: w.id, createdAt: w.createdAt, updatedAt: Date.now() } : w))
        );
      },
      deleteWorkout: (id) => {
        setWorkouts((prev) => prev.filter((w) => w.id !== id));
      },
      importWorkouts: (inputs) => {
        const now = Date.now();
        setWorkouts((prev) => [
          ...prev,
          ...inputs.map((input, i) => ({ ...input, id: nextId(), createdAt: now + i, updatedAt: now + i })),
        ]);
      },
      publishWeek: (weekStart) => {
        const weekEnd = weekStart + 7 * 24 * 60 * 60 * 1000;
        setWorkouts((prev) =>
          prev.map((w) =>
            w.releaseAt >= weekStart && w.releaseAt < weekEnd ? { ...w, status: 'published', updatedAt: Date.now() } : w
          )
        );
      },
      unpublishWeek: (weekStart) => {
        const weekEnd = weekStart + 7 * 24 * 60 * 60 * 1000;
        setWorkouts((prev) =>
          prev.map((w) =>
            w.releaseAt >= weekStart && w.releaseAt < weekEnd ? { ...w, status: 'draft', updatedAt: Date.now() } : w
          )
        );
      },
      publishDay: (id) => {
        setWorkouts((prev) => prev.map((w) => (w.id === id ? { ...w, status: 'published', updatedAt: Date.now() } : w)));
      },
      unpublishDay: (id) => {
        setWorkouts((prev) => prev.map((w) => (w.id === id ? { ...w, status: 'draft', updatedAt: Date.now() } : w)));
      },
      resetToSeed: () => {
        setWorkouts(resetToSeedArray(STORAGE_KEY, CONTENT_LIBRARY_SEED, CONTENT_LIBRARY_SEED_VERSION));
      },
      quoteCycleAnchor,
      restartQuoteCycle: () => setQuoteCycleAnchor(getNextSunday().getTime()),
    }),
    [workouts, quoteCycleAnchor]
  );

  return <ContentLibraryContext.Provider value={value}>{children}</ContentLibraryContext.Provider>;
}

export function useContentLibrary() {
  const ctx = useContext(ContentLibraryContext);
  if (!ctx) {
    throw new Error('useContentLibrary must be used within a ContentLibraryProvider');
  }
  return ctx;
}

// A week "belongs to" the calendar month containing its Monday — so a week
// that spans a month boundary (e.g. Mon Jan 26 - Sun Feb 1) groups under
// January, the month Doc actually planned it in.
export function weekMonthKey(weekStart: number): string {
  const d = new Date(weekStart);
  // Zero-padded month so plain string comparison (used to sort months below)
  // still sorts chronologically — "2026-08" < "2026-11", where unpadded
  // "2026-8" would not be.
  return `${d.getFullYear()}-${String(d.getMonth()).padStart(2, '0')}`;
}

// Plain calendar-day count of this month's Monday-Friday dates — e.g.
// September 2026 (a 30-day month starting on a Tuesday) has 22, not a
// multiple of 5, since its first and last weeks are only partially inside
// the month. Deliberately independent of the Monday-owns-the-week
// convention above: that convention decides which week CARD a week
// renders under, but the WODS tab's month-header count ("18 of 22") is a
// literal weekday tally for the calendar month itself, so a boundary week
// split across two months still adds up to the right total across both
// month headers.
export function countWeekdaysInMonth(monthKey: string): number {
  const [year, month] = monthKey.split('-').map(Number);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  let count = 0;
  for (let day = 1; day <= daysInMonth; day++) {
    const weekday = new Date(year, month, day).getDay();
    if (weekday >= 1 && weekday <= 5) count++;
  }
  return count;
}

// How many Mondays (i.e. how many distinct weeks) start inside this
// calendar month — the COWS tab's target denominator ("3 of 4"). Computed
// directly from the calendar rather than from `MonthGroup.weeks.length`,
// since that array only contains weeks that already have at least one
// entry — a month with zero Challenges drafted would otherwise show "0 of
// 0" (looks complete) instead of "0 of 4" (visibly missing everything).
export function countMondaysInMonth(monthKey: string): number {
  const [year, month] = monthKey.split('-').map(Number);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  let count = 0;
  for (let day = 1; day <= daysInMonth; day++) {
    if (new Date(year, month, day).getDay() === 1) count++;
  }
  return count;
}

export function monthLabel(monthKey: string): string {
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(year, month, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }).toUpperCase();
}

export function weekLabel(weekStart: number): string {
  const start = new Date(weekStart);
  const end = new Date(weekStart + 6 * 24 * 60 * 60 * 1000);
  const startStr = start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const endStr =
    start.getMonth() === end.getMonth()
      ? end.toLocaleDateString('en-US', { day: 'numeric' })
      : end.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return `${startStr}–${endStr}`.toUpperCase();
}

export type WeekGroup = {
  weekStart: number;
  workouts: ContentWorkout[];
  wodCount: number;
  cowCount: number;
  isComplete: boolean;
};

export type MonthGroup = {
  monthKey: string;
  weeks: WeekGroup[];
};

// The weekly rhythm: 4 Doc's WODs (Mon/Tue/Thu/Fri) + 1 Challenge of the
// Week (Wed). Used both for the month/week accordion's at-a-glance gap
// indicator and for the RELEASE THIS WEEK review panel — already matched
// ContentLibraryScreen.tsx's own scheduleRowsForWeek, which has modeled a
// week as exactly this shape since long before Round 46's real 4-WOD week;
// this constant was the one place still saying 5.
export const WEEKLY_WOD_TARGET = 4;
export const WEEKLY_COW_TARGET = 1;

// Groups every workout by month -> week (Monday-start), sorted chronologically.
export function groupWorkoutsByMonth(workouts: ContentWorkout[]): MonthGroup[] {
  const byWeek = new Map<number, ContentWorkout[]>();
  for (const w of workouts) {
    const weekStart = getWeekStart(new Date(w.releaseAt)).getTime();
    const list = byWeek.get(weekStart);
    if (list) list.push(w);
    else byWeek.set(weekStart, [w]);
  }

  const weekGroups: WeekGroup[] = Array.from(byWeek.entries())
    .map(([weekStart, list]) => {
      const sorted = [...list].sort((a, b) => a.releaseAt - b.releaseAt);
      const wodCount = sorted.filter((w) => w.type === 'wod').length;
      const cowCount = sorted.filter((w) => w.type === 'cow').length;
      return {
        weekStart,
        workouts: sorted,
        wodCount,
        cowCount,
        isComplete: wodCount === WEEKLY_WOD_TARGET && cowCount === WEEKLY_COW_TARGET,
      };
    })
    .sort((a, b) => a.weekStart - b.weekStart);

  const byMonth = new Map<string, WeekGroup[]>();
  for (const group of weekGroups) {
    const key = weekMonthKey(group.weekStart);
    const list = byMonth.get(key);
    if (list) list.push(group);
    else byMonth.set(key, [group]);
  }

  return Array.from(byMonth.entries())
    .map(([monthKey, weeks]) => ({ monthKey, weeks }))
    .sort((a, b) => (a.monthKey > b.monthKey ? 1 : -1));
}

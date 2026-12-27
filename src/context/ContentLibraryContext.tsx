import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { getNextSunday } from '../data/content';
import { loadJSON, saveJSON } from '../lib/storage';

// The WEEKEND section only: Steady State Saturday and Sunday Setup. WODs and
// COWs live on the server release schedule (ScheduledContentContext), and the
// older ones are read only in data/contentLibrarySeed.ts.
//
// Deliberately NOT prefixed "docsfitness." (see storage.ts's clearAppStorage,
// which sweeps every key under that prefix on sign-out).
const STORAGE_KEY = 'contentWeekend.v1';
// Where weekend entries were kept before, together with WOD and COW drafts.
// Read once, never written.
const OLD_DRAFTS_KEY = 'contentLibraryDrafts.v1';

// 'steady_state' is STEADY STATE SATURDAY (the Zone 2 cardio day) and
// 'sunday_setup' is SUNDAY SETUP (prep focus + a quote, no workout) — see
// weekendContent.ts. One entry per calendar Saturday/Sunday, matched by exact
// release date. 'wod' and 'cow' are only ever archived workouts.
export type ContentWorkoutType = 'wod' | 'cow' | 'steady_state' | 'sunday_setup';
export type ContentWorkoutStatus = 'draft' | 'scheduled' | 'published';
// How a Challenge of the Week is scored on the live leaderboard (see
// LeaderboardEntry in ChallengeContext) — only meaningful for type 'cow';
// a WOD entry leaves this unset.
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
// new choice.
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
  // Only on archived workouts, from the calendar they used to sit on.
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
  // Weekend entries only.
  workouts: ContentWorkout[];
  addWorkout: (input: ContentWorkoutInput) => void;
  updateWorkout: (id: string, input: ContentWorkoutInput) => void;
  deleteWorkout: (id: string) => void;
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
  const [workouts, setWorkouts] = useState<ContentWorkout[]>(
    () =>
      loadJSON<ContentWorkout[] | null>(STORAGE_KEY, null) ??
      loadJSON<ContentWorkout[]>(OLD_DRAFTS_KEY, []).filter((w) => w.type === 'steady_state' || w.type === 'sunday_setup')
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

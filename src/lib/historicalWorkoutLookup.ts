// CHECKPOINT 7: looking up a WOD's or a COW's own full content (format,
// movements, HOW TO DO IT, prescribed kettlebells, etc.) for a COMPLETION
// FROM THE PAST, for the new read-only detail panel in MY COMPLETED
// WORKOUTS. Neither `wod_completions` nor `challenge_entries` stores a
// snapshot of the workout's own full content at all -- only its title (and,
// for a WOD, which weekday slot it filled) -- so this is a real lookup
// against the two live content sources (ScheduledContentContext's own
// `weeks`, confirmed by reading its own fetch directly to carry the COMPLETE,
// unbounded history with no date-range filter of any kind, and
// ContentLibraryContext's own `workouts`, a permanent, never-pruned local
// array), never a stored copy. A completion whose own content can no longer
// be matched against either source (the content was since deleted, or
// predates both systems entirely) degrades honestly -- this returns `null`,
// and the panel shows a plain "not available" line rather than guessing or
// crashing.
import { ContentWorkout } from '../context/ContentLibraryContext';
import { CurrentChallenge } from '../context/ChallengeContext';
import { ScheduledWeek } from '../context/ScheduledContentContext';
import { getWeekStart, isSameDay, STEADY_STATE_SATURDAY_KEY, WEEKDAY_WODS } from '../data/content';

export type HistoricalWod = {
  format?: string;
  formatDescription?: string;
  moves: string[];
  notes?: string;
  numberedList?: boolean | null;
};

// A WOD completion's own `dayKey` ('mon'/'tue'/'thu'/'fri', or the Saturday
// key) plus its own `timestamp` (the real calendar date of the workout
// itself, not when it was marked complete -- see WorkoutLogContext's
// toggleCompleted) together pin down EXACTLY which real week/day this was,
// so matching by date is unambiguous even when Doc has reused the same
// workout name across several different weeks with different real content
// each time. Title matching is kept only as a last-resort fallback, for a
// completion whose own date can't be matched against either live content
// source at all (the week was since removed, or this predates both
// systems).
export function findHistoricalWod(
  dayKey: string,
  timestamp: number,
  title: string,
  scheduledWeeks: ScheduledWeek[],
  contentWorkouts: ContentWorkout[]
): HistoricalWod | null {
  const completedDate = new Date(timestamp);
  const weekMonday = getWeekStart(completedDate).getTime();
  const isSaturday = dayKey === STEADY_STATE_SATURDAY_KEY;

  if (!isSaturday) {
    const week = scheduledWeeks.find((w) => w.weekStartDate === weekMonday);
    const scheduledWod = week?.wods.find((w) => w.dayOfWeek === dayKey);
    if (scheduledWod) {
      return {
        format: scheduledWod.format,
        formatDescription: scheduledWod.formatDescription,
        moves: scheduledWod.movements,
        notes: scheduledWod.notes,
        numberedList: scheduledWod.numberedList,
      };
    }
  }

  const localType = isSaturday ? 'steady_state' : 'wod';
  const localByDate = contentWorkouts.find((w) => w.type === localType && isSameDay(new Date(w.releaseAt), completedDate));
  if (localByDate) {
    return {
      format: localByDate.format,
      formatDescription: localByDate.formatDescription,
      moves: localByDate.movements,
      notes: localByDate.notes,
      numberedList: localByDate.numberedList,
    };
  }

  // Last resort -- by title, picking whichever real match released most
  // recently, same as every other "more than one candidate" tie-break in
  // this app.
  const normalizedTitle = title.trim().toLowerCase();
  const scheduledTitleMatches = scheduledWeeks
    .flatMap((w) => w.wods.map((wod) => ({ releaseAt: w.releaseAt, wod })))
    .filter(({ wod }) => wod.name.trim().toLowerCase() === normalizedTitle)
    .sort((a, b) => b.releaseAt - a.releaseAt);
  if (scheduledTitleMatches.length > 0) {
    const { wod } = scheduledTitleMatches[0];
    return { format: wod.format, formatDescription: wod.formatDescription, moves: wod.movements, notes: wod.notes, numberedList: wod.numberedList };
  }

  const localTitleMatches = contentWorkouts
    .filter((w) => (w.type === 'wod' || w.type === 'steady_state') && w.name.trim().toLowerCase() === normalizedTitle)
    .sort((a, b) => b.releaseAt - a.releaseAt);
  if (localTitleMatches.length > 0) {
    const w = localTitleMatches[0];
    return { format: w.format, formatDescription: w.formatDescription, moves: w.movements, notes: w.notes, numberedList: w.numberedList };
  }

  // The 5 legacy WEEKDAY_WODS entries predate every real content system and
  // carry no format/notes of their own, so a match here is movements only.
  const legacyMatch = WEEKDAY_WODS.find((w) => w.title.trim().toLowerCase() === normalizedTitle);
  if (legacyMatch) {
    return { format: legacyMatch.format, formatDescription: legacyMatch.formatDescription, moves: legacyMatch.moves, notes: legacyMatch.notes, numberedList: legacyMatch.numberedList };
  }

  return null;
}

export type HistoricalCow = Pick<
  CurrentChallenge,
  | 'format'
  | 'formatDescription'
  | 'movements'
  | 'scoringType'
  | 'kettlebellsDudes'
  | 'kettlebellsFemales'
  | 'theWork'
  | 'catchIntro'
  | 'catchPenalties'
  | 'catchFollowUp'
  | 'finishNote'
  | 'kettlebells'
  | 'catchText'
>;

// A COW score's own `createdAt` falls SOMEWHERE inside that week's open
// scoring window (Sunday 6pm ET through the following Saturday noon), never
// pinned to one exact calendar day the way a WOD is -- so rather than
// date-matching one specific day, this mirrors useCurrentChallenge()'s own
// "whichever real Challenge released most recently at or before this
// moment" rule exactly, just asking it about the entry's own `createdAt`
// instead of "right now". Title is never consulted at all for COW: Doc's
// own COW names are already far less likely to repeat than a recurring WOD
// name, and the date-anchored rule above is both simpler and already
// unambiguous for this one content type.
export function findHistoricalCow(
  createdAt: number,
  scheduledWeeks: ScheduledWeek[],
  contentWorkouts: ContentWorkout[]
): HistoricalCow | null {
  type Candidate = { releaseAt: number } & HistoricalCow;

  const localCandidates: Candidate[] = contentWorkouts
    .filter((w) => w.type === 'cow' && w.status === 'published' && w.releaseAt <= createdAt)
    .map((w) => ({
      releaseAt: w.releaseAt,
      format: w.format,
      formatDescription: w.formatDescription,
      movements: w.movements,
      scoringType: w.scoringType ?? null,
      kettlebellsDudes: w.kettlebellsDudes,
      kettlebellsFemales: w.kettlebellsFemales,
      theWork: w.theWork,
      catchIntro: w.catchIntro,
      catchPenalties: w.catchPenalties,
      catchFollowUp: w.catchFollowUp,
      finishNote: w.finishNote,
    }));

  const scheduledCandidates: Candidate[] = scheduledWeeks
    .filter((w) => !!w.cow && w.releaseAt <= createdAt)
    .map((w) => ({
      releaseAt: w.releaseAt,
      format: '',
      formatDescription: '',
      movements: [],
      scoringType: w.cow!.scoringType,
      theWork: w.cow!.theWork,
      finishNote: w.cow!.finishNote,
      kettlebells: w.cow!.kettlebells,
      catchText: w.cow!.theCatch,
    }));

  const best = [...localCandidates, ...scheduledCandidates].sort((a, b) => b.releaseAt - a.releaseAt)[0];
  if (!best) return null;
  const { releaseAt: _releaseAt, ...rest } = best;
  return rest;
}

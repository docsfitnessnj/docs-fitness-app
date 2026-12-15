// CHECKPOINT 7, item 12: the one shared, scoring type aware, blank
// filtering results line for a COW score -- replacing the unconditional
// string templates that used to build this text separately in
// MyWorkoutsScreen (the challenge entries line) and the leaderboard's own
// primary score. DocsCowsScreen's own EntryForm stores a plain middle dot
// as its own "nothing was entered here" placeholder for a field that genuinely
// isn't shown for a given scoring type (e.g. TIME on an AMRAP entry) -- never
// a real score. Treating that dot the same as a genuinely empty string, in
// one place, is what stops a results line from ever showing a label with
// no number next to it, or a dot with nothing real on one side.
import { ContentCowScoringType } from '../context/ContentLibraryContext';
import { formatKettlebellKg } from './kettlebellDisplay';

function isBlankScoreField(value: string | null | undefined): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  return trimmed === '' || trimmed === '·';
}

export type ChallengeResultsFields = {
  time?: string | null;
  rounds?: string | null;
  reps?: string | null;
  kettlebell?: string | null;
};

// MY COMPLETED WORKOUTS' own row-level "results were logged" checkmark
// (item 5) -- the same blank/placeholder-dot check the full results line
// below already applies, exposed on its own so a row can decide whether to
// show the mark without first resolving the entry's own scoringType (a
// real lookup the row doesn't need to do at all; only the opened panel,
// which already has it, does).
export function hasAnyChallengeResult(entry: Pick<ChallengeResultsFields, 'time' | 'rounds' | 'reps'>): boolean {
  return !isBlankScoreField(entry.time) || !isBlankScoreField(entry.rounds) || !isBlankScoreField(entry.reps);
}

// Used by LeaderboardRow's own scoreBadge and IdentitySidebar's compact
// leaderboard preview -- just the score itself, never the kettlebell. Blank
// aware the same way as the full line below, so a malformed/legacy entry
// (nothing real on it at all) reads as an empty string rather than a bare
// placeholder dot.
export function formatChallengePrimaryScore(
  entry: Pick<ChallengeResultsFields, 'time' | 'rounds' | 'reps'>,
  scoringType: ContentCowScoringType | null | undefined
): string {
  const time = isBlankScoreField(entry.time) ? undefined : entry.time!.trim();
  const rounds = isBlankScoreField(entry.rounds) ? undefined : entry.rounds!.trim();
  const reps = isBlankScoreField(entry.reps) ? undefined : entry.reps!.trim();
  const isTimeScoring = scoringType === 'time' || scoringType == null;
  if (isTimeScoring && time) return time;
  if (rounds) return `${rounds}${reps ? ` +${reps}` : ''}`;
  return time ?? '';
}

// The full "10:00 · 24kg" / "14 rounds + 3 reps · 24kg" line for MY
// COMPLETED WORKOUTS' own read-only history panel -- FOR TIME shows the
// time then the bell; AMRAP/rounds_reps and EMOM show rounds (minutes, for
// EMOM) plus an optional reps part, then the bell; an unresolved/legacy
// scoring type shows whichever of time/rounds+reps is genuinely present,
// time first, then the bell. Returns an empty string when nothing real was
// ever entered at all.
export function formatChallengeResultsLine(
  entry: ChallengeResultsFields,
  scoringType: ContentCowScoringType | null | undefined
): string {
  const kettlebell = isBlankScoreField(entry.kettlebell) ? undefined : formatKettlebellKg(entry.kettlebell!.trim());
  const rounds = isBlankScoreField(entry.rounds) ? undefined : entry.rounds!.trim();
  const reps = isBlankScoreField(entry.reps) ? undefined : entry.reps!.trim();
  const time = isBlankScoreField(entry.time) ? undefined : entry.time!.trim();

  const roundsWord = scoringType === 'emom' ? 'minutes' : 'rounds';
  const roundsAndReps = rounds ? `${rounds} ${roundsWord}${reps ? ` + ${reps} reps` : ''}` : undefined;

  let parts: (string | undefined)[];
  if (scoringType === 'time') {
    parts = [time, kettlebell];
  } else if (scoringType === 'rounds' || scoringType === 'rounds_reps' || scoringType === 'emom') {
    parts = [roundsAndReps, kettlebell];
  } else {
    parts = [time, roundsAndReps, kettlebell];
  }
  return parts.filter((p): p is string => !!p).join(' · ');
}

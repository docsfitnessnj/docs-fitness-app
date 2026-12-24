import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from './AuthContext';
import { ContentCowScoringType, KettlebellLevels, useContentLibrary } from './ContentLibraryContext';
import { ScheduledCow, ScheduledWeek, useScheduledContent } from './ScheduledContentContext';
import { getChallengeCycle } from '../lib/challengeSchedule';
import { checkPersonalBest } from '../lib/personalBest';
import { isBackendUnavailableError, supabase } from '../lib/supabaseClient';
import { showUndoToast } from '../lib/undoToast';

// The label next to a member's name on the leaderboard — computed live from
// their own profile's "how do you train" answer, never stored on the entry
// itself, so it always reflects where they train *now* (see
// tagFromHowTrain below).
export type ChallengeTag = 'Boathouse Crew' | 'Online';

// Round 39, Part 5: an OPTIONAL Rx/Scaled/Modified pick alongside a score —
// omitted (undefined) means the member didn't say, which the leaderboard
// then simply doesn't show rather than guessing.
export type ChallengeScoreLevel = 'Rx' | 'Scaled' | 'Modified';

// Round 62, migration_034: an OPTIONAL Dawn vs Yawn Christmas Classic team
// pick alongside a score — same shape as ChallengeScoreLevel above, omitted
// (undefined) means the member didn't say (every online member, every
// non-competitor, and any entry from before this round or outside the
// Classic's own window). Plumbing only — no team-scoring math lives here;
// see lib/challengeSchedule.ts's CHRISTMAS_CLASSIC_START/END.
//
// Small round, migration_049: added 'ONLINE' as a third, label-only option
// — it stores and displays exactly as 'ONLINE' (no separate display label
// the way DAWN/YAWN each get one, see DocsCowsScreen.tsx's own
// TEAM_DISPLAY_LABELS), and it never counts toward any Dawn vs Yawn team
// scoring or totals. Confirmed directly, not assumed: a full sweep of this
// app found no team-scoring/team-totals computation anywhere in the
// client at all — that math has always lived entirely outside the app
// (see migration_034's own comment above), so there was nothing here to
// exclude ONLINE from in code; this type widening is the whole change.
export type ChallengeTeam = 'DAWN' | 'YAWN' | 'ONLINE';

export type LeaderboardEntry = {
  rank: number;
  name: string;
  // EDIT EVERYTHING ROUND, item 2 -- the real challenge_entries row id, so
  // a member's own row (or, for admin, any row) can be edited/deleted
  // directly from the leaderboard without a separate lookup.
  id: string;
  // The real auth user id this entry belongs to — not shown anywhere, used
  // only so DocsCowsScreen can highlight the signed-in member's own row.
  userId: string;
  kettlebell: string;
  rounds: string;
  // Only meaningful for scoringType 'rounds_reps' — the partial round's
  // rep count on top of `rounds`. Omitted otherwise.
  reps?: string;
  time: string;
  tag: ChallengeTag;
  level?: ChallengeScoreLevel;
  team?: ChallengeTeam;
  // EDIT EVERYTHING ROUND, item 2 -- true once this score has ever been
  // edited after its own first post (never reset back to false). Shown as
  // a small "Edited" label on the leaderboard row, the same convention
  // every other editable content type in this round gets.
  edited?: boolean;
};

// What the Weekly Challenge tab (and the sidebar's preview module) actually
// render — whichever Content Library Challenge entry is currently
// PUBLISHED and already past its release date (a scheduled-but-future
// entry never jumps the gun), or `sourceId: null` if Doc hasn't published
// one for the current cycle yet. There is no invented placeholder
// challenge here — a null sourceId means the screen shows a plain
// "Coming this week" line, never made-up content.
export type CurrentChallenge = {
  title: string;
  format: string;
  formatDescription: string;
  movements: string[];
  videoUrl: string;
  // Every real Challenge has exactly one of the two real scoring types —
  // see ContentCowScoringType. Only null for a legacy/unset Content
  // Library entry saved before scoring type was required.
  scoringType: ContentCowScoringType | null;
  // Round 39: THE COW's own structured body, carried straight through from
  // the live Content Library entry — see ContentWorkout's own fields for
  // what each means. All optional; a Challenge with none of these set
  // falls back to the plain format/movements display.
  kettlebellsDudes?: KettlebellLevels;
  kettlebellsFemales?: KettlebellLevels;
  theWork?: string;
  catchIntro?: string;
  catchPenalties?: string[];
  catchFollowUp?: string;
  finishNote?: string;
  // Round 46: set only when `live` comes from the new scheduled system
  // (migration_030.sql's scheduled_cows), which stores a flatter shape —
  // one free-text kettlebells field, one free-text catch field, rather
  // than the local system's dudes/females and intro/penalties/follow-up
  // splits above. Never both kettlebellsDudes and kettlebells set at once.
  kettlebells?: string;
  catchText?: string;
  // null when no real challenge is live for the current cycle.
  sourceId: string | null;
  // Saturday 12:00pm ET this cycle's scores lock, and the Sunday 6:00pm ET
  // after that when the next challenge can go live — see
  // lib/challengeSchedule.ts. Always present, even with no real challenge,
  // so the tab can always show correct timing copy.
  closeAt: number;
  nextRevealAt: number;
  isClosed: boolean;
};

const EMPTY_CHALLENGE: Omit<CurrentChallenge, 'closeAt' | 'nextRevealAt' | 'isClosed'> = {
  title: '',
  format: '',
  formatDescription: '',
  movements: [],
  videoUrl: '',
  scoringType: null,
  sourceId: null,
};

export type ChallengeEntry = {
  id: string;
  // The real auth user id that posted this entry -- not exposed in the UI
  // anywhere (the leaderboard shows `author`, a display name), kept purely
  // so Round 34's "already entered this cycle" check (see DocsCowsScreen's
  // own wasComplete) can identify MY entries reliably, unlike matching on
  // `author`, which two members could share.
  userId: string;
  author: string;
  challengeTitle: string;
  kettlebell: string;
  rounds: string;
  reps?: string;
  time: string;
  tag: ChallengeTag;
  level?: ChallengeScoreLevel;
  team?: ChallengeTeam;
  createdAt: number;
  // Round 44 — computed and persisted at post time (every other entry this
  // same account has ever posted for this exact challengeTitle, "same
  // workout, any path: ... COW by challenge" per the brief). Never
  // recomputed on read -- EXCEPT by an explicit updateEntry below, which
  // recomputes it fresh against this account's own OTHER entries for the
  // same challenge, excluding the row being edited itself.
  isPb: boolean;
  // EDIT EVERYTHING ROUND, item 2 -- see LeaderboardEntry's own comment.
  editedAt: string | null;
};

// EDIT EVERYTHING ROUND, item 2 -- the editable fields of a member's own
// score: every field EntryForm itself offers at submission time (time,
// rounds, reps, kettlebell, level, team), scoped by the Challenge's own
// scoringType the same way the form already is. The brief's own listed
// field set ("rounds, reps, kettlebell size, level, team") omits `time` --
// read generously here as shorthand for "every scoreable field," since a
// time-scored Challenge would otherwise have no editable primary field at
// all, which can't have been the intent.
export type EditableChallengeFields = {
  kettlebell: string;
  rounds: string;
  reps?: string;
  time: string;
  level?: ChallengeScoreLevel;
  team?: ChallengeTeam;
};

type ChallengeContextValue = {
  loading: boolean;
  error: string | null;
  entries: ChallengeEntry[];
  // SABOTEUR ROUND: returns a real Promise, not fire-and-forget void, so
  // EntryForm can block a genuine fast double-tap on POST SCORE for
  // exactly as long as this one real insert is in flight -- confirmed
  // directly that without this, two near-simultaneous taps insert two
  // identical rows for the same account, both landing on the leaderboard
  // as two duplicate entries. Awaiting it is optional everywhere else;
  // nothing about the existing fire-and-forget callers had to change.
  addEntry: (entry: Omit<ChallengeEntry, 'id' | 'userId' | 'createdAt' | 'author' | 'tag' | 'isPb' | 'editedAt'>) => Promise<void>;
  // Server-side enforcement lives in challenge_entries' own RLS (the
  // UPDATE/DELETE policies gate on is_admin(auth.uid()) or (user_id =
  // auth.uid() and cow_entry_is_still_open(created_at)), migration_050.sql)
  // -- this is a convenience wrapper, never the real gate. A failed write
  // (e.g. the lock has already closed since the button rendered) surfaces
  // nothing new here; the row simply stays as it was, same fire-and-forget
  // convention every other write in this context already uses.
  updateEntry: (id: string, fields: EditableChallengeFields) => void;
  // Immediate, local-only removal + the shared undo bar -- the real DELETE
  // only runs if the bar's own window expires with no undo (see
  // undoToast.ts). Never a confirm-before-delete popup.
  deleteEntry: (id: string) => void;
};

const ChallengeContext = createContext<ChallengeContextValue | undefined>(undefined);

type ProfileRef = { display_name: string; how_train: string | null } | { display_name: string; how_train: string | null }[] | null;

function profileOf(ref: ProfileRef) {
  return Array.isArray(ref) ? ref[0] : ref;
}

// TRAIN AT THE BOATHOUSE -> "Boathouse Crew", TRAIN ONLINE -> "Online" — an
// account that hasn't answered yet (e.g. it came in through a door that
// skips the question) defaults to Online, the more common case.
function tagFromHowTrain(howTrain: string | null | undefined): ChallengeTag {
  return howTrain === 'boathouse' ? 'Boathouse Crew' : 'Online';
}

type ChallengeEntryRow = {
  id: string;
  user_id: string;
  challenge_title: string;
  // Free text (migration_021) — "2x24", "16/20", "24kg", or pounds, stored
  // and displayed exactly as typed. Never parsed as a number.
  kettlebell_kg: string;
  rounds: string;
  reps: string | null;
  time_taken: string;
  // Round 39, migration_027 — optional, free pick at score-entry time.
  level: string | null;
  // Round 44, migration_028.
  is_pb: boolean;
  // Round 62, migration_034 — optional Dawn vs Yawn Christmas Classic team.
  team: string | null;
  created_at: string;
  // EDIT EVERYTHING ROUND, migration_050 — null until the first edit, then
  // set and never cleared again.
  edited_at: string | null;
  profiles: ProfileRef;
};

function rowToEntry(row: ChallengeEntryRow): ChallengeEntry {
  const profile = profileOf(row.profiles);
  return {
    id: row.id,
    userId: row.user_id,
    author: profile?.display_name?.trim() || 'Member',
    challengeTitle: row.challenge_title,
    kettlebell: row.kettlebell_kg,
    rounds: row.rounds,
    reps: row.reps ?? undefined,
    time: row.time_taken,
    tag: tagFromHowTrain(profile?.how_train),
    level: (row.level as ChallengeScoreLevel | null) ?? undefined,
    team: (row.team as ChallengeTeam | null) ?? undefined,
    createdAt: new Date(row.created_at).getTime(),
    isPb: row.is_pb,
    editedAt: row.edited_at,
  };
}

const ENTRY_SELECT =
  'id, user_id, challenge_title, kettlebell_kg, rounds, reps, time_taken, level, team, is_pb, created_at, edited_at, profiles(display_name, how_train)';

// Weekly Challenge (COWs) submissions — every member's entries, read from
// the shared `challenge_entries` table, so the leaderboard is the same for
// everyone (not just whatever this device happened to post).
export function ChallengeProvider({ children }: { children: React.ReactNode }) {
  const { user, authReady } = useAuth();
  const [entries, setEntries] = useState<ChallengeEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!authReady || !user) return;
    let cancelled = false;
    setLoading(true);
    supabase
      .from('challenge_entries')
      .select(ENTRY_SELECT)
      .order('created_at', { ascending: true })
      .then(({ data, error: fetchError }) => {
        if (cancelled) return;
        if (fetchError) {
          setError(isBackendUnavailableError(fetchError) ? "Can't load the leaderboard right now." : fetchError.message);
          setLoading(false);
          return;
        }
        setEntries(((data as unknown as ChallengeEntryRow[]) ?? []).map(rowToEntry));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  const value = useMemo<ChallengeContextValue>(
    () => ({
      loading,
      error,
      entries,
      addEntry: (entry) => {
        if (!user) return Promise.resolve();
        // Round 44 — "same workout, any path: ... COW by challenge": every
        // other entry THIS account has ever posted for this exact
        // challengeTitle, computed from what's already loaded (no extra
        // fetch), so this can never block or slow the post itself. Round
        // 44.5 (owner decision, final): weight no longer plays any part in
        // this comparison.
        const history = entries
          .filter((e) => e.userId === user.id && e.challengeTitle === entry.challengeTitle)
          .map((e) => ({ time: e.time, rounds: e.rounds, reps: e.reps }));
        const { isPb } = checkPersonalBest(
          { time: entry.time, rounds: entry.rounds, reps: entry.reps },
          history
        );
        return Promise.resolve(
          supabase
            .from('challenge_entries')
            .insert({
              user_id: user.id,
              challenge_title: entry.challengeTitle,
              kettlebell_kg: entry.kettlebell,
              rounds: entry.rounds,
              reps: entry.reps ?? null,
              time_taken: entry.time,
              level: entry.level ?? null,
              team: entry.team ?? null,
              is_pb: isPb,
            })
            .select(ENTRY_SELECT)
            .single()
        ).then(({ data }) => {
          if (data) setEntries((prev) => [...prev, rowToEntry(data as unknown as ChallengeEntryRow)]);
        });
      },
      // EDIT EVERYTHING ROUND, item 2 -- a member edits their own score
      // (rounds/reps/kettlebell/level/time/team) until scores close; Doc
      // can always edit any score. The UI only ever offers this button
      // under those same conditions (see DocsCowsScreen's own
      // canEditEntry), but the real gate is server-side -- see
      // challenge_entries' own widened UPDATE policy, migration_050.sql.
      updateEntry: (id, fields) => {
        if (!user) return;
        const existing = entries.find((e) => e.id === id);
        if (!existing) return;
        // Recomputed fresh against this account's own OTHER entries for
        // the same challenge -- excluding the row being edited itself, so
        // an edit is never compared against its own prior values.
        const history = entries
          .filter((e) => e.userId === existing.userId && e.challengeTitle === existing.challengeTitle && e.id !== id)
          .map((e) => ({ time: e.time, rounds: e.rounds, reps: e.reps }));
        const { isPb } = checkPersonalBest(
          { time: fields.time, rounds: fields.rounds, reps: fields.reps },
          history
        );
        const editedAt = new Date().toISOString();
        const patch = {
          kettlebell_kg: fields.kettlebell,
          rounds: fields.rounds,
          reps: fields.reps ?? null,
          time_taken: fields.time,
          level: fields.level ?? null,
          team: fields.team ?? null,
          is_pb: isPb,
          edited_at: editedAt,
        };
        setEntries((prev) =>
          prev.map((e) =>
            e.id === id
              ? { ...e, kettlebell: fields.kettlebell, rounds: fields.rounds, reps: fields.reps, time: fields.time, level: fields.level, team: fields.team, isPb, editedAt }
              : e
          )
        );
        supabase.from('challenge_entries').update(patch).eq('id', id).then(({ error: updateError }) => {
          if (updateError) {
            // The write didn't actually land (most likely: scores closed
            // between the button rendering and this call, or this account
            // doesn't own the row) -- roll the local state back to exactly
            // what it was rather than leave an edit on screen that was
            // never really saved.
            setEntries((prev) => prev.map((e) => (e.id === id ? existing : e)));
          }
        });
      },
      deleteEntry: (id) => {
        const removed = entries.find((e) => e.id === id);
        if (!removed) return;
        setEntries((prev) => prev.filter((e) => e.id !== id));
        showUndoToast(
          'Score deleted.',
          () => setEntries((prev) => (prev.some((e) => e.id === id) ? prev : [...prev, removed])),
          async () => {
            await supabase.from('challenge_entries').delete().eq('id', id);
          }
        );
      },
    }),
    [entries, loading, error, user]
  );

  return <ChallengeContext.Provider value={value}>{children}</ChallengeContext.Provider>;
}

export function useChallenge() {
  const ctx = useContext(ChallengeContext);
  if (!ctx) {
    throw new Error('useChallenge must be used within a ChallengeProvider');
  }
  return ctx;
}

// The Content Library entry actually driving the Weekly Challenge tab right
// now. The challenge closes to new scores Saturday 12:00pm ET and the next
// one can only go live Sunday 6:00pm ET (see lib/challengeSchedule.ts) —
// while the current cycle is CLOSED (that Saturday-to-Sunday window), this
// stays pinned to whatever was published as of the close instant, so
// nothing Doc publishes mid-freeze for the *next* cycle can jump the gun
// early. Once a new cycle opens, it's simply the most recently published
// COW whose release date has already passed, same as before. Calls
// useContentLibrary() directly rather than living inside
// ContentLibraryProvider, since that provider sits *below* ChallengeProvider
// in App.tsx's tree — this only works called from a component under both,
// which every real caller (DocsCowsScreen, IdentitySidebar) already is.
export function scheduledCowBody(cow: ScheduledCow) {
  return {
    title: cow.name,
    format: '',
    formatDescription: '',
    movements: [] as string[],
    videoUrl: cow.videoUrl,
    scoringType: cow.scoringType,
    theWork: cow.theWork,
    finishNote: cow.finishNote,
    kettlebells: cow.kettlebells,
    catchText: cow.theCatch,
  };
}

export function useCurrentChallenge(): CurrentChallenge {
  const { workouts } = useContentLibrary();
  // Round 46: the new server-side scheduled system (migration_030.sql) is a
  // second, independent source of a COW — RLS already means `weeks` here
  // only ever contains a released week (or, for admin, every week), so
  // there's no separate "is this actually live yet" check needed beyond
  // the same releaseAt <= asOf comparison the local path already uses.
  // Merged by actual recency rather than one source always winning, so a
  // real local-library COW is never hidden just because the latest
  // scheduled week happened not to define one.
  const { weeks: scheduledWeeks } = useScheduledContent();
  const now = new Date();
  const cycle = getChallengeCycle(now);
  const asOf = cycle.isClosed ? cycle.closeAt.getTime() : now.getTime();

  type Candidate = { releaseAt: number; id: string } & Omit<
    CurrentChallenge,
    'sourceId' | 'closeAt' | 'nextRevealAt' | 'isClosed' | 'releaseAt'
  >;

  const localCandidates: Candidate[] = workouts
    .filter((w) => w.type === 'cow' && w.status === 'published' && w.releaseAt <= asOf)
    .map((w) => ({
      releaseAt: w.releaseAt,
      id: w.id,
      title: w.name,
      format: w.format,
      formatDescription: w.formatDescription,
      movements: w.movements,
      videoUrl: w.videoUrl,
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
    .filter((w) => !!w.cow && w.releaseAt <= asOf)
    .map((w) => ({ releaseAt: w.releaseAt, id: w.cow!.id, ...scheduledCowBody(w.cow!) }));

  const live = [...localCandidates, ...scheduledCandidates].sort((a, b) => b.releaseAt - a.releaseAt)[0];

  const cycleFields = {
    closeAt: cycle.closeAt.getTime(),
    nextRevealAt: cycle.nextCycleStart.getTime(),
    isClosed: cycle.isClosed,
  };

  if (!live) return { ...EMPTY_CHALLENGE, ...cycleFields };

  return {
    title: live.title,
    format: live.format,
    formatDescription: live.formatDescription,
    movements: live.movements,
    videoUrl: live.videoUrl,
    scoringType: live.scoringType,
    kettlebellsDudes: live.kettlebellsDudes,
    kettlebellsFemales: live.kettlebellsFemales,
    theWork: live.theWork,
    catchIntro: live.catchIntro,
    catchPenalties: live.catchPenalties,
    catchFollowUp: live.catchFollowUp,
    finishNote: live.finishNote,
    kettlebells: live.kettlebells,
    catchText: live.catchText,
    sourceId: live.id,
    ...cycleFields,
  };
}

// "9:42" -> 582. Anything unparseable (including the '—' placeholder) sorts
// to the very end regardless of ascending/descending, since it's not a real
// score.
function parseTimeToSeconds(time: string): number {
  const trimmed = time.trim();
  const colonMatch = trimmed.match(/^(\d+):(\d{1,2})$/);
  if (colonMatch) return Number(colonMatch[1]) * 60 + Number(colonMatch[2]);
  const asNumber = Number(trimmed);
  return trimmed !== '' && !Number.isNaN(asNumber) ? asNumber : Number.POSITIVE_INFINITY;
}

// Rounds and reps combined into one sortable number — 12 rounds + 8 reps
// beats 12 rounds + 3 reps beats 11 rounds + anything. Unparseable rounds
// (including the '—' placeholder) sort to the very end.
function parseRoundsReps(rounds: string, reps: string | undefined): number {
  const r = Number(rounds.trim());
  if (Number.isNaN(r)) return Number.NEGATIVE_INFINITY;
  const p = Number((reps ?? '0').trim());
  return r * 1000 + (Number.isNaN(p) ? 0 : p);
}

// This week's real submissions for the current Challenge, sorted the one
// correct way for its scoring type — fastest time first, or most
// rounds+reps first — and ranked accordingly. A Challenge only ever shows
// one of the two displays, never both.
export function useChallengeLeaderboard(): LeaderboardEntry[] {
  const { entries } = useChallenge();
  const current = useCurrentChallenge();
  // 'rounds' is a legacy scoring type from before Challenges were narrowed
  // to exactly two choices (see ContentWorkoutForm) — still handled here as
  // "more work wins," same as 'rounds_reps', so an already-saved Content
  // Library entry with the old value keeps sorting correctly.
  return rankEntries(entries.filter((e) => e.challengeTitle === current.title), current.scoringType);
}

// A finished week's COW and its final leaderboard. The same name can come
// back in a later week, so only scores posted in that COW's own week count.
export function pastCowLeaderboard(entries: ChallengeEntry[], week: ScheduledWeek): LeaderboardEntry[] {
  // Tuesday, well inside the cycle that opened the Sunday before.
  const { cycleStart, nextCycleStart } = getChallengeCycle(new Date(week.weekStartDate + 36 * 60 * 60 * 1000));
  const posted = entries.filter(
    (e) => e.challengeTitle === week.cow?.name && e.createdAt >= cycleStart.getTime() && e.createdAt < nextCycleStart.getTime()
  );
  return rankEntries(posted, week.cow?.scoringType ?? null);
}

function rankEntries(posted: ChallengeEntry[], scoringType: ContentCowScoringType | null): LeaderboardEntry[] {
  const isTimeScoring = scoringType === 'time' || scoringType === null;
  const sorted = [...posted].sort((a, b) =>
    isTimeScoring ? parseTimeToSeconds(a.time) - parseTimeToSeconds(b.time) : parseRoundsReps(b.rounds, b.reps) - parseRoundsReps(a.rounds, a.reps)
  );

  return sorted.map((e, i) => ({
    rank: i + 1,
    name: e.author,
    id: e.id,
    userId: e.userId,
    kettlebell: e.kettlebell,
    rounds: e.rounds,
    reps: e.reps,
    time: e.time,
    tag: e.tag,
    level: e.level,
    team: e.team,
    edited: !!e.editedAt,
  }));
}

// Round 62: the member's own most recent entry (any challenge — the Classic
// spans three different COWs) that carries a team, so the entry form can
// prefill it without asking a third time. Matches on the real user id
// (never a display name, which two members could share), newest first.
export function useMostRecentTeamPick(): ChallengeTeam | undefined {
  const { entries } = useChallenge();
  const { user } = useAuth();
  if (!user) return undefined;
  const mine = entries
    .filter((e) => e.userId === user.id && e.team)
    .sort((a, b) => b.createdAt - a.createdAt);
  return mine[0]?.team;
}

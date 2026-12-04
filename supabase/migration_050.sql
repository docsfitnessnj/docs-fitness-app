-- Doc's Fitness — migration 050
-- ============================================================================
-- EDIT EVERYTHING ROUND
--
-- Item 2 — a member can edit or delete their own COW score (rounds, reps,
-- kettlebell, level, team, time) until scores close (Saturday 12:00pm ET,
-- the same lock challengeSchedule.ts's own getChallengeCycle() already
-- uses client-side for the "is this cycle closed" banner) — after that it's
-- locked for members. Doc (admin) can always edit or delete any score,
-- regardless of timing. The app's own EntryForm/LeaderboardRow only ever
-- OFFER the edit/delete controls under those same conditions, but that's a
-- convenience, never the real gate — the real gate is here, in RLS, so a
-- direct write against the table enforces the identical rule no matter what
-- client code sends.
--
-- cow_entry_is_still_open(p_created_at) mirrors getChallengeCycle()'s own
-- Sunday-6pm/Saturday-noon ET cycle math, anchored on the SPECIFIC entry's
-- own created_at rather than "is right now globally closed" — this matters:
-- a member editing an entry from an ALREADY-CLOSED earlier week must stay
-- locked out even during a later week's own open cycle, which a single
-- global "is the current cycle open" check would get wrong (it would read
-- today's cycle, not the entry's own originating one). Implemented with the
-- same `at time zone 'America/New_York'` round trip every other Eastern-time
-- boundary in this schema already uses (see e.g. scheduled_weeks.release_at
-- above) — no new date mechanism, just the per-row version of the exact
-- Sunday-forward, Saturday-noon-close arithmetic getChallengeCycle() already
-- does in JS.
--
-- The DELETE policy gets the identical time lock (the brief's own item 2
-- language is written around "edit," but item 3 generalizes "the author can
-- edit and delete" for a score the same as a post/comment — locking delete
-- the same way edit is locked is the only reading that doesn't let a member
-- route around the edit lock by deleting and reposting instead). Unlike the
-- UPDATE policy, it deliberately does NOT add has_full_content_access() —
-- the ACCESS ROUND follow-up's own comment on this exact DELETE policy says
-- plainly that deleting one's own entry was left untouched by that lock, and
-- this migration preserves that choice rather than overriding it beyond
-- what this round actually needs.
--
-- Item 3/4 — edited_at timestamptz columns on every content table a member
-- can edit (challenge_entries, community_posts, community_comments,
-- wod_completions, deck_completions): null until the first edit, then set
-- and never cleared again by any real write path in this app — purely a
-- display convenience (the small "Edited" label), never an access-control
-- flag, so no guard trigger is needed the way has_used_trial's genuinely
-- security-relevant monotonic flag needed one.
--
-- Idempotent and safe to re-run: every `add column if not exists` is a
-- no-op on a second run, and the drop-then-create policies land on the
-- exact same final definition regardless of how many times this runs.
-- ============================================================================

create or replace function public.cow_entry_is_still_open(p_created_at timestamptz)
returns boolean
language plpgsql
stable
as $$
declare
  et_ts timestamp := p_created_at at time zone 'America/New_York';
  sunday_date date := (et_ts::date) - (extract(dow from et_ts)::int);
  cycle_start timestamp;
  close_at timestamptz;
begin
  cycle_start := sunday_date + time '18:00';
  if et_ts < cycle_start then
    -- Earlier than 6pm ET on that Sunday itself -- the entry actually
    -- belongs to the PRIOR week's cycle (mirrors getChallengeCycle()'s own
    -- identical "hasn't happened yet" branch).
    sunday_date := sunday_date - 7;
  end if;
  close_at := (sunday_date + 6 + time '12:00') at time zone 'America/New_York';
  return now() < close_at;
end;
$$;

drop policy if exists "members manage only their own challenge entries" on public.challenge_entries;
create policy "members manage only their own challenge entries"
  on public.challenge_entries for update
  to authenticated
  using (
    public.is_admin(auth.uid())
    or (
      user_id = auth.uid()
      and public.has_full_content_access(auth.uid())
      and public.cow_entry_is_still_open(created_at)
    )
  )
  with check (
    public.is_admin(auth.uid())
    or (
      user_id = auth.uid()
      and public.has_full_content_access(auth.uid())
      and public.cow_entry_is_still_open(created_at)
    )
  );

drop policy if exists "members can delete their own challenge entry" on public.challenge_entries;
create policy "members can delete their own challenge entry"
  on public.challenge_entries for delete
  to authenticated
  using (
    public.is_admin(auth.uid())
    or (user_id = auth.uid() and public.cow_entry_is_still_open(created_at))
  );

alter table public.challenge_entries add column if not exists edited_at timestamptz;
alter table public.community_posts add column if not exists edited_at timestamptz;
alter table public.community_comments add column if not exists edited_at timestamptz;
alter table public.wod_completions add column if not exists edited_at timestamptz;
alter table public.deck_completions add column if not exists edited_at timestamptz;

-- Doc's Fitness — migration 041
-- ============================================================================
-- ACCESS ROUND: OPTION C (DOCKSIDE GETS NO WORKOUTS), SERVER SIDE LOCK.
--
-- The owner's own final ruling: there are only two states now, THE CREW
-- (full access) and DOCKSIDE (zero workouts). Round 73 had already found
-- the real gap this migration closes: the database handed full workout
-- content (scheduled_wods/scheduled_cows bodies -- movements, bells, video
-- links, notes) to EVERY signed-in member regardless of tier, with the
-- lock enforced only on screen. A member who knew what to ask for could
-- already read the real content straight from the database, full access
-- or not. This migration makes the server itself the enforcement point.
--
-- Four pieces, all additive and safe to re-run:
--
-- 1. has_full_content_access(p_user_id uuid) -- the one function every
--    other piece here reads. Mirrors MembershipContext.tsx's own
--    `fullContentAccess` derivation exactly: a real admin, OR any
--    subscriptions row in status 'trialing'/'active' (which already
--    covers online monthly, online annual, Founding 50, AND Monthly
--    Unlimited -- all four are plain rows in the same `subscriptions`
--    table, told apart only by their own `plan` column, which this check
--    deliberately never needs to read; the client's own fallback branch
--    treats "any other active plan" the same way). Stacked plans count
--    for free, by construction -- a 10 Class Pack sitting on top of an
--    active online subscription never changes whether that EXISTS check
--    finds a row. security definer (same convention as is_admin/
--    next_scheduled_release_at already in this schema) so it works
--    regardless of whose row is being checked, not just the caller's own.
--
-- 2. scheduled_wods / scheduled_cows SELECT policies widen from "this
--    week is released" alone to "released AND has_full_content_access" --
--    the actual lock. A Dockside account's existing embedded query
--    (ScheduledContentContext.tsx's own `scheduled_weeks.select('...,
--    scheduled_wods(...), scheduled_cows(...)')`) now comes back with
--    EMPTY nested arrays for every week, released or not, full workout
--    content included.
--
-- 3. scheduled_wod_names() / scheduled_cow_names() -- the "safe view or
--    function" the brief calls for: two narrow, security definer
--    functions exposing ONLY day_of_week+name (wods) or name (cow) for a
--    released week, to ANY signed-in member, bypassing the stricter
--    policy above on purpose (same "narrow, member-safe peek" convention
--    as next_scheduled_release_at/founding_fifty_public_status). The
--    client overlays these onto the otherwise-empty embedded arrays
--    (ScheduledContentContext.tsx) so a Dockside account's own locked-day
--    card still shows the real workout NAME -- "day and name only" -- with
--    every other field (movements, video, notes) staying genuinely blank.
--    Unreleased weeks stay invisible here exactly as everywhere else --
--    scheduled_week_is_released() is the one gate, admin bypass included.
--
-- 4. stories_feed() -- the content audit's own one other real DB lock
--    (Doc's Stories media; Deck card content, the Content Library, and
--    Movement Vault's own data all ship inside the app bundle instead --
--    see this round's own AGENTS.md writeup for the full audit). Nulls
--    media_url for an account without full content access while leaving
--    the row (and therefore the story ring itself) visible to everyone --
--    MembershipContext.tsx's own documented design is that Dockside still
--    SEES the ring, just locked (StoryLockedModal, never the real
--    viewer) -- blocking the row outright would have silently removed
--    that tease instead of just locking its content, which is why this is
--    a function nulling one column, not a stricter row policy on
--    `stories` itself (left completely untouched).
--
-- 5. weekly_release_email_recipients() drops its own "booking-only tiers
--    are excluded" clause entirely -- the Sunday Drop now reaches every
--    opted-in member, Dockside included, exactly per this round's own
--    change 4. weekly_email_opt_in itself is untouched; opting out still
--    works exactly as before.
--
-- 6. challenge_entries' own INSERT/UPDATE policies (a real gap the UI-only
--    lock left open -- the POST YOUR SCORE button was hidden for Dockside,
--    but the database still accepted a direct insert/update from one, with
--    nothing server-side ever checking tier at all) now additionally
--    require has_full_content_access(auth.uid()), layered on top of the
--    existing "own row only" ownership check, never replacing it -- a real
--    admin keeps full access by construction (has_full_content_access's
--    own first OR arm). The SELECT policy ("challenge entries are readable
--    by any signed-in member") and the DELETE policy are both left exactly
--    as they were -- reading the leaderboard stays open to everyone, and
--    nothing here was asked to touch delete.
--
-- Does NOT touch book_class()/cancel_class_booking(), challenge_entries'
-- own SELECT/DELETE policies, release times, unlock flags, or any pg_cron
-- schedule.
--
-- Safe to run once, and safe to re-run.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. has_full_content_access()
-- ----------------------------------------------------------------------------
create or replace function public.has_full_content_access(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_admin(p_user_id)
    or exists (
      select 1 from public.subscriptions s
      where s.user_id = p_user_id and s.status in ('trialing', 'active')
    );
$$;

grant execute on function public.has_full_content_access(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 2. Lock the real content: scheduled_wods / scheduled_cows
-- ----------------------------------------------------------------------------
-- Drops BOTH the original (migration_030.sql) policy name and this
-- policy's own name, in that order -- a fresh database only ever has the
-- first; a database this migration already ran against only ever has the
-- second. Either way, re-running this file is a genuine no-op, not an
-- error (a bare `create policy` has no IF NOT EXISTS/OR REPLACE at all).
drop policy if exists "scheduled wods readable once their week is released" on public.scheduled_wods;
drop policy if exists "scheduled wods readable once released, full access only" on public.scheduled_wods;
create policy "scheduled wods readable once released, full access only"
  on public.scheduled_wods for select
  to authenticated
  using (public.scheduled_week_is_released(week_id) and public.has_full_content_access(auth.uid()));

drop policy if exists "scheduled cows readable once their week is released" on public.scheduled_cows;
drop policy if exists "scheduled cows readable once released, full access only" on public.scheduled_cows;
create policy "scheduled cows readable once released, full access only"
  on public.scheduled_cows for select
  to authenticated
  using (public.scheduled_week_is_released(week_id) and public.has_full_content_access(auth.uid()));

-- ----------------------------------------------------------------------------
-- 3. The safe channel: day + name only, for every signed-in member
-- ----------------------------------------------------------------------------
create or replace function public.scheduled_wod_names()
returns table(week_id uuid, day_of_week text, name text)
language sql
stable
security definer
set search_path = public
as $$
  select w.week_id, w.day_of_week, w.name
  from public.scheduled_wods w
  where public.scheduled_week_is_released(w.week_id);
$$;

grant execute on function public.scheduled_wod_names() to authenticated;

create or replace function public.scheduled_cow_names()
returns table(week_id uuid, name text)
language sql
stable
security definer
set search_path = public
as $$
  select c.week_id, c.name
  from public.scheduled_cows c
  where public.scheduled_week_is_released(c.week_id);
$$;

grant execute on function public.scheduled_cow_names() to authenticated;

-- ----------------------------------------------------------------------------
-- 4. Doc's Stories: lock the media, keep the ring's own existence signal
-- ----------------------------------------------------------------------------
create or replace function public.stories_feed()
returns table(id uuid, media_url text, media_type text, created_by uuid, created_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select
    s.id,
    case when public.has_full_content_access(auth.uid()) then s.media_url else null end as media_url,
    s.media_type,
    s.created_by,
    s.created_at
  from public.stories s
  where s.created_at > now() - interval '24 hours' or public.is_admin(auth.uid())
  order by s.created_at asc;
$$;

grant execute on function public.stories_feed() to authenticated;

-- ----------------------------------------------------------------------------
-- 5. The Sunday Drop reaches every opted-in member, Dockside included
-- ----------------------------------------------------------------------------
create or replace function public.weekly_release_email_recipients()
returns table(user_id uuid, email text, display_name text)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  select p.id, u.email, p.display_name
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.weekly_email_opt_in = true;
end;
$$;

grant execute on function public.weekly_release_email_recipients() to service_role;

-- ----------------------------------------------------------------------------
-- 6. Lock Dockside out of posting a COW score, server-side
-- ----------------------------------------------------------------------------
-- Same policy names as setup.sql/migration_021.sql -- the body changes, the
-- name doesn't, so a plain drop-then-create on the identical name is
-- already idempotent on repeat runs with no old-name/new-name handling
-- needed (unlike piece 2 above, where the policy's own NAME changed).
drop policy if exists "members can post their own challenge entry" on public.challenge_entries;
create policy "members can post their own challenge entry"
  on public.challenge_entries for insert
  to authenticated
  with check (user_id = auth.uid() and public.has_full_content_access(auth.uid()));

drop policy if exists "members manage only their own challenge entries" on public.challenge_entries;
create policy "members manage only their own challenge entries"
  on public.challenge_entries for update
  to authenticated
  using (user_id = auth.uid() and public.has_full_content_access(auth.uid()))
  with check (user_id = auth.uid() and public.has_full_content_access(auth.uid()));

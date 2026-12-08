-- Doc's Fitness — migration 053
-- ============================================================================
-- SOMBLE SWITCHOVER ROUND
--
-- Doc's 39 in-person Monthly Unlimited members and 21 class-pack holders
-- move from Somble to this app at launch -- no double charges, no lost
-- money. This migration is the whole server-side mechanism: the admin-only
-- list itself (switchover_list), and the functions that match a signed-in
-- member against it, grant a class pack's worth of credits once, and let
-- Doc manually link a row to a real account for anyone who signs up with a
-- different email than Somble has on file.
--
-- WHY A TABLE, NOT A ONE-OFF SCRIPT: Doc re-uploads this list as members
-- actually sign up and Somble's own records get corrected -- it has to be
-- a real, persistent, editable table, admin-only, same RLS pattern as
-- every other admin table in this app.
--
-- WHY EMAIL IS ALWAYS STORED LOWERCASED: every match in this file compares
-- a plain, un-wildcarded equality against this column -- storing it
-- pre-lowercased (at insert time, in admin_switchover_replace_pending
-- below) means every later comparison is a trivial `= lower(...)`, never a
-- `.ilike()`/`ILIKE` pattern match, which would treat a real underscore in
-- someone's email address as a LIKE wildcard and silently over-match.
--
-- MATCHING PRECEDENCE, used identically by every function below: a row
-- whose `linked_user_id` Doc has already set matches ONLY that exact
-- account, regardless of what its own `email` column says (an admin link
-- is deliberate and always wins); a row with no link yet matches by a
-- plain, case-insensitive email equality against the matching account's
-- real `auth.users.email`. Once Doc links a row to someone, no other
-- account can ever "steal" it by having the same stored email.
--
-- "SIGNED UP" / "NOT SIGNED UP" / "DONE" (the admin screen's own three-way
-- status) is never a stored column -- it's computed live, every time,
-- in admin_switchover_status() below, by checking whether a real matching
-- account exists right now. A stored status could go stale the moment
-- someone signs up; a live check never can.
--
-- Database testing (the house's own standing requirement for any schema
-- change) ran this migration against a real local Postgres 16 instance --
-- see this round's own PR description for the full proof: a true fresh
-- install, the same migration re-applied a second time against an
-- already-migrated database (a genuine no-op), and a direct functional
-- RLS/matching test covering every real scenario this file enables.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. switchover_list — the admin-maintained roster itself.
-- ----------------------------------------------------------------------------
create table if not exists public.switchover_list (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  name text not null,
  type text not null check (type in ('monthly', 'class_pack')),
  -- Monthly only -- the real date Somble's own billing cycle paid through,
  -- used to delay this app's first Stripe charge to that same date (see
  -- create-checkout's own switchover branch) so nobody pays twice for the
  -- same period.
  paid_through date,
  -- Monthly only. 'none' is the real default for a class_pack row too,
  -- simply unused there.
  discount text not null default 'none' check (discount in ('none', 'family', 'hybrid')),
  -- class_pack only -- how many credits this row grants, exactly once.
  credits integer,
  -- Set either by a real signup matching this row's own email, or by Doc
  -- manually linking it (admin_switchover_link below) -- see this file's
  -- own top comment for the matching precedence this column establishes.
  linked_user_id uuid references public.profiles (id) on delete set null,
  -- true once the real work this row exists for has actually happened:
  -- for 'monthly', once the webhook confirms the real Stripe subscription;
  -- for 'class_pack', once the credits have actually been granted. Never
  -- flipped back to false by anything in this file.
  done boolean not null default false,
  done_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- A given email can have at most one 'monthly' row and one 'class_pack'
-- row -- the real identity a re-upload matches against (see
-- admin_switchover_replace_pending's own ON CONFLICT clause below).
create unique index if not exists switchover_list_email_type_idx
  on public.switchover_list (email, type);

alter table public.switchover_list enable row level security;

-- Admin only, direct read/write, the exact same shape every other
-- admin-only table in this app already uses (e.g. founding_fifty_settings)
-- -- the heavier operations below (bulk replace, link+claim) additionally
-- go through their own SECURITY DEFINER functions for real transactional
-- atomicity, but this policy is still the real, independent backstop.
drop policy if exists "admin manages switchover list" on public.switchover_list;
create policy "admin manages switchover list"
  on public.switchover_list for all
  to authenticated
  using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

-- ----------------------------------------------------------------------------
-- 2. admin_switchover_status() — the admin screen's own one read: every
-- row, plus a LIVE-computed three-way signup_status (never a stored
-- column -- see this file's own top comment for why) and the linked
-- member's own real display name, if any. Zero rows back for a non-admin
-- caller, same as every other admin-gated listing function in this app.
-- ----------------------------------------------------------------------------
create or replace function public.admin_switchover_status()
returns table (
  id uuid,
  email text,
  name text,
  type text,
  paid_through date,
  discount text,
  credits integer,
  linked_user_id uuid,
  linked_display_name text,
  done boolean,
  done_at timestamptz,
  created_at timestamptz,
  signup_status text
)
language sql
security definer
set search_path = public
stable
as $$
  select
    sl.id,
    sl.email,
    sl.name,
    sl.type,
    sl.paid_through,
    sl.discount,
    sl.credits,
    sl.linked_user_id,
    lp.display_name as linked_display_name,
    sl.done,
    sl.done_at,
    sl.created_at,
    case
      when sl.done then 'done'
      when sl.linked_user_id is not null then 'signed_up'
      when exists (select 1 from auth.users u where lower(u.email) = sl.email) then 'signed_up'
      else 'not_signed_up'
    end as signup_status
  from public.switchover_list sl
  left join public.profiles lp on lp.id = sl.linked_user_id
  where public.is_admin(auth.uid())
  order by sl.created_at asc;
$$;

grant execute on function public.admin_switchover_status() to authenticated;

-- ----------------------------------------------------------------------------
-- 3. admin_switchover_replace_pending(p_rows jsonb) — the CSV upload/paste
-- handler. "Re-uploading replaces any row that isn't DONE yet": every
-- not-yet-done row is deleted, then the new CSV's own rows are inserted
-- fresh -- a DONE row (already a real subscription or an already-granted
-- pack) is never touched by either step, even if a later CSV re-includes
-- or omits it. The caller (the admin screen) is responsible for deduping
-- the parsed rows by (email, type) before calling this -- a single
-- INSERT...SELECT can't ON CONFLICT against two rows of its OWN batch that
-- collide with each other, only against rows already in the table.
-- Returns the real, final count of pending (not-done) rows, so the screen
-- can show a true "X pending" without a second round trip.
-- ----------------------------------------------------------------------------
create or replace function public.admin_switchover_replace_pending(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'FORBIDDEN';
  end if;

  delete from public.switchover_list where done = false;

  insert into public.switchover_list (email, name, type, paid_through, discount, credits)
  select
    lower(trim(r ->> 'email')),
    trim(r ->> 'name'),
    r ->> 'type',
    case when coalesce(r ->> 'paid_through', '') <> '' then (r ->> 'paid_through')::date else null end,
    coalesce(r ->> 'discount', 'none'),
    case when coalesce(r ->> 'credits', '') <> '' then (r ->> 'credits')::integer else null end
  from jsonb_array_elements(p_rows) as r
  on conflict (email, type) do update set
    name = excluded.name,
    paid_through = excluded.paid_through,
    discount = excluded.discount,
    credits = excluded.credits,
    updated_at = now()
  where switchover_list.done = false;

  select count(*) into v_count from public.switchover_list where done = false;
  return v_count;
end;
$$;

grant execute on function public.admin_switchover_replace_pending(jsonb) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. _switchover_grant_class_pack(p_row_id, p_target_user_id) — the real
-- grant, shared by the two public wrappers below (a member claiming their
-- own row, and Doc manually linking one). Deliberately not granted to
-- authenticated/anon at all -- reachable only via a function-to-function
-- call from inside another SECURITY DEFINER function (the exact
-- not-exposed-at-all-over-PostgREST shape cancel_class_booking's own
-- internal _promote_waitlist_spend_pack_credit helper already established,
-- migration_023).
--
-- "If they already have an active pack, add to it": the soonest-expiring
-- pack that still has credit AND time left -- the identical selection
-- use_class_pack_credit() itself already uses (migration_019), so a
-- switchover grant lands on the exact pack a real booking would spend
-- from. No active pack at all -- the common case, since these members are
-- new to this app -- creates one fresh, the same no-Stripe-session
-- convention admin_grant_class_pack_credits() already established
-- (migration_035), just additive instead of an overwrite: this function's
-- whole point is "add to it," never "replace it."
-- ----------------------------------------------------------------------------
create or replace function public._switchover_grant_class_pack(p_row_id uuid, p_target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_credits integer;
  v_active_pack_id uuid;
  v_new_expires_at timestamptz := now() + interval '1 year';
begin
  select credits into v_credits
  from public.switchover_list
  where id = p_row_id and type = 'class_pack' and done = false;

  if v_credits is null then
    -- Already done, not a class_pack row, or genuinely missing -- a
    -- harmless no-op either way, never an error (both callers below treat
    -- "nothing to claim" as a normal outcome, not a failure).
    return;
  end if;

  select cp.id into v_active_pack_id
  from public.class_packs cp
  where cp.user_id = p_target_user_id
    and cp.credits_remaining > 0
    and cp.expires_at > now()
  order by cp.expires_at asc
  limit 1;

  if v_active_pack_id is not null then
    update public.class_packs
    set credits_remaining = credits_remaining + v_credits,
        total_credits = total_credits + v_credits
    where id = v_active_pack_id;
  else
    insert into public.class_packs (user_id, total_credits, credits_remaining, purchased_at, expires_at, stripe_checkout_session_id)
    values (p_target_user_id, v_credits, v_credits, now(), v_new_expires_at, null);
  end if;

  update public.switchover_list
  set done = true, done_at = now(), linked_user_id = p_target_user_id, updated_at = now()
  where id = p_row_id and done = false;
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. switchover_claim_class_pack_for_me() — "server side, not requiring
-- Doc to be signed in": any signed-in member can call this on their OWN
-- behalf (auth.uid() only, never a passed-in target) -- wired to fire on
-- every real sign-in/app-load (see App.tsx), idempotent by construction
-- (a done row is simply never found again), so "signs in for the first
-- time" needs no special detection at all -- the guard on `done = false`
-- IS the "exactly once, ever" guarantee.
-- ----------------------------------------------------------------------------
create or replace function public.switchover_claim_class_pack_for_me()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_row_id uuid;
begin
  if auth.uid() is null then
    return;
  end if;

  select lower(email) into v_email from auth.users where id = auth.uid();
  if v_email is null then
    return;
  end if;

  select id into v_row_id
  from public.switchover_list
  where type = 'class_pack'
    and done = false
    and (linked_user_id = auth.uid() or (linked_user_id is null and email = v_email))
  limit 1;

  if v_row_id is not null then
    perform public._switchover_grant_class_pack(v_row_id, auth.uid());
  end if;
end;
$$;

grant execute on function public.switchover_claim_class_pack_for_me() to authenticated;

-- ----------------------------------------------------------------------------
-- 6. admin_switchover_link(p_row_id, p_user_id) — "let Doc manually link a
-- row to an existing app account." Admin-gated. Sets the real link either
-- way; for a class_pack row, also runs the real grant immediately (the
-- member's own next sign-in would otherwise be the only other trigger,
-- and Doc linking it is itself the moment this should happen). A monthly
-- row just gets linked -- there's nothing to retroactively start; the
-- member still has to actually choose In Person Group Training themselves,
-- at which point create-checkout's own switchover_find_match_for_me() call
-- now finds this exact row by linked_user_id, same as it would have found
-- it by email alone.
-- ----------------------------------------------------------------------------
create or replace function public.admin_switchover_link(p_row_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type text;
  v_done boolean;
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'FORBIDDEN';
  end if;

  select type, done into v_type, v_done from public.switchover_list where id = p_row_id;
  if v_type is null then
    raise exception 'NOT_FOUND';
  end if;
  if v_done then
    raise exception 'ALREADY_DONE';
  end if;

  update public.switchover_list set linked_user_id = p_user_id, updated_at = now() where id = p_row_id;

  if v_type = 'class_pack' then
    perform public._switchover_grant_class_pack(p_row_id, p_user_id);
  end if;
end;
$$;

grant execute on function public.admin_switchover_link(uuid, uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 7. switchover_find_match_for_me(p_type) — the one function BOTH
-- create-checkout (via the signed-in user's own supabaseForUser client, so
-- auth.uid() resolves -- the service-role admin client has no JWT context
-- for this) and the client's own pre-checkout/success-screen copy decision
-- call, so there is exactly one source of truth for "does a match exist,"
-- never two independently-maintained matching queries that could drift.
--
-- paid_through_noon_et is pre-computed HERE, in Postgres, rather than in
-- the Edge Function's own JS -- the same house convention every other
-- Eastern-time wall-clock conversion in this schema already uses (DST is
-- a real, year-round concern `AT TIME ZONE` already handles correctly;
-- reimplementing it in Deno would not).
-- ----------------------------------------------------------------------------
create or replace function public.switchover_find_match_for_me(p_type text)
returns table (id uuid, paid_through_noon_et timestamptz, discount text, credits integer)
language sql
security definer
set search_path = public
stable
as $$
  select
    sl.id,
    case when sl.paid_through is not null
      then (sl.paid_through + time '12:00') at time zone 'America/New_York'
      else null
    end as paid_through_noon_et,
    sl.discount,
    sl.credits
  from public.switchover_list sl
  join auth.users u on u.id = auth.uid()
  where sl.type = p_type
    and sl.done = false
    and (sl.linked_user_id = auth.uid() or (sl.linked_user_id is null and sl.email = lower(u.email)))
  limit 1;
$$;

grant execute on function public.switchover_find_match_for_me(text) to authenticated;

-- ----------------------------------------------------------------------------
-- 8. subscriptions.is_switchover -- the one flag every trial code path
-- checks before treating a subscription as a real trial. A switchover
-- member's first checkout genuinely sets Stripe's own `trial_end` (that's
-- the whole mechanism this round uses to collect the card now and defer
-- the first real charge to their Somble paid-through date) -- but this is
-- never, in this app's own sense, a free trial: they must never see a
-- trial banner or countdown, never get a trial-ending-reminder email (the
-- real-time webhook or the daily cron backstop), and never get
-- profiles.has_used_trial set because of it. Set once, by
-- upsertSubscription() in stripe-webhook, the moment a real Stripe
-- subscription object's own metadata confirms `switchover: 'true'` --
-- read-only to any client, same as every other column on this table (no
-- insert/update policy for `authenticated` at all).
-- ----------------------------------------------------------------------------
alter table public.subscriptions add column if not exists is_switchover boolean not null default false;

-- Doc's Fitness -- migration 054
-- ============================================================================
-- CHECKPOINT 3: REAL PUSH NOTIFICATIONS -- standard Web Push, VAPID keys,
-- a database-backed outbox, quiet hours, class reminders, replies and
-- mentions, Doc's own ANNOUNCEMENTS tool, and a Community banner so a
-- member with notifications off still sees what matters.
--
-- WHY A SINGLE push_prefs JSONB COLUMN ON profiles, NOT EIGHT NEW COLUMNS:
-- every existing per-member on/off switch in this schema (newsletter_opt_in,
-- weekly_email_opt_in, show_tomorrows_workout) is its own plain boolean
-- column -- the established house convention. Eight more of those would
-- work exactly the same way, just noisier (eight new columns, eight new
-- client setters). This round's own eight switches are read and written
-- together, as one settings panel, nowhere else -- so one jsonb column,
-- one setter, is a real simplification, not a shortcut. Reported here as
-- the one deliberate departure from the established per-boolean-column
-- pattern, with the reasoning spelled out rather than silently decided.
--
-- WHY push_outbox INSTEAD OF SENDING DIRECTLY FROM EVERY TRIGGER: a class
-- reminder has to fire hours (sometimes a full day) AFTER the booking that
-- creates it; quiet hours can defer ANY notification to 6 AM the next
-- real morning; and several waiting replies for the same member have to
-- bundle into one push instead of several. None of that is possible from
-- a trigger that only ever runs at the instant its own row changes -- a
-- real outbox, with its own `scheduled_for`, plus one shared processor
-- function on a tight pg_cron tick, is the only shape that can hold a row
-- until the right real moment and still group it with whatever else is
-- also due by then. Every trigger/function below ever ENQUEUES -- it
-- never calls net.http_post directly -- so there is exactly one real
-- sender (process_push_outbox_if_due, below) to get right once.
--
-- "NOTHING IS EVER SENT TWICE": enqueue_push's own `on conflict (user_id,
-- dedupe_key) do nothing` is the real, database-enforced guarantee -- the
-- same shape every other exactly-once send in this app already uses
-- (migration_040's booking emails, migration_044's welcome_sent_at,
-- migration_046's trial_reminder_sent_at), just generalized into one
-- shared table instead of a bespoke flag column per feature. The
-- processor's own claim (`update ... where status = 'pending' returning
-- id`, inside the SAME statement a data-modifying CTE builds) is the
-- identical atomic-claim shape those same prior rounds already
-- established -- a second overlapping tick, or a retry, finds nothing
-- left to claim.
--
-- WHAT THE PRIVATE VAPID KEY NEVER TOUCHES: it is generated in the
-- browser (PUSH SETUP's own GENERATE KEYS button, pure client-side
-- crypto.subtle, see src/screens/PushSetupScreen.tsx) and is never sent
-- to, stored in, or read back from this database at any point -- Doc
-- copies it once, by hand, into a Supabase Edge Function secret
-- (VAPID_PRIVATE_KEY), the one and only place it ever lives. This
-- migration adds no table or column for it at all, on purpose.
--
-- Database testing (the house's own standing requirement for any schema
-- change) ran this migration against a real local Postgres 16 instance:
-- a true fresh install of the patched setup.sql; the same migration
-- re-applied a second time against an already-migrated database (a
-- genuine no-op); and direct functional tests of enqueue_push's own
-- dedupe guarantee, the quiet-hours deferral window, the class-reminder
-- timing split (before/after 9 AM), the booking-cancel reminder cleanup,
-- the class-session-change trigger, the reply/mention triggers (including
-- "never notify your own action"), and the announcement audience split --
-- see this round's own PR description for the full proof.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. profiles.push_prefs -- the eight switches, moved server-side from
-- local storage (see SettingsScreen.tsx's own one-time migration of
-- whatever was already saved on this device, run once per account the
-- first time this ships). Defaults match item 4's own ON/OFF-by-default
-- list exactly -- a brand-new account that never touched Settings at all
-- still gets the right starting state.
-- ----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists push_prefs jsonb not null default jsonb_build_object(
    'class_reminders', true,
    'class_changes', true,
    'replies', true,
    'mentions', true,
    'trial_ending', true,
    'new_cow', true,
    'announcements', true,
    'new_wod', false
  );

-- ----------------------------------------------------------------------------
-- 2. push_subscriptions -- one row per real browser PushSubscription, so a
-- member can have several devices. `endpoint` is globally unique (the
-- push service's own URL for that one subscription) -- re-subscribing the
-- SAME device (a fresh service worker registration, a permission re-ask)
-- naturally upserts onto the same row rather than piling up duplicates.
-- ----------------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_id_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists "a member manages their own push subscriptions" on public.push_subscriptions;
create policy "a member manages their own push subscriptions"
  on public.push_subscriptions for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- send-push (service-role, below) reads every subscription for whichever
-- user_id it's dispatching to, including -- in PUSH TEST MODE -- an admin
-- reading on behalf of a redirected non-admin send, and deletes a
-- subscription the push service itself reports gone (404/410).
grant select, delete on public.push_subscriptions to service_role;

-- ----------------------------------------------------------------------------
-- 3. push_settings -- PUSH TEST MODE, the exact EMAIL TEST MODE shape
-- (migration_033's email_settings) applied to push: a singleton row,
-- admin-only, defaulting to 'test' so this migration itself can never
-- arm a real send to a real member.
-- ----------------------------------------------------------------------------
create table if not exists public.push_settings (
  id integer primary key default 1 check (id = 1),
  mode text not null default 'test' check (mode in ('test', 'live'))
);

insert into public.push_settings (id, mode) values (1, 'test')
  on conflict (id) do nothing;

alter table public.push_settings enable row level security;

drop policy if exists "admin reads push settings" on public.push_settings;
create policy "admin reads push settings"
  on public.push_settings for select
  to authenticated
  using (public.is_admin(auth.uid()));

drop policy if exists "admin writes push settings" on public.push_settings;
create policy "admin writes push settings"
  on public.push_settings for update
  to authenticated
  using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

grant select on public.push_settings to service_role;

-- ----------------------------------------------------------------------------
-- 4. push_outbox -- the one real queue every notification in this app ever
-- enqueues into, and the one real processor (section 7) ever sends from.
-- Locked down entirely for `authenticated`/`anon` (the same "nothing in
-- the app needs a client to read this directly" shape
-- lead_magnet_signups already established) -- every writer is a
-- security-definer function, and the only reader is the processor itself
-- (security definer, runs as the function owner).
-- ----------------------------------------------------------------------------
create table if not exists public.push_outbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  type text not null,
  title text not null,
  body text not null,
  url text not null default 'community',
  dedupe_key text not null,
  urgent boolean not null default false,
  scheduled_for timestamptz not null default now(),
  sent_at timestamptz,
  status text not null default 'pending' check (status in ('pending', 'sent', 'canceled', 'failed')),
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);

create index if not exists push_outbox_due_idx on public.push_outbox (scheduled_for) where status = 'pending';

alter table public.push_outbox enable row level security;
-- No policies at all -- see the table's own comment above.

-- ----------------------------------------------------------------------------
-- 5. announcements + announcement_dismissals -- Doc's own broadcast tool
-- and the Community banner's per-member "I've seen this" state, kept in
-- the database (not localStorage) so a dismissal follows the member
-- across devices, the same reasoning this app already applies to every
-- other account-level preference.
-- ----------------------------------------------------------------------------
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  message text not null,
  audience text not null check (audience in ('everyone', 'in_person', 'online')),
  urgent boolean not null default false,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  -- How many real members this announcement's own enqueue loop targeted --
  -- filled in the instant it's sent, never recomputed later.
  recipient_count integer not null default 0,
  -- How many real DEVICES send-push actually reached -- starts at 0 and
  -- grows as the outbox processor's own sends land, since Web Push is
  -- asynchronous by nature; see increment_announcement_reach below.
  device_reach integer not null default 0
);

alter table public.announcements enable row level security;

drop policy if exists "any signed-in member reads announcements" on public.announcements;
create policy "any signed-in member reads announcements"
  on public.announcements for select
  to authenticated
  using (true);

-- No direct insert/update policy for `authenticated` -- only
-- admin_create_announcement (security definer) and
-- increment_announcement_reach (service-role only) ever write here.

create table if not exists public.announcement_dismissals (
  announcement_id uuid not null references public.announcements (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  dismissed_at timestamptz not null default now(),
  primary key (announcement_id, user_id)
);

alter table public.announcement_dismissals enable row level security;

drop policy if exists "a member manages their own dismissals" on public.announcement_dismissals;
create policy "a member manages their own dismissals"
  on public.announcement_dismissals for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 6. class_sessions.canceled -- the one new column item 4's "when admin
-- cancels a class or changes its time" needs. session_date/start_time_local
-- (migration_023) already carry the "changes its time" half; this is the
-- one piece that was missing.
-- ----------------------------------------------------------------------------
alter table public.class_sessions
  add column if not exists canceled boolean not null default false;

-- ----------------------------------------------------------------------------
-- 7. compute_push_scheduled_for -- quiet hours, item 6, in one place every
-- enqueue (and therefore every notification type) runs through. Urgent
-- (today: only an admin announcement with its own switch on) ignores the
-- window outright and returns the requested instant unchanged.
-- ----------------------------------------------------------------------------
create or replace function public.compute_push_scheduled_for(p_urgent boolean, p_requested timestamptz default now())
returns timestamptz
language plpgsql
stable
as $$
declare
  v_hour int;
  v_date date;
begin
  if p_urgent then
    return p_requested;
  end if;
  v_hour := extract(hour from (p_requested at time zone 'America/New_York'));
  if v_hour < 21 and v_hour >= 6 then
    return p_requested;
  end if;
  v_date := (p_requested at time zone 'America/New_York')::date;
  if v_hour >= 21 then
    v_date := v_date + 1;
  end if;
  return (v_date + time '06:00') at time zone 'America/New_York';
end;
$$;

-- ----------------------------------------------------------------------------
-- 8. enqueue_push -- the ONE place every notification in this app is ever
-- created. Three things live here, once, so no caller has to get any of
-- them right on its own: "never notify a member about their own action"
-- (p_actor_user_id), "respect the member's own switch for this type"
-- (p_pref_key -- null only for a path that already checked its own
-- preference before calling, e.g. admin_create_announcement's own
-- per-recipient loop), and quiet hours (section 7). The actual insert's
-- own `on conflict ... do nothing` is "nothing is ever sent twice."
-- ----------------------------------------------------------------------------
create or replace function public.enqueue_push(
  p_user_id uuid,
  p_type text,
  p_title text,
  p_body text,
  p_url text,
  p_dedupe_key text,
  p_pref_key text default null,
  p_urgent boolean default false,
  p_actor_user_id uuid default null,
  p_requested_for timestamptz default now()
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_final_scheduled timestamptz;
begin
  if p_actor_user_id is not null and p_actor_user_id = p_user_id then
    return;
  end if;

  if p_pref_key is not null then
    if coalesce((select (p.push_prefs ->> p_pref_key)::boolean from public.profiles p where p.id = p_user_id), false) is not true then
      return;
    end if;
  end if;

  v_final_scheduled := public.compute_push_scheduled_for(p_urgent, p_requested_for);

  insert into public.push_outbox (user_id, type, title, body, url, dedupe_key, urgent, scheduled_for)
  values (p_user_id, p_type, p_title, p_body, p_url, p_dedupe_key, p_urgent, v_final_scheduled)
  on conflict (user_id, dedupe_key) do nothing;
end;
$$;

grant execute on function public.enqueue_push(uuid, text, text, text, text, text, text, boolean, uuid, timestamptz) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 9. process_push_outbox_if_due -- the one real sender, run on a 5-minute
-- pg_cron tick (section 16) -- the same mechanism (pg_cron + a plpgsql
-- function + net.http_post) the daily trial reminder backstop already
-- established (migration_046), just ticking far more often, since a
-- class reminder or a quiet-hours-held reply needs to land within minutes
-- of its own real moment, not once a day. Groups every due, still-
-- pending row by (user_id, type) so several waiting replies for the same
-- member really do bundle into one push (item 6's own explicit example)
-- -- every other type just means "one row, its own group." The atomic
-- claim (the data-modifying CTE below) is what makes a second overlapping
-- tick, or a retry, a genuine no-op rather than a double send.
-- ----------------------------------------------------------------------------
create or replace function public.process_push_outbox_if_due()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_secret text;
  grp record;
  claimed_ids uuid[];
  v_announcement_id text;
  i int;
begin
  begin
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'db_webhook_secret';
  exception when others then
    v_secret := null;
  end;

  if v_secret is null then
    return;
  end if;

  -- Grouped by (user_id, type) only so a REPLY bundle (item 6's own
  -- "bundle several waiting replies into one notification") has
  -- something to group -- every OTHER type still gets one real push PER
  -- REAL ROW below, never squashed. A first version of this loop took
  -- just titles[n]/bodies[n] (the LAST row) for every non-reply type too
  -- -- confirmed by direct testing to silently drop an earlier row's own
  -- real content the moment two rows for the same (user_id, type) land
  -- in the same tick (two real announcements sent close together, say),
  -- while still marking BOTH rows 'sent' with no way to recover the
  -- dropped one. Fixed below: 'reply' alone gets the combined message;
  -- everything else loops its own group's rows one at a time.
  for grp in
    select
      user_id, type,
      array_agg(id order by created_at asc) as ids,
      array_agg(title order by created_at asc) as titles,
      array_agg(body order by created_at asc) as bodies,
      array_agg(url order by created_at asc) as urls,
      array_agg(urgent order by created_at asc) as urgents,
      array_agg(dedupe_key order by created_at asc) as dedupes,
      count(*) as n
    from public.push_outbox
    where status = 'pending' and scheduled_for <= now()
    group by user_id, type
  loop
    with claimed as (
      update public.push_outbox set status = 'sent', sent_at = now()
      where id = any(grp.ids) and status = 'pending'
      returning id
    )
    select array_agg(id) into claimed_ids from claimed;

    if claimed_ids is null or array_length(claimed_ids, 1) is null then
      continue;
    end if;

    if grp.type = 'reply' and grp.n > 1 then
      -- several waiting replies for the same member -- item 6's own
      -- bundle, into one combined notification. A reply is never
      -- created urgent (every enqueue_push call for this type passes
      -- p_urgent = false), so there is nothing real to preserve there.
      begin
        perform net.http_post(
          url := 'https://qooezwnskaqvmquydijg.supabase.co/functions/v1/send-push',
          body := jsonb_build_object(
            'user_id', grp.user_id,
            'title', 'New Replies',
            'body', 'You have ' || grp.n || ' new replies.',
            'url', grp.urls[grp.n],
            'urgent', false,
            'announcement_id', null
          ),
          headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret)
        );
      exception when others then
        raise warning 'process_push_outbox_if_due: could not dispatch bundled reply for % (%)', grp.user_id, sqlerrm;
      end;
    else
      for i in 1..grp.n loop
        v_announcement_id := null;
        if grp.type = 'announcement' then
          v_announcement_id := split_part(grp.dedupes[i], ':', 2);
        end if;
        begin
          perform net.http_post(
            url := 'https://qooezwnskaqvmquydijg.supabase.co/functions/v1/send-push',
            body := jsonb_build_object(
              'user_id', grp.user_id,
              'title', grp.titles[i],
              'body', grp.bodies[i],
              'url', grp.urls[i],
              'urgent', grp.urgents[i],
              'announcement_id', v_announcement_id
            ),
            headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret)
          );
        exception when others then
          raise warning 'process_push_outbox_if_due: could not dispatch for % type % row % (%)', grp.user_id, grp.type, i, sqlerrm;
        end;
      end loop;
    end if;
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 10. increment_announcement_reach -- send-push (service-role) calls this
-- once per batch of real, successful sends for an announcement-type
-- group, so the ANNOUNCEMENTS history's own "how many devices it
-- reached" grows as real deliveries actually happen.
-- ----------------------------------------------------------------------------
create or replace function public.increment_announcement_reach(p_announcement_id uuid, p_count integer)
returns void
language sql
security definer
set search_path = public
as $$
  update public.announcements set device_reach = device_reach + p_count where id = p_announcement_id;
$$;

grant execute on function public.increment_announcement_reach(uuid, integer) to service_role;

-- ----------------------------------------------------------------------------
-- 11. admin_create_announcement -- item 5. Inserts the real row (the
-- Community banner's own source of truth, read by every signed-in member
-- regardless of their own push preference) and enqueues one push per
-- real recipient in the chosen audience, each one gated on that
-- member's own ANNOUNCEMENTS switch (p_pref_key -- urgent only skips
-- quiet hours, never a member's own off switch, which the brief never
-- names as something urgent should override).
--
-- THE AUDIENCE SPLIT, a judgment call reported here rather than silently
-- decided: this app's own real tier model (MembershipContext.tsx) lives
-- almost entirely client-side and allows real overlap (an online member
-- who also trains in person) -- there is no single existing server-side
-- flag for "in person" vs "online." in_person is read off any of the
-- three real in-person signals this schema already has (how_train =
-- 'boathouse', a set in_person_plan, or a currently live class pack);
-- online is read off how_train = 'online' or a currently trialing/active
-- online subscription. A member matching both signals is included in
-- EITHER targeted audience, never double-counted within one send (this
-- is a plain FOR loop over distinct profile ids, one push per member).
-- ----------------------------------------------------------------------------
create or replace function public.admin_create_announcement(
  p_title text,
  p_message text,
  p_audience text,
  p_urgent boolean
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_actor uuid := auth.uid();
  r record;
  v_recipient_count integer := 0;
begin
  if not public.is_admin(v_actor) then
    raise exception 'FORBIDDEN: only an admin may send an announcement.';
  end if;
  if p_audience not in ('everyone', 'in_person', 'online') then
    raise exception 'INVALID_AUDIENCE: % is not a real audience.', p_audience;
  end if;
  if coalesce(trim(p_title), '') = '' or coalesce(trim(p_message), '') = '' then
    raise exception 'MISSING_FIELDS: an announcement needs both a title and a message.';
  end if;

  insert into public.announcements (title, message, audience, urgent, created_by)
  values (p_title, p_message, p_audience, p_urgent, v_actor)
  returning id into v_id;

  for r in
    select p.id from public.profiles p
    where
      p_audience = 'everyone'
      or (
        p_audience = 'in_person'
        and (
          p.how_train = 'boathouse'
          or p.in_person_plan is not null
          or exists (
            select 1 from public.class_packs cp
            where cp.user_id = p.id and cp.expires_at > now() and cp.credits_remaining > 0
          )
        )
      )
      or (
        p_audience = 'online'
        and (
          p.how_train = 'online'
          or exists (
            select 1 from public.subscriptions s
            where s.user_id = p.id and s.plan in ('monthly', 'annual') and s.status in ('trialing', 'active')
          )
        )
      )
  loop
    v_recipient_count := v_recipient_count + 1;
    perform public.enqueue_push(
      r.id, 'announcement', p_title, p_message, 'announcement:' || v_id::text,
      'announcement:' || v_id::text, 'announcements', p_urgent, null, now()
    );
  end loop;

  update public.announcements set recipient_count = v_recipient_count where id = v_id;

  return v_id;
end;
$$;

grant execute on function public.admin_create_announcement(text, text, text, boolean) to authenticated;

-- admin_count_announcement_audience -- the confirm step's own "Send to X
-- people?" count, read BEFORE the real send, sharing the identical
-- audience rule above (kept as a second function rather than factored
-- together, since one returns a count for a preview and the other both
-- inserts and enqueues -- the duplication is the two real audience
-- clauses, kept byte-identical on purpose; a change to one must carry to
-- the other by hand, same as this schema's own setup.sql/migration_NNN.sql
-- mirroring convention). Admin-gated the exact same way
-- admin_create_announcement is, right above -- this was almost shipped as
-- a plain `language sql` function with no is_admin check of its own
-- (nothing stopped it from returning real audience/member-size counts to
-- any signed-in member who called it directly, bypassing the admin-only
-- screen entirely), caught before committing and fixed here by converting
-- to plpgsql so it can raise the identical FORBIDDEN error every other
-- admin_ function in this schema already does for the same case.
create or replace function public.admin_count_announcement_audience(p_audience text)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'FORBIDDEN: only an admin may count an announcement audience.';
  end if;

  select count(*)::integer into v_count from public.profiles p
  where
    p_audience = 'everyone'
    or (
      p_audience = 'in_person'
      and (
        p.how_train = 'boathouse'
        or p.in_person_plan is not null
        or exists (
          select 1 from public.class_packs cp
          where cp.user_id = p.id and cp.expires_at > now() and cp.credits_remaining > 0
        )
      )
    )
    or (
      p_audience = 'online'
      and (
        p.how_train = 'online'
        or exists (
          select 1 from public.subscriptions s
          where s.user_id = p.id and s.plan in ('monthly', 'annual') and s.status in ('trialing', 'active')
        )
      )
    );

  return v_count;
end;
$$;

grant execute on function public.admin_count_announcement_audience(text) to authenticated;

-- ----------------------------------------------------------------------------
-- 12. admin_cancel_class_session / admin_reschedule_class_session -- item
-- 4's own admin half, net new ("Class Canceled or Changed" had no way for
-- admin to actually cancel or reschedule a class session before this
-- round -- confirmed by reading AdminRosterScreen.tsx and every
-- class_sessions write path directly, not assumed). Both idempotent --
-- calling either twice for the same real change raises a plain, named
-- error instead of silently firing a second round of notifications.
-- Neither one notifies anybody directly -- that's class_sessions_notify_
-- change (section 13), an ordinary AFTER UPDATE trigger, so ANY future
-- write path that changes these same columns is covered too, not just
-- these two functions.
-- ----------------------------------------------------------------------------
create or replace function public.admin_cancel_class_session(p_session_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'FORBIDDEN: only an admin may cancel a class.';
  end if;
  if (select canceled from public.class_sessions where id = p_session_id) is true then
    raise exception 'ALREADY_CANCELED: this class is already canceled.';
  end if;
  if not exists (select 1 from public.class_sessions where id = p_session_id) then
    raise exception 'NOT_FOUND: that class session does not exist.';
  end if;
  update public.class_sessions set canceled = true where id = p_session_id;
end;
$$;

grant execute on function public.admin_cancel_class_session(uuid) to authenticated;

create or replace function public.admin_reschedule_class_session(p_session_id uuid, p_new_date date, p_new_time time)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old record;
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'FORBIDDEN: only an admin may reschedule a class.';
  end if;
  select * into v_old from public.class_sessions where id = p_session_id;
  if v_old.id is null then
    raise exception 'NOT_FOUND: that class session does not exist.';
  end if;
  if v_old.canceled then
    raise exception 'ALREADY_CANCELED: a canceled class cannot be rescheduled.';
  end if;
  if v_old.session_date = p_new_date and v_old.start_time_local = p_new_time then
    raise exception 'NO_CHANGE: that is already this class''s own date and time.';
  end if;
  update public.class_sessions set session_date = p_new_date, start_time_local = p_new_time where id = p_session_id;
end;
$$;

grant execute on function public.admin_reschedule_class_session(uuid, date, time) to authenticated;

-- ----------------------------------------------------------------------------
-- 13. class_sessions_notify_change -- every active booking on a session
-- that just got canceled, or whose date/time just changed, gets told.
-- Fires on the column changing at all, from any real write path --
-- admin_cancel_class_session/admin_reschedule_class_session above are
-- simply the only two paths that exist today.
-- ----------------------------------------------------------------------------
create or replace function public.notify_class_session_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  b record;
  v_label text;
  v_stamp text := extract(epoch from now())::bigint::text;
begin
  if new.canceled = true and old.canceled = false then
    v_label := to_char(old.start_at at time zone 'America/New_York', 'FMHH12:MI AM');
    for b in select user_id from public.class_bookings where session_id = new.id and status = 'booked' loop
      perform public.enqueue_push(
        b.user_id, 'class_canceled', 'Class Canceled',
        'Your ' || v_label || ' class was canceled. Sorry about that.',
        'class', 'class_canceled:' || new.id::text || ':' || v_stamp,
        'class_changes', false, null, now()
      );
    end loop;
  elsif new.canceled = false and (new.session_date <> old.session_date or new.start_time_local <> old.start_time_local) then
    v_label := to_char(new.start_at at time zone 'America/New_York', 'FMDay FMHH12:MI AM');
    for b in select user_id from public.class_bookings where session_id = new.id and status = 'booked' loop
      perform public.enqueue_push(
        b.user_id, 'class_changed', 'Class Time Changed',
        'Your class moved to ' || v_label || '. See you then.',
        'class', 'class_changed:' || new.id::text || ':' || v_stamp,
        'class_changes', false, null, now()
      );
    end loop;
  end if;
  return new;
end;
$$;

drop trigger if exists class_sessions_notify_change on public.class_sessions;
create trigger class_sessions_notify_change
  after update on public.class_sessions
  for each row
  execute function public.notify_class_session_change();

-- ----------------------------------------------------------------------------
-- 14. Class reminders -- enqueued at BOOKING time (not by a separate
-- scan), so the one shared processor is the only thing that ever has to
-- notice "it's time" -- scheduled_for just sits in the future until the
-- 5-minute tick catches up to it. "Class starts before 9 AM: 8 PM the
-- night before. Otherwise: 1 hour before" (item 4), with a defensive
-- guard against enqueuing a reminder that's already in the past (a
-- same-day, last-minute booking inside what would have been the reminder
-- window) -- there is no useful "1 hour before" to send once that hour
-- has already gone by.
-- ----------------------------------------------------------------------------
create or replace function public.schedule_class_reminder()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session record;
  v_hour int;
  v_send_at timestamptz;
  v_label text;
begin
  if new.status <> 'booked' then
    return new;
  end if;
  select * into v_session from public.class_sessions where id = new.session_id;
  if v_session.id is null then
    return new;
  end if;

  v_hour := extract(hour from (v_session.start_at at time zone 'America/New_York'));
  if v_hour < 9 then
    v_send_at := (((v_session.start_at at time zone 'America/New_York')::date - 1) + time '20:00') at time zone 'America/New_York';
  else
    v_send_at := v_session.start_at - interval '1 hour';
  end if;

  if v_send_at <= now() or v_session.start_at <= now() then
    return new;
  end if;

  v_label := to_char(v_session.start_at at time zone 'America/New_York', 'FMHH12:MI AM');
  perform public.enqueue_push(
    new.user_id, 'class_reminder',
    case when v_hour < 9 then 'Class Tomorrow' else 'Class Soon' end,
    case when v_hour < 9 then 'Class tomorrow at ' || v_label || '. See you there.'
         else 'Class at ' || v_label || ', in one hour. See you there.' end,
    'class', 'class_reminder:' || new.id::text,
    'class_reminders', false, null, v_send_at
  );
  return new;
end;
$$;

drop trigger if exists class_bookings_schedule_reminder on public.class_bookings;
create trigger class_bookings_schedule_reminder
  after insert on public.class_bookings
  for each row
  execute function public.schedule_class_reminder();

create or replace function public.cancel_class_reminder()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status = 'booked' and new.status = 'cancelled' then
    update public.push_outbox set status = 'canceled'
    where user_id = new.user_id and dedupe_key = 'class_reminder:' || new.id::text and status = 'pending';
  end if;
  return new;
end;
$$;

drop trigger if exists class_bookings_cancel_reminder on public.class_bookings;
create trigger class_bookings_cancel_reminder
  after update on public.class_bookings
  for each row
  execute function public.cancel_class_reminder();

-- ----------------------------------------------------------------------------
-- 15. Replies and mentions -- community_comments/community_posts. See
-- find_mentioned_user_ids's own comment for the documented scope limit on
-- @mention matching (no username system, no mention-picker UI -- a plain
-- "@Name" typed in free text, matched case-insensitively against a real
-- member's full display name or just their first word).
-- ----------------------------------------------------------------------------
create or replace function public.find_mentioned_user_ids(p_text text, p_exclude uuid)
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select distinct p.id
  from regexp_matches(coalesce(p_text, ''), '@([[:alnum:]_]+)', 'g') as m(arr)
  join public.profiles p
    on p.id <> p_exclude
   and p.display_name is not null
   and trim(p.display_name) <> ''
   and (
     lower(p.display_name) = lower(m.arr[1])
     or lower(split_part(p.display_name, ' ', 1)) = lower(m.arr[1])
   );
$$;

create or replace function public.notify_comment_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_author_name text;
  v_target uuid;
  v_mention uuid;
begin
  select display_name into v_author_name from public.profiles where id = new.author_id;

  if new.parent_comment_id is not null then
    select author_id into v_target from public.community_comments where id = new.parent_comment_id;
    if v_target is not null then
      perform public.enqueue_push(
        v_target, 'reply', 'New Reply', 'New reply on your comment.',
        'post:' || new.post_id::text, 'reply_comment:' || new.id::text,
        'replies', false, new.author_id, now()
      );
    end if;
  else
    select author_id into v_target from public.community_posts where id = new.post_id;
    if v_target is not null then
      perform public.enqueue_push(
        v_target, 'reply', 'New Reply', 'New reply on your post.',
        'post:' || new.post_id::text, 'reply_post:' || new.id::text,
        'replies', false, new.author_id, now()
      );
    end if;
  end if;

  for v_mention in select * from public.find_mentioned_user_ids(new.body, new.author_id) loop
    perform public.enqueue_push(
      v_mention, 'mention', 'You Were Mentioned',
      coalesce(v_author_name, 'Someone') || ' mentioned you in a comment.',
      'post:' || new.post_id::text, 'mention_comment:' || new.id::text || ':' || v_mention::text,
      'mentions', false, new.author_id, now()
    );
  end loop;

  return new;
end;
$$;

drop trigger if exists community_comments_notify on public.community_comments;
create trigger community_comments_notify
  after insert on public.community_comments
  for each row
  execute function public.notify_comment_created();

create or replace function public.notify_post_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_author_name text;
  v_mention uuid;
begin
  select display_name into v_author_name from public.profiles where id = new.author_id;
  for v_mention in select * from public.find_mentioned_user_ids(new.body, new.author_id) loop
    perform public.enqueue_push(
      v_mention, 'mention', 'You Were Mentioned',
      coalesce(v_author_name, 'Someone') || ' mentioned you in a post.',
      'post:' || new.id::text, 'mention_post:' || new.id::text || ':' || v_mention::text,
      'mentions', false, new.author_id, now()
    );
  end loop;
  return new;
end;
$$;

drop trigger if exists community_posts_notify on public.community_posts;
create trigger community_posts_notify
  after insert on public.community_posts
  for each row
  when (new.is_weekly_release is not true)
  execute function public.notify_post_created();

-- ----------------------------------------------------------------------------
-- 16. Trial ending push -- rides the EXACT SAME exactly-once claim the
-- trial reminder EMAIL already uses (migration_046's trial_reminder_sent_at)
-- rather than a second, parallel dedupe check -- "same timing as the
-- existing email" is true by construction, since this is called from
-- the identical two places that email already fires from (the real-time
-- webhook path and the daily cron backstop), at the identical moment.
-- ----------------------------------------------------------------------------
create or replace function public.enqueue_trial_ending_push(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.enqueue_push(
    p_user_id, 'trial_ending', 'Trial Ending Soon', 'Your free trial ends in 3 days.',
    'memberships', 'trial_ending:' || p_user_id::text,
    'trial_ending', false, null, now()
  );
end;
$$;

grant execute on function public.enqueue_trial_ending_push(uuid) to authenticated, service_role;

create or replace function public.send_trial_ending_reminders_if_due()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_secret text;
begin
  begin
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'db_webhook_secret';
  exception when others then
    v_secret := null;
  end;

  if v_secret is null then
    return;
  end if;

  for r in
    select s.user_id
    from public.subscriptions s
    where s.status = 'trialing'
      and s.plan = 'monthly'
      and s.cancel_at_period_end = false
      and s.trial_reminder_sent_at is null
      and s.trial_end is not null
      and (s.trial_end at time zone 'America/New_York')::date = ((now() at time zone 'America/New_York')::date + 3)
  loop
    update public.subscriptions set trial_reminder_sent_at = now()
    where user_id = r.user_id and trial_reminder_sent_at is null;

    if found then
      perform public.enqueue_trial_ending_push(r.user_id);
      begin
        perform net.http_post(
          url := 'https://qooezwnskaqvmquydijg.supabase.co/functions/v1/send-trial-reminder-email',
          body := jsonb_build_object('user_id', r.user_id),
          headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret)
        );
      exception when others then
        raise warning 'send_trial_ending_reminders_if_due: could not dispatch for % (%)', r.user_id, sqlerrm;
      end;
    end if;
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 17. New WOD / new COW push -- the Sunday release's own two independent
-- switches (item 4 treats them as separate preferences even though
-- today's content model releases both at once). Appended to the real,
-- unmodified release loop below via create or replace (identical name,
-- args, return type -- no drop needed) -- same shape, one more thing this
-- one exactly-once loop iteration does.
-- ----------------------------------------------------------------------------
create or replace function public.release_scheduled_weeks_if_due()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  w record;
  admin_id uuid;
  cow record;
  mon_wod record;
  tue_wod record;
  thu_wod record;
  fri_wod record;
  closer_idx int;
  closer text;
  wed_date date;
  wed_line text;
  wod_lines text;
  post_body text;
  v_secret text;
  push_profile record;
begin
  select id into admin_id from public.profiles where is_admin = true order by created_at asc limit 1;
  if admin_id is null then
    return;
  end if;

  for w in
    select * from public.scheduled_weeks
    where release_at <= now() and released_at is null
    order by release_at asc
  loop
    select count(*) into closer_idx from public.scheduled_weeks where released_at is not null;
    closer := (array[
      'Start your week off strong.',
      'Never miss a Monday.',
      'The 2x Wednesday Protocol: get 2 workouts in by Wednesday. Any 2 count.',
      'See you Monday morning.',
      'The board runs on your wins. Post them.',
      'New week, clean slate. Badges reset Monday. Earn them again.'
    ])[(closer_idx % 6) + 1];

    update public.scheduled_weeks set released_at = now() where id = w.id;

    select * into cow from public.scheduled_cows where week_id = w.id;
    if cow.id is not null then
      insert into public.challenges (id, title, scoring_type, week_start, week_end)
      values (
        w.id::text,
        cow.name,
        cow.scoring_type,
        w.release_at,
        ((w.week_start_date + 5) + time '12:00') at time zone 'America/New_York'
      )
      on conflict (id) do update set
        title = excluded.title,
        scoring_type = excluded.scoring_type,
        week_start = excluded.week_start,
        week_end = excluded.week_end;
    end if;

    update public.community_posts set pinned = false where is_weekly_release = true and pinned = true;

    select * into mon_wod from public.scheduled_wods where week_id = w.id and day_of_week = 'mon';
    select * into tue_wod from public.scheduled_wods where week_id = w.id and day_of_week = 'tue';
    select * into thu_wod from public.scheduled_wods where week_id = w.id and day_of_week = 'thu';
    select * into fri_wod from public.scheduled_wods where week_id = w.id and day_of_week = 'fri';

    wed_date := w.week_start_date + 2;
    if cow.id is not null then
      wed_line := 'WEDNESDAY ' || public.scheduled_week_date_label(wed_date) || ': DOC''S COW · [[' || cow.name || ']] (THE CHALLENGE OF THE WEEK)|cow';
    else
      wed_line := 'WEDNESDAY ' || public.scheduled_week_date_label(wed_date) || ': DOC''S COW';
    end if;

    wod_lines := '';
    if mon_wod.id is not null then
      wod_lines := wod_lines || 'MONDAY ' || public.scheduled_week_date_label(w.week_start_date) || ': [[' || mon_wod.name || ']]|wod:' || to_char(w.week_start_date, 'YYYY-MM-DD') || E'\n';
    end if;
    if tue_wod.id is not null then
      wod_lines := wod_lines || 'TUESDAY ' || public.scheduled_week_date_label(w.week_start_date + 1) || ': [[' || tue_wod.name || ']]|wod:' || to_char(w.week_start_date + 1, 'YYYY-MM-DD') || E'\n';
    end if;
    wod_lines := wod_lines || wed_line || E'\n';
    if thu_wod.id is not null then
      wod_lines := wod_lines || 'THURSDAY ' || public.scheduled_week_date_label(w.week_start_date + 3) || ': [[' || thu_wod.name || ']]|wod:' || to_char(w.week_start_date + 3, 'YYYY-MM-DD') || E'\n';
    end if;
    if fri_wod.id is not null then
      wod_lines := wod_lines || 'FRIDAY ' || public.scheduled_week_date_label(w.week_start_date + 4) || ': [[' || fri_wod.name || ']]|wod:' || to_char(w.week_start_date + 4, 'YYYY-MM-DD') || E'\n';
    end if;

    post_body := 'THE NEW WEEK IS HERE' || E'\n\n' || 'YOUR WORKOUTS' || E'\n\n' || rtrim(wod_lines, E'\n') || E'\n\n' || closer;

    insert into public.community_posts (author_id, title, body, kind, pinned, is_weekly_release)
    values (admin_id, '', post_body, 'text', true, true);

    -- CHECKPOINT 3: push, one independent switch per type, the two sharing
    -- this one real release moment -- see this section's own top comment.
    for push_profile in select id from public.profiles loop
      perform public.enqueue_push(
        push_profile.id, 'new_wod', 'New Workout Posted', 'Doc''s Workout of the Day is up.',
        'community', 'new_wod:' || w.id::text, 'new_wod', false, null, now()
      );
      if cow.id is not null then
        perform public.enqueue_push(
          push_profile.id, 'new_cow', 'New Challenge of the Week', 'This week''s Challenge of the Week is up. Go check it out.',
          'cow', 'new_cow:' || w.id::text, 'new_cow', false, null, now()
        );
      end if;
    end loop;

    begin
      select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'db_webhook_secret';
      if v_secret is not null then
        perform net.http_post(
          url := 'https://qooezwnskaqvmquydijg.supabase.co/functions/v1/send-weekly-release-email',
          body := jsonb_build_object('week_id', w.id),
          headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret)
        );
      end if;
    exception when others then
      raise warning 'release_scheduled_weeks_if_due: could not dispatch send-weekly-release-email for week % (%)', w.id, sqlerrm;
    end;
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 18. pg_cron -- the real 5-minute tick. The booking email/release/trial
-- jobs above already tick at their own established cadences (15 minutes,
-- daily); this one ticks far more often because class reminders and
-- quiet-hours-held replies both need to land within minutes of their own
-- real due moment, not once a day.
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if not exists (select 1 from cron.job where jobname = 'process-push-outbox') then
      perform cron.schedule(
        'process-push-outbox',
        '*/5 * * * *',
        $cron$select public.process_push_outbox_if_due();$cron$
      );
    end if;
  end if;
end;
$$;

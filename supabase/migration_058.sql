-- Doc's Fitness -- migration 058
-- ============================================================================
-- CHECKPOINT 3 TUNE UP 3: NOTIFICATION INBOX. Doc got the New Challenge of
-- the Week push and the real red badge on the app icon (CHECKPOINT 3 TUNE
-- UP 1), but opening the app gave no way to tell what the notification was
-- actually about -- there was no list anywhere of what had been sent. This
-- migration gives every signed-in member a real notification inbox, like
-- Instagram's own activity feed, and makes the app icon badge finally
-- match it exactly.
--
-- THE NEW TABLE: public.notifications (section 1) is a member's own
-- permanent record of every notification this app has ever created for
-- them -- one row per real enqueue_push call, keyed on the exact same
-- (user_id, dedupe_key) pair push_outbox already uses, so it can never be
-- duplicated by a retry any more than push_outbox itself can. Locked down
-- for authenticated/anon the same way push_outbox already is -- a plain
-- SELECT policy scoped to the member's own rows, and nothing else at all
-- -- every write is a security-definer function (enqueue_push, and the
-- three mark-read RPCs in section 3), never a client INSERT/UPDATE/DELETE.
-- This preserves Checkpoint 5's own just-established principle whole:
-- enqueue_push stays the single, backend-only choke point for creating
-- anything a member is ever notified about, now feeding two tables
-- instead of one.
--
-- WHY A MEMBER WHO NEVER TURNED ON PUSH STILL GETS EVERY ITEM (item 2's
-- own explicit rule): enqueue_push's existing push_prefs check only ever
-- gated the push_outbox insert, never whether the EVENT itself happened.
-- Section 2 below moves the new notifications insert to run
-- UNCONDITIONALLY, right after the existing "never notify a member about
-- their own action" check and BEFORE the preference check -- so a member
-- with, say, New WOD Posted turned off (the one type that already
-- defaults off) still sees it in their inbox, they just never got a push
-- for it. The preference check, quiet hours, and the push_outbox insert
-- itself are all completely untouched beyond that one reordering -- every
-- existing notification's text, timing, and switch still behaves exactly
-- as before this round.
--
-- WHY THE BADGE IS NOW A LIVE COUNT, NEVER A MAINTAINED COLUMN: item 3
-- requires the icon badge to always equal the real inbox's own unread
-- count, and requires that opening the app no longer clears it by itself
-- -- only actually reading something (or MARK ALL READ) brings it down.
-- profiles.unread_notification_count (migration_055) was a plain counter
-- incremented for 7 of 9 types and reset to 0 on every app open/
-- foreground -- a design that directly contradicts both of those rules at
-- once, and patching it in place would leave a confusing, half-correct
-- artifact behind. Section 4 drops it outright, along with
-- reset_unread_notification_count() (section 5) -- replaced by a single
-- source of truth: count(*) from notifications where read_at is null,
-- read straight off the real table (via its own RLS-permitted SELECT
-- policy for the member's own badge/inbox, or via the new
-- unread_notification_counts_for() RPC, section 6, for send-push's own
-- per-final-recipient lookup after a PUSH TEST MODE reroute -- granted
-- ONLY to service_role, never authenticated, the exact same reasoning
-- Checkpoint 5 already established for enqueue_push itself: nothing in
-- the real app ever needs to ask what some OTHER account's unread count
-- is from a member's own session).
--
-- DO NOT: this migration changes nothing about notification text, timing,
-- quiet hours, push_prefs, PUSH TEST MODE, or announcements -- every one
-- of those functions (process_push_outbox_if_due, compute_push_
-- scheduled_for, admin_create_announcement, and the class/reply/mention/
-- trial/release triggers that call enqueue_push) is completely untouched
-- by this file, confirmed by reading every one of them before writing
-- this migration, not assumed from enqueue_push's own name alone.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. public.notifications -- the real inbox. One row per real enqueue_push
-- call, created unconditionally (see section 2) regardless of this
-- member's own push_prefs for that type, so the inbox is always the
-- complete record even when push itself never fired for a given item.
-- ----------------------------------------------------------------------------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  type text not null,
  title text not null,
  body text not null,
  url text not null default 'community',
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (user_id, dedupe_key)
);

create index if not exists notifications_user_id_created_at_idx
  on public.notifications (user_id, created_at desc);

create index if not exists notifications_user_id_unread_idx
  on public.notifications (user_id)
  where read_at is null;

alter table public.notifications enable row level security;

drop policy if exists "a member reads only their own notifications" on public.notifications;
create policy "a member reads only their own notifications"
  on public.notifications for select
  to authenticated
  using (user_id = auth.uid());

-- No insert/update/delete policy for authenticated/anon at all -- every
-- write goes through enqueue_push or one of the three mark-read RPCs
-- below, both security definer, the identical "only the trusted backend
-- creates or changes this" shape push_outbox itself already established.

-- REALTIME -- so the bell's own count and the inbox list update live, the
-- same mechanism group_chat_messages/profiles already use. `alter
-- publication ... add table` errors if the table is already a member, so
-- this is guarded to stay safe to re-run.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
  ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 2. enqueue_push -- rewritten. The new notifications insert runs right
-- after the existing self-notify check and BEFORE the push_prefs check,
-- so it's unconditional on this member's own switch for this type (item
-- 2's own explicit rule). Everything else -- the self-notify check, the
-- preference check, quiet hours, and the push_outbox insert itself -- is
-- byte for byte unchanged from migration_055's own version; only the
-- final unread_notification_count increment block (superseded by the
-- live count described above) is gone.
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

  -- Unconditional -- a member who never turned on push for this type, or
  -- push at all, still gets every item in their inbox. The `on conflict
  -- ... do nothing` is the identical "nothing is ever created twice"
  -- guarantee push_outbox's own insert already relies on, applied here
  -- to the exact same (user_id, dedupe_key) pair.
  insert into public.notifications (user_id, type, title, body, url, dedupe_key)
  values (p_user_id, p_type, p_title, p_body, p_url, p_dedupe_key)
  on conflict (user_id, dedupe_key) do nothing;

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

-- Unchanged from Checkpoint 5 -- "authenticated" is still deliberately
-- never granted here, for the exact same reason that migration already
-- documented in full. Re-stated here purely so this migration is a
-- single, complete, idempotent unit.
revoke execute on function public.enqueue_push(uuid, text, text, text, text, text, text, boolean, uuid, timestamptz) from authenticated;
grant execute on function public.enqueue_push(uuid, text, text, text, text, text, text, boolean, uuid, timestamptz) to service_role;

-- ----------------------------------------------------------------------------
-- 3. The three ways a member marks something read -- every one auth.
-- uid()-scoped only, never a passed-in target, matching every other
-- per-member RPC in this schema.
-- ----------------------------------------------------------------------------
create or replace function public.mark_notification_read(p_notification_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.notifications
  set read_at = now()
  where id = p_notification_id and user_id = auth.uid() and read_at is null;
$$;

grant execute on function public.mark_notification_read(uuid) to authenticated;

create or replace function public.mark_all_notifications_read()
returns void
language sql
security definer
set search_path = public
as $$
  update public.notifications
  set read_at = now()
  where user_id = auth.uid() and read_at is null;
$$;

grant execute on function public.mark_all_notifications_read() to authenticated;

-- Clears the small tab dot on DOC'S COWS/YOUR WORKOUTS (item 4) the
-- instant the member opens that tab, whether or not they ever tap the
-- matching inbox row at all -- "until the member opens that tab or reads
-- the item," both converging on the same real read_at rather than a
-- second, independent "dot dismissed" flag that could drift from the
-- notification's own actual read state.
create or replace function public.mark_notifications_of_type_read(p_type text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.notifications
  set read_at = now()
  where user_id = auth.uid() and type = p_type and read_at is null;
$$;

grant execute on function public.mark_notifications_of_type_read(text) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. profiles.unread_notification_count (migration_055) is superseded
-- entirely by the live count above -- dropped outright, not left dormant,
-- confirmed by grep before writing this migration that nothing in the
-- real app reads it anymore once send-push and the client are both
-- updated (see this round's own PR description).
-- ----------------------------------------------------------------------------
alter table public.profiles drop column if exists unread_notification_count;

-- ----------------------------------------------------------------------------
-- 5. reset_unread_notification_count() (migration_055) is superseded by
-- the three mark-read RPCs in section 3 -- opening the app, or bringing
-- it back to the front, no longer clears anything by itself (item 3's own
-- explicit rule), so there is no "reset on open" function left to keep.
-- ----------------------------------------------------------------------------
drop function if exists public.reset_unread_notification_count();

-- ----------------------------------------------------------------------------
-- 6. unread_notification_counts_for -- send-push's own per-FINAL-recipient
-- badge lookup, read after any PUSH TEST MODE reroute has already decided
-- who the real recipients are, the exact same position in that function's
-- own flow migration_055's original badgeByUserId lookup already held.
-- Granted ONLY to service_role, never authenticated -- an ordinary
-- member's own session never needs this at all, since reading their OWN
-- unread count already goes straight through the plain SELECT policy on
-- notifications itself, with no RPC required.
-- ----------------------------------------------------------------------------
create or replace function public.unread_notification_counts_for(p_user_ids uuid[])
returns table(user_id uuid, unread_count integer)
language sql
security definer
set search_path = public
as $$
  select p.id as user_id, coalesce(n.unread_count, 0)::integer as unread_count
  from unnest(p_user_ids) as p(id)
  left join (
    select notifications.user_id, count(*) as unread_count
    from public.notifications
    where notifications.user_id = any(p_user_ids) and read_at is null
    group by notifications.user_id
  ) n on n.user_id = p.id;
$$;

grant execute on function public.unread_notification_counts_for(uuid[]) to service_role;

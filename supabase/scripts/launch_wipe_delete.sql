-- ============================================================================
-- LAUNCH WIPE: DELETE
-- ============================================================================
-- Removes every account that is not an admin and everything it owns, and
-- also clears the admin account's own activity (posts, comments, chat,
-- bookings, logged workouts and so on), so the app opens empty on launch.
-- The admin account itself and all app content and settings stay. Doc runs
-- this by hand, once, in the Supabase SQL editor. It is not a migration.
--
-- Run launch_wipe_preview.sql first and read what it shows. Every row is
-- copied into a separate schema named launch_wipe_backup before it is
-- removed, so launch_wipe_restore.sql can put it all back. The older
-- clean_slate_backup schema is never read or changed.
--
-- SAFETY LOCK: change the single word NO to YES right below, on the line
-- that starts with "confirm text". Left as NO, this script stops at once
-- and changes nothing.
--
-- DATE LOCK: this script refuses to run on or after January 2, 2027
-- (America/New York time), checked before anything else. No setting in
-- this file changes that.
--
-- Everything happens in one transaction. If any step fails, nothing at all
-- is removed.
--
-- KEPT ON PURPOSE: posts by the admin account that are pinned right now,
-- announcements, the admin's own phone registered for notifications, the
-- switchover list, and the size guide signups. Uploaded files in Storage
-- are left alone too; with their rows gone, the app never shows them.
-- ============================================================================

begin;

do $$
declare
  confirm text := 'NO'; -- change this one word to 'YES' to actually run this script
  v_admins integer;
  v_run timestamptz := clock_timestamp();
  v_copied bigint;
  v_removed bigint;
  v_left bigint;
  v_key text;
  v_accounts text := 'not in (select id from public.profiles where is_admin)';
  r record;
begin
  if (now() at time zone 'America/New_York') >= timestamp '2027-01-02 00:00:00' then
    raise exception 'Launch wipe is locked. It can never run on or after January 2, 2027.';
  end if;

  if confirm is distinct from 'YES' then
    raise exception 'Safety lock is on. Change NO to YES near the top of the script to run it. Nothing was changed.';
  end if;

  -- Holds sign ups until this is done, so no account can slip in halfway.
  lock table public.profiles in share row exclusive mode;

  select count(*) into v_admins from public.profiles where is_admin;
  if v_admins = 0 then
    raise exception 'No admin account would remain. Nothing was changed.';
  end if;

  if not exists (
    select 1
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.is_admin and lower(u.email) = 'docsfitnessnj@gmail.com'
  ) then
    raise exception 'docsfitnessnj@gmail.com is not an admin account. Nothing was changed.';
  end if;

  if exists (select 1 from public.announcements where created_by not in (select id from public.profiles where is_admin)) then
    raise exception 'An announcement was made by an account that is not an admin, so that account cannot be removed. Nothing was changed.';
  end if;

  -- Row level security is switched on for every backup table, so nobody
  -- can read one through the app. It never limits the owner, which is who
  -- runs this.
  create schema if not exists launch_wipe_backup;

  create table if not exists launch_wipe_backup.report (
    run_at timestamptz not null,
    step serial,
    table_name text not null,
    removed bigint not null,
    kept bigint not null
  );
  alter table launch_wipe_backup.report enable row level security;

  create table if not exists launch_wipe_backup.fk_adjustments (
    table_name text not null,
    column_name text not null,
    row_id uuid not null,
    old_value uuid,
    primary key (table_name, column_name, row_id)
  );
  alter table launch_wipe_backup.fk_adjustments enable row level security;

  -- Two links on content rows point at accounts that are about to go. The
  -- content stays, so only the link is cleared, and remembered here first.
  insert into launch_wipe_backup.fk_adjustments
    select 'scheduled_weeks', 'created_by', id, created_by
    from public.scheduled_weeks
    where created_by not in (select id from public.profiles where is_admin)
    union all
    select 'switchover_list', 'linked_user_id', id, linked_user_id
    from public.switchover_list
    where linked_user_id not in (select id from public.profiles where is_admin)
  on conflict (table_name, column_name, row_id) do update set old_value = excluded.old_value;

  update public.scheduled_weeks set created_by = null
    where created_by not in (select id from public.profiles where is_admin);
  update public.switchover_list set linked_user_id = null
    where linked_user_id not in (select id from public.profiles where is_admin);

  -- One line per table: its name, and which of its rows go. Children come
  -- before parents. The three account tables come last: removing the row
  -- in auth.users takes its profile and sign in details with it.
  --
  -- This is the same list, word for word, as in launch_wipe_preview.sql.
  -- Change both together.
  for r in
    select 'public' as s, p.table_name as t, p.rule, true as erase, row_number() over () as n
    from (
      values
        -- activity: removed for every account, the admin account too
        ('community_comment_reactions', 'true'),
        ('community_reactions', 'true'),
        ('community_comments', 'true'),
        ('community_posts', 'not (pinned and author_id in (select id from public.profiles where is_admin))'),
        ('stories', 'true'),
        ('group_chat_cheers', 'true'),
        ('group_chat_messages', 'true'),
        ('group_chat_reads', 'true'),
        ('doc_message_cheers', 'true'),
        ('doc_messages', 'true'),
        ('doc_threads', 'true'),
        ('class_bookings', 'true'),
        ('class_waitlist', 'true'),
        ('class_packs', 'true'),
        ('in_person_purchases', 'true'),
        ('subscriptions', 'true'),
        ('founding_fifty_members', 'true'),
        ('wod_completions', 'true'),
        ('deck_completions', 'true'),
        ('deck_browse_order', 'true'),
        ('challenge_entries', 'true'),
        ('badge_grants', 'true'),
        ('badge_celebrations', 'true'),
        ('notifications', 'true'),
        ('push_outbox', 'true'),
        ('push_test_broadcast_dedup', 'true'),
        ('stripe_events', 'true'),
        -- setup: removed only for the accounts that go away
        ('push_subscriptions', 'user_id not in (select id from public.profiles where is_admin)'),
        ('announcement_dismissals', 'user_id not in (select id from public.profiles where is_admin)')
    ) as p (table_name, rule)
    union all select 'public', 'profiles', 'not is_admin', false, 1001
    union all select 'auth', 'identities', 'user_id ' || v_accounts, false, 1002
    union all select 'auth', 'users', 'id ' || v_accounts, true, 1003
    order by 5
  loop
    if r.s = 'public' then
      execute format('lock table public.%I in share row exclusive mode', r.t);
    end if;

    -- Generated columns (auth.users has one, confirmed_at) and identity
    -- columns become plain columns here, or the copy below would fail
    -- trying to write into them. Indexes are left out, so a backup can
    -- never refuse a row.
    execute format(
      'create table if not exists launch_wipe_backup.%I (like %I.%I including all excluding generated excluding identity excluding indexes)',
      r.t, r.s, r.t
    );
    execute format('alter table launch_wipe_backup.%I enable row level security', r.t);

    -- If this script runs again after a restore, the newest copy of a row
    -- replaces the older one.
    select string_agg(quote_ident(a.attname), ', ') into v_key
    from pg_index i
    join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
    where i.indisprimary and i.indrelid = format('%I.%I', r.s, r.t)::regclass;

    execute format(
      'delete from launch_wipe_backup.%I where (%s) in (select %s from %I.%I where %s)',
      r.t, v_key, v_key, r.s, r.t, r.rule
    );

    execute format('insert into launch_wipe_backup.%I select * from %I.%I where %s', r.t, r.s, r.t, r.rule);
    get diagnostics v_copied = row_count;

    if r.erase then
      execute format('delete from %I.%I where %s', r.s, r.t, r.rule);
      get diagnostics v_removed = row_count;
      if v_removed <> v_copied then
        raise exception 'The backup of % did not match what was removed. Nothing was changed.', r.t;
      end if;
    end if;

    execute format('select count(*) from %I.%I', r.s, r.t) into v_left;
    insert into launch_wipe_backup.report (run_at, table_name, removed, kept)
      values (v_run, r.s || '.' || r.t, v_copied, v_left);
  end loop;

  update launch_wipe_backup.report
    set kept = (select count(*) from public.profiles)
    where run_at = v_run and table_name = 'public.profiles';
  update launch_wipe_backup.report
    set kept = (select count(*) from auth.identities)
    where run_at = v_run and table_name = 'auth.identities';

  if (select count(*) from public.profiles where is_admin) <> v_admins
    or exists (select 1 from public.profiles where not is_admin)
    or exists (select 1 from auth.identities where user_id not in (select id from public.profiles))
  then
    raise exception 'The accounts left at the end were not the ones expected. Nothing was changed.';
  end if;
end $$;

commit;

-- ============================================================================
-- Final report. "removed" should match the preview, table by table.
-- ============================================================================
select table_name, removed, kept
from launch_wipe_backup.report
where run_at = (select max(run_at) from launch_wipe_backup.report)
order by step;

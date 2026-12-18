-- ============================================================================
-- CLEAN SLATE: RESTORE
-- ============================================================================
-- Puts back every account and every row that clean_slate_delete.sql ever
-- removed, reading everything straight from the clean_slate_backup schema
-- that script creates. Doc should never need this, but it is here as a
-- safety net in case he ever does.
--
-- Safe to run even if clean_slate_delete.sql was never run at all, or was
-- only run with the safety lock left on. In either case this script finds
-- nothing to restore, says so plainly, and changes nothing.
--
-- DATE LOCK: this script also refuses to run at all on or after December
-- 21, 2026 (America/New York time), checked before anything else. This
-- cannot be changed or bypassed by editing any setting in this file.
--
-- Every insert below only ever names the columns the real target table
-- (auth.users, public.profiles, and everything else) actually accepts a
-- written value for, built fresh from information_schema.columns where
-- is_generated = 'NEVER'. The real Supabase auth.users table has one
-- column, confirmed_at, whose real value is computed by Postgres itself
-- and can never be written by hand; naming only the writable columns here
-- means restoring that row, or any future row with a column like it,
-- never tries to write into it, and the real computed value is simply
-- recomputed fresh from whatever was restored, exactly as it would be for
-- a brand new row.
-- ============================================================================

begin;

do $$
declare
  v_has_backup boolean;
  v_restored_users integer;
  v_cols text;
  v_restore_plan text[][];
  v_schema text;
  v_table text;
  v_conflict text;
  v_i integer;
begin
  if (now() at time zone 'America/New_York') >= timestamp '2026-12-21 00:00:00' then
    raise exception 'Clean slate is locked. It can never run on or after December 21, 2026.';
  end if;

  v_has_backup := to_regclass('clean_slate_backup.users') is not null;

  if v_has_backup then
    select count(*) into v_restored_users from clean_slate_backup.users;
    v_has_backup := v_restored_users > 0;
  end if;

  if not v_has_backup then
    raise notice 'Nothing to restore. No clean slate backup was found.';
    return;
  end if;

  -- auth.users first, so every later row that points at an account has
  -- something real to point at. Only the columns that are not generated
  -- are named, so the real confirmed_at column (or any other generated
  -- column a future Supabase version adds) is never written to directly.
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
    into v_cols
    from information_schema.columns
    where table_schema = 'auth'
      and table_name = 'users'
      and is_generated = 'NEVER';

  execute format(
    'insert into auth.users (%s) select %s from clean_slate_backup.users on conflict (id) do nothing',
    v_cols, v_cols
  );

  -- profiles: a fresh account automatically gets a blank profile row the
  -- moment its auth.users row is restored above, so this removes that
  -- blank row first and puts the real, full one back in its place. The
  -- delete then insert shape (never an update) is deliberate: this table
  -- carries admin only column guards that only ever fire on UPDATE, and
  -- at least one of them would otherwise silently wipe a real value back
  -- to its default the moment auth.uid() reads null, which it always does
  -- in a SQL editor session. Inserting a brand new row never triggers
  -- those guards at all.
  delete from public.profiles
    where id in (select id from clean_slate_backup.profiles);

  select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
    into v_cols
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and is_generated = 'NEVER';

  execute format(
    'insert into public.profiles (%s) select %s from clean_slate_backup.profiles',
    v_cols, v_cols
  );

  -- the two columns that were cleared to keep the delete script from
  -- hitting a foreign key error, put back to what they were.
  update public.badge_grants bg
    set granted_by = fk.old_value
    from clean_slate_backup.fk_adjustments fk
    where fk.table_name = 'badge_grants'
      and fk.column_name = 'granted_by'
      and fk.row_id = bg.id;

  update public.scheduled_weeks sw
    set created_by = fk.old_value
    from clean_slate_backup.fk_adjustments fk
    where fk.table_name = 'scheduled_weeks'
      and fk.column_name = 'created_by'
      and fk.row_id = sw.id;

  -- everything else, parents before children. Built as a loop over one
  -- plain list (table name, the real conflict target column(s)) rather
  -- than 27 separate statements, since every one of them needs the exact
  -- same information_schema driven, generated column safe treatment. None
  -- of these 27 tables have a generated or identity column today, but
  -- building the column list fresh here, the same way auth.users and
  -- profiles already do above, means a future column like that could
  -- never break this script either.
  v_restore_plan := array[
    array['public', 'community_posts', 'id'],
    array['public', 'community_comments', 'id'],
    array['public', 'community_reactions', 'id'],
    array['public', 'community_comment_reactions', 'id'],
    array['public', 'stories', 'id'],
    array['public', 'group_chat_messages', 'id'],
    array['public', 'group_chat_cheers', 'id'],
    array['public', 'group_chat_reads', 'member_id'],
    array['public', 'doc_threads', 'member_id'],
    array['public', 'doc_messages', 'id'],
    array['public', 'class_bookings', 'id'],
    array['public', 'class_waitlist', 'id'],
    array['public', 'class_packs', 'id'],
    array['public', 'in_person_purchases', 'id'],
    array['public', 'subscriptions', 'user_id'],
    array['public', 'founding_fifty_members', 'id'],
    array['public', 'wod_completions', 'id'],
    array['public', 'deck_completions', 'id'],
    array['public', 'deck_browse_order', 'user_id'],
    array['public', 'challenge_entries', 'id'],
    array['public', 'badge_grants', 'id'],
    array['public', 'push_subscriptions', 'id'],
    array['public', 'announcement_dismissals', 'announcement_id, user_id'],
    -- these two use their real (user_id, dedupe_key) constraint, not the
    -- surrogate id. Restoring an earlier table above (a comment, a class
    -- booking) can fire the app's own live notification triggers again,
    -- which recreate an equivalent row with a fresh id but the same
    -- dedupe_key; matching on id alone would miss that and fail here.
    array['public', 'notifications', 'user_id, dedupe_key'],
    array['public', 'push_outbox', 'user_id, dedupe_key'],
    array['public', 'push_test_broadcast_dedup', 'type, dedupe_key'],
    array['public', 'stripe_events', 'id']
  ];

  for v_i in 1 .. array_length(v_restore_plan, 1) loop
    v_schema := v_restore_plan[v_i][1];
    v_table := v_restore_plan[v_i][2];
    v_conflict := v_restore_plan[v_i][3];

    select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
      into v_cols
      from information_schema.columns
      where table_schema = v_schema
        and table_name = v_table
        and is_generated = 'NEVER';

    execute format(
      'insert into %I.%I (%s) select %s from clean_slate_backup.%I on conflict (%s) do nothing',
      v_schema, v_table, v_cols, v_cols, v_table, v_conflict
    );
  end loop;

  raise notice 'Restore finished. % account(s) restored from the backup.', v_restored_users;
end $$;

commit;

-- ============================================================================
-- Run clean_slate_preview.sql again after this to see that everyone and
-- everything is back.
-- ============================================================================

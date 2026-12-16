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
-- DATE LOCK: this script also refuses to run at all on or after January 1,
-- 2027 (America/New York time), checked before anything else. This cannot
-- be changed or bypassed by editing any setting in this file.
-- ============================================================================

begin;

do $$
declare
  v_has_backup boolean;
  v_restored_users integer;
begin
  if (now() at time zone 'America/New_York') >= timestamp '2027-01-01 00:00:00' then
    raise exception 'Clean slate is locked after launch. It can never run on or after January 1, 2027.';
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
  -- something real to point at.
  insert into auth.users
    select * from clean_slate_backup.users
    on conflict (id) do nothing;

  -- profiles: a fresh account automatically gets a blank profile row the
  -- moment its auth.users row is restored above, so this removes that
  -- blank row first and puts the real, full one back in its place.
  delete from public.profiles
    where id in (select id from clean_slate_backup.profiles);
  insert into public.profiles
    select * from clean_slate_backup.profiles;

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

  -- everything else, parents before children.
  insert into public.community_posts select * from clean_slate_backup.community_posts on conflict (id) do nothing;
  insert into public.community_comments select * from clean_slate_backup.community_comments on conflict (id) do nothing;
  insert into public.community_reactions select * from clean_slate_backup.community_reactions on conflict (id) do nothing;
  insert into public.community_comment_reactions select * from clean_slate_backup.community_comment_reactions on conflict (id) do nothing;
  insert into public.stories select * from clean_slate_backup.stories on conflict (id) do nothing;
  insert into public.group_chat_messages select * from clean_slate_backup.group_chat_messages on conflict (id) do nothing;
  insert into public.group_chat_cheers select * from clean_slate_backup.group_chat_cheers on conflict (id) do nothing;
  insert into public.group_chat_reads select * from clean_slate_backup.group_chat_reads on conflict (member_id) do nothing;
  insert into public.doc_threads select * from clean_slate_backup.doc_threads on conflict (member_id) do nothing;
  insert into public.doc_messages select * from clean_slate_backup.doc_messages on conflict (id) do nothing;
  insert into public.class_bookings select * from clean_slate_backup.class_bookings on conflict (id) do nothing;
  insert into public.class_waitlist select * from clean_slate_backup.class_waitlist on conflict (id) do nothing;
  insert into public.class_packs select * from clean_slate_backup.class_packs on conflict (id) do nothing;
  insert into public.in_person_purchases select * from clean_slate_backup.in_person_purchases on conflict (id) do nothing;
  insert into public.subscriptions select * from clean_slate_backup.subscriptions on conflict (user_id) do nothing;
  insert into public.founding_fifty_members select * from clean_slate_backup.founding_fifty_members on conflict (id) do nothing;
  insert into public.wod_completions select * from clean_slate_backup.wod_completions on conflict (id) do nothing;
  insert into public.deck_completions select * from clean_slate_backup.deck_completions on conflict (id) do nothing;
  insert into public.deck_browse_order select * from clean_slate_backup.deck_browse_order on conflict (user_id) do nothing;
  insert into public.challenge_entries select * from clean_slate_backup.challenge_entries on conflict (id) do nothing;
  insert into public.badge_grants select * from clean_slate_backup.badge_grants on conflict (id) do nothing;
  insert into public.push_subscriptions select * from clean_slate_backup.push_subscriptions on conflict (id) do nothing;
  insert into public.announcement_dismissals select * from clean_slate_backup.announcement_dismissals on conflict (announcement_id, user_id) do nothing;
  -- these two use their real (user_id, dedupe_key) constraint, not the
  -- surrogate id. Restoring an earlier table above (a comment, a class
  -- booking) can fire the app's own live notification triggers again,
  -- which recreate an equivalent row with a fresh id but the same
  -- dedupe_key, matching on id alone would miss that and fail here.
  insert into public.notifications select * from clean_slate_backup.notifications on conflict (user_id, dedupe_key) do nothing;
  insert into public.push_outbox select * from clean_slate_backup.push_outbox on conflict (user_id, dedupe_key) do nothing;
  insert into public.push_test_broadcast_dedup select * from clean_slate_backup.push_test_broadcast_dedup on conflict (type, dedupe_key) do nothing;
  insert into public.stripe_events select * from clean_slate_backup.stripe_events on conflict (id) do nothing;

  raise notice 'Restore finished. % account(s) restored from the backup.', v_restored_users;
end $$;

commit;

-- ============================================================================
-- Run clean_slate_preview.sql again after this to see that everyone and
-- everything is back.
-- ============================================================================

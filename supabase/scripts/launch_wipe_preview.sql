-- ============================================================================
-- LAUNCH WIPE: PREVIEW
-- ============================================================================
-- Read only. Changes nothing in the database at all. Paste this whole file
-- into the Supabase SQL editor and run it before launch_wipe_delete.sql, to
-- see exactly what that script would remove and what it would keep.
--
-- The result is one table, in this order:
--   1. Checks. Every one should say OK.
--   2. Counts, table by table: removed and kept.
--   3. Pinned posts by the admin account. These are kept. To have one
--      removed, unpin it in the app first, then run this preview again.
--   4. Things to know before deleting.
--   5. Every account that will be removed.
--
-- The list of tables and rules below is the same list, word for word, as
-- the one in launch_wipe_delete.sql. Change both together.
-- ============================================================================

-- launch_wipe_restore.sql needs to switch triggers off while it works, so
-- nobody gets an email or a notification from a restore. This only tests
-- that the switch is allowed here, and turns it straight back.
do $$
begin
  begin
    set local session_replication_role = replica;
    set local session_replication_role = origin;
    perform set_config('launch_wipe.restore_check', 'OK', false);
  exception when others then
    perform set_config('launch_wipe.restore_check', 'STOP. Restore would not work here: ' || sqlerrm, false);
  end;
end $$;

with plan (table_name, rule) as (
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
    ('announcement_dismissals', 'user_id not in (select id from public.profiles where is_admin)'),
    -- content and setup: never touched
    ('announcements', 'false'),
    ('challenges', 'false'),
    ('scheduled_weeks', 'false'),
    ('scheduled_wods', 'false'),
    ('scheduled_cows', 'false'),
    ('class_templates', 'false'),
    ('class_sessions', 'false'),
    ('class_booking_settings', 'false'),
    ('email_settings', 'false'),
    ('push_settings', 'false'),
    ('group_chat_settings', 'false'),
    ('founding_fifty_settings', 'false'),
    ('switchover_list', 'false'),
    ('lead_magnet_signups', 'false'),
    ('profiles', 'not is_admin')
),
counts as (
  select
    table_name,
    (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I where %s', table_name, rule), false, true, '')))[1]::text::bigint as removed,
    (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', table_name), false, true, '')))[1]::text::bigint as total
  from plan
),
lines (part, section, item, will_be_removed, will_be_kept) as (
  select 1, 'CHECK', 'Date lock: ' || case
    when (now() at time zone 'America/New_York') < timestamp '2027-01-02 00:00:00' then 'OK, the delete script can run until January 2, 2027'
    else 'STOP, the delete script is locked now' end, null::bigint, null::bigint
  union all
  select 1, 'CHECK', 'Admin account docsfitnessnj@gmail.com: ' || case
    when exists (select 1 from public.profiles p join auth.users u on u.id = p.id where p.is_admin and lower(u.email) = 'docsfitnessnj@gmail.com') then 'OK'
    else 'STOP, it is not an admin, so the delete script will refuse to run' end, null, null
  union all
  select 1, 'CHECK', 'Restore can run if needed: ' || current_setting('launch_wipe.restore_check', true), null, null
  union all
  select 1, 'CHECK', 'Admin account that stays: ' || u.email, null, null
  from public.profiles p join auth.users u on u.id = p.id where p.is_admin
  union all
  select 2, 'COUNT', table_name, removed, total - removed from counts
  union all
  select 2, 'COUNT', 'accounts (auth.users)',
    count(*) filter (where id not in (select id from public.profiles where is_admin)),
    count(*) filter (where id in (select id from public.profiles where is_admin))
  from auth.users
  union all
  select 2, 'COUNT', 'account sign in details (auth.identities)',
    count(*) filter (where user_id not in (select id from public.profiles where is_admin)),
    count(*) filter (where user_id in (select id from public.profiles where is_admin))
  from auth.identities
  union all
  select 3, 'PINNED POST KEPT', left(regexp_replace(coalesce(nullif(title, ''), nullif(body, ''), workout_title, '(no words)'), '\s+', ' ', 'g'), 80), null, 1
  from public.community_posts
  where pinned and author_id in (select id from public.profiles where is_admin)
  union all
  select 4, 'KNOW THIS', 'Removed accounts with a live plan in Stripe. Deleting them here does not cancel Stripe.', count(*), null
  from public.subscriptions
  where status in ('active', 'trialing', 'past_due')
  union all
  select 4, 'KNOW THIS', 'Switchover rows already marked done for an account that is being removed. They stay done.', null, count(*)
  from public.switchover_list
  where done and linked_user_id not in (select id from public.profiles where is_admin)
  union all
  select 5, 'ACCOUNT REMOVED', coalesce(nullif(p.display_name, ''), '(no name)') || ', ' || coalesce(u.email, '(no email)')
    || coalesce(', plan ' || s.plan || ' ' || s.status, ''), 1, null
  from auth.users u
  left join public.profiles p on p.id = u.id
  left join public.subscriptions s on s.user_id = u.id
  where u.id not in (select id from public.profiles where is_admin)
)
select section, item, will_be_removed, will_be_kept
from lines
order by part, item
limit 5000;

-- ============================================================================
-- CLEAN SLATE: DELETE
-- ============================================================================
-- Removes every non admin account and everything that account owns or
-- created, so the app starts clean for launch. This is a one time script
-- Doc runs by hand in the Supabase SQL editor. It is not app code and it is
-- not a migration.
--
-- Before running this, run clean_slate_preview.sql first and read what it
-- shows. This script backs up every row it is about to remove into a
-- separate schema named clean_slate_backup before deleting anything, so
-- clean_slate_restore.sql can always put it all back if that is ever needed.
--
-- SAFETY LOCK: change the single word NO to YES right below, on the line
-- that starts with "confirm text". If it is left as NO, this script stops
-- immediately and changes nothing at all.
--
-- DATE LOCK: this script also refuses to run at all on or after December
-- 21, 2026 (America/New York time), checked before the safety lock above
-- and before anything else. This cannot be changed or bypassed by editing
-- any setting in this file.
-- ============================================================================

begin;

do $$
declare
  confirm text := 'NO'; -- change this one word to 'YES' to actually run this script
  v_admin_count integer;
  v_hard_check_ok boolean;
begin
  if (now() at time zone 'America/New_York') >= timestamp '2026-12-21 00:00:00' then
    raise exception 'Clean slate is locked. It can never run on or after December 21, 2026.';
  end if;

  if confirm is distinct from 'YES' then
    raise exception 'Safety lock is on. Change NO to YES on line 1 to run.';
  end if;

  select count(*) into v_admin_count
  from public.profiles
  where is_admin = true;

  if v_admin_count = 0 then
    raise exception 'No admin account was found. Nothing was changed.';
  end if;

  select exists (
    select 1
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.is_admin = true
      and lower(u.email) = lower('docsfitnessnj@gmail.com')
  ) into v_hard_check_ok;

  if not v_hard_check_ok then
    raise exception 'The expected admin email was not found among the admin accounts. Nothing was changed.';
  end if;

  raise notice 'Admin check passed. % admin account(s) found, docsfitnessnj@gmail.com confirmed among them. Continuing.', v_admin_count;
end $$;

-- ============================================================================
-- The backup schema. Nothing in here is ever overwritten by a second run
-- (every insert below uses ON CONFLICT DO NOTHING against the source
-- table's own real primary key, copied in by LIKE ... INCLUDING ALL), so
-- running this whole script a second time backs up nothing further and
-- deletes nothing further either.
--
-- Every backup table is created with EXCLUDING GENERATED EXCLUDING
-- IDENTITY. A source table can have a column whose real value is computed
-- by Postgres itself and can never be written by hand (the real Supabase
-- auth.users table has exactly one of these, confirmed_at). LIKE ...
-- INCLUDING ALL alone would copy that column into the backup table as a
-- still generated column too, and the very next line, which copies the
-- real rows in with an explicit value for every column, would then fail
-- trying to write into it. Excluding generated and identity columns from
-- the backup table's own definition turns each one into a plain column
-- holding the real stored value, so the backup copy always succeeds, and
-- every real value, generated or not, is kept.
--
-- Every backup table also gets row level security enabled right after it
-- is created. Supabase's SQL editor offers a "Run and enable RLS" option
-- that can add its own enable statements on any new table a script
-- creates; enabling it here too makes this script behave the same way
-- either way Doc runs it. Row level security never restricts the owner of
-- a table (the role that created it), which every statement below already
-- is, so this is a safe, harmless addition, not a behavior change.
-- ============================================================================

create schema if not exists clean_slate_backup;

-- ============================================================================
-- Storage files (uploaded photos, videos, avatars) are deliberately left
-- untouched by this script. They live in storage.objects, a table this app
-- never defines itself, only configures. Once the row that pointed at a
-- file is gone, the app never shows that file again; the bytes themselves
-- are just unreferenced and harmless, and Doc can clear them later by hand
-- from the Supabase dashboard if he ever wants to.
-- ============================================================================

-- 1. community_comment_reactions
create table if not exists clean_slate_backup.community_comment_reactions (like public.community_comment_reactions including all excluding generated excluding identity);
alter table clean_slate_backup.community_comment_reactions enable row level security;
insert into clean_slate_backup.community_comment_reactions
  select * from public.community_comment_reactions
  where author_id in (select id from public.profiles where is_admin = false)
  on conflict do nothing;
delete from public.community_comment_reactions
  where author_id in (select id from public.profiles where is_admin = false);

-- 2. community_reactions
create table if not exists clean_slate_backup.community_reactions (like public.community_reactions including all excluding generated excluding identity);
alter table clean_slate_backup.community_reactions enable row level security;
insert into clean_slate_backup.community_reactions
  select * from public.community_reactions
  where author_id in (select id from public.profiles where is_admin = false)
  on conflict do nothing;
delete from public.community_reactions
  where author_id in (select id from public.profiles where is_admin = false);

-- 3. community_comments (also removes any reply a non admin left on Doc's own posts)
create table if not exists clean_slate_backup.community_comments (like public.community_comments including all excluding generated excluding identity);
alter table clean_slate_backup.community_comments enable row level security;
insert into clean_slate_backup.community_comments
  select * from public.community_comments
  where author_id in (select id from public.profiles where is_admin = false)
  on conflict do nothing;
delete from public.community_comments
  where author_id in (select id from public.profiles where is_admin = false);

-- 4. community_posts (Doc's own posts are never touched here)
create table if not exists clean_slate_backup.community_posts (like public.community_posts including all excluding generated excluding identity);
alter table clean_slate_backup.community_posts enable row level security;
insert into clean_slate_backup.community_posts
  select * from public.community_posts
  where author_id in (select id from public.profiles where is_admin = false)
  on conflict do nothing;
delete from public.community_posts
  where author_id in (select id from public.profiles where is_admin = false);

-- 5. stories (Doc's own Daily Stories are never touched here)
create table if not exists clean_slate_backup.stories (like public.stories including all excluding generated excluding identity);
alter table clean_slate_backup.stories enable row level security;
insert into clean_slate_backup.stories
  select * from public.stories
  where created_by in (select id from public.profiles where is_admin = false)
  on conflict do nothing;
delete from public.stories
  where created_by in (select id from public.profiles where is_admin = false);

-- 6. group_chat_cheers
create table if not exists clean_slate_backup.group_chat_cheers (like public.group_chat_cheers including all excluding generated excluding identity);
alter table clean_slate_backup.group_chat_cheers enable row level security;
insert into clean_slate_backup.group_chat_cheers
  select * from public.group_chat_cheers
  where member_id in (select id from public.profiles where is_admin = false)
  on conflict do nothing;
delete from public.group_chat_cheers
  where member_id in (select id from public.profiles where is_admin = false);

-- 7. group_chat_messages (Doc's own messages are never touched here)
create table if not exists clean_slate_backup.group_chat_messages (like public.group_chat_messages including all excluding generated excluding identity);
alter table clean_slate_backup.group_chat_messages enable row level security;
insert into clean_slate_backup.group_chat_messages
  select * from public.group_chat_messages
  where sender_id in (select id from public.profiles where is_admin = false)
  on conflict do nothing;
delete from public.group_chat_messages
  where sender_id in (select id from public.profiles where is_admin = false);

-- 8. group_chat_reads
create table if not exists clean_slate_backup.group_chat_reads (like public.group_chat_reads including all excluding generated excluding identity);
alter table clean_slate_backup.group_chat_reads enable row level security;
insert into clean_slate_backup.group_chat_reads
  select * from public.group_chat_reads
  where member_id in (select id from public.profiles where is_admin = false)
  on conflict do nothing;
delete from public.group_chat_reads
  where member_id in (select id from public.profiles where is_admin = false);

-- 9. doc_messages (every Message Doc message on a non admin's own thread, both sides of it)
create table if not exists clean_slate_backup.doc_messages (like public.doc_messages including all excluding generated excluding identity);
alter table clean_slate_backup.doc_messages enable row level security;
insert into clean_slate_backup.doc_messages
  select * from public.doc_messages
  where member_id in (select id from public.profiles where is_admin = false)
  on conflict do nothing;
delete from public.doc_messages
  where member_id in (select id from public.profiles where is_admin = false);

-- 10. doc_threads
create table if not exists clean_slate_backup.doc_threads (like public.doc_threads including all excluding generated excluding identity);
alter table clean_slate_backup.doc_threads enable row level security;
insert into clean_slate_backup.doc_threads
  select * from public.doc_threads
  where member_id in (select id from public.profiles where is_admin = false)
  on conflict do nothing;
delete from public.doc_threads
  where member_id in (select id from public.profiles where is_admin = false);

-- 11. class_bookings
create table if not exists clean_slate_backup.class_bookings (like public.class_bookings including all excluding generated excluding identity);
alter table clean_slate_backup.class_bookings enable row level security;
insert into clean_slate_backup.class_bookings
  select * from public.class_bookings
  where user_id in (select id from public.profiles where is_admin = false)
  on conflict do nothing;
delete from public.class_bookings
  where user_id in (select id from public.profiles where is_admin = false);

-- 12. class_waitlist
create table if not exists clean_slate_backup.class_waitlist (like public.class_waitlist including all excluding generated excluding identity);
alter table clean_slate_backup.class_waitlist enable row level security;
insert into clean_slate_backup.class_waitlist
  select * from public.class_waitlist
  where user_id in (select id from public.profiles where is_admin = false)
  on conflict do nothing;
delete from public.class_waitlist
  where user_id in (select id from public.profiles where is_admin = false);

-- 13. class_packs
create table if not exists clean_slate_backup.class_packs (like public.class_packs including all excluding generated excluding identity);
alter table clean_slate_backup.class_packs enable row level security;
insert into clean_slate_backup.class_packs
  select * from public.class_packs
  where user_id in (select id from public.profiles where is_admin = false)
  on conflict do nothing;
delete from public.class_packs
  where user_id in (select id from public.profiles where is_admin = false);

-- 14. in_person_purchases
create table if not exists clean_slate_backup.in_person_purchases (like public.in_person_purchases including all excluding generated excluding identity);
alter table clean_slate_backup.in_person_purchases enable row level security;
insert into clean_slate_backup.in_person_purchases
  select * from public.in_person_purchases
  where user_id in (select id from public.profiles where is_admin = false)
  on conflict do nothing;
delete from public.in_person_purchases
  where user_id in (select id from public.profiles where is_admin = false);

-- 15. subscriptions
create table if not exists clean_slate_backup.subscriptions (like public.subscriptions including all excluding generated excluding identity);
alter table clean_slate_backup.subscriptions enable row level security;
insert into clean_slate_backup.subscriptions
  select * from public.subscriptions
  where user_id in (select id from public.profiles where is_admin = false)
  on conflict do nothing;
delete from public.subscriptions
  where user_id in (select id from public.profiles where is_admin = false);

-- 16. founding_fifty_members
create table if not exists clean_slate_backup.founding_fifty_members (like public.founding_fifty_members including all excluding generated excluding identity);
alter table clean_slate_backup.founding_fifty_members enable row level security;
insert into clean_slate_backup.founding_fifty_members
  select * from public.founding_fifty_members
  where id in (select id from public.profiles where is_admin = false)
  on conflict do nothing;
delete from public.founding_fifty_members
  where id in (select id from public.profiles where is_admin = false);

-- 17. wod_completions (Doc's own completions are never touched here)
create table if not exists clean_slate_backup.wod_completions (like public.wod_completions including all excluding generated excluding identity);
alter table clean_slate_backup.wod_completions enable row level security;
insert into clean_slate_backup.wod_completions
  select * from public.wod_completions
  where user_id in (select id from public.profiles where is_admin = false)
  on conflict do nothing;
delete from public.wod_completions
  where user_id in (select id from public.profiles where is_admin = false);

-- 18. deck_completions (Doc's own completions are never touched here)
create table if not exists clean_slate_backup.deck_completions (like public.deck_completions including all excluding generated excluding identity);
alter table clean_slate_backup.deck_completions enable row level security;
insert into clean_slate_backup.deck_completions
  select * from public.deck_completions
  where user_id in (select id from public.profiles where is_admin = false)
  on conflict do nothing;
delete from public.deck_completions
  where user_id in (select id from public.profiles where is_admin = false);

-- 19. deck_browse_order
create table if not exists clean_slate_backup.deck_browse_order (like public.deck_browse_order including all excluding generated excluding identity);
alter table clean_slate_backup.deck_browse_order enable row level security;
insert into clean_slate_backup.deck_browse_order
  select * from public.deck_browse_order
  where user_id in (select id from public.profiles where is_admin = false)
  on conflict do nothing;
delete from public.deck_browse_order
  where user_id in (select id from public.profiles where is_admin = false);

-- 20. challenge_entries
create table if not exists clean_slate_backup.challenge_entries (like public.challenge_entries including all excluding generated excluding identity);
alter table clean_slate_backup.challenge_entries enable row level security;
insert into clean_slate_backup.challenge_entries
  select * from public.challenge_entries
  where user_id in (select id from public.profiles where is_admin = false)
  on conflict do nothing;
delete from public.challenge_entries
  where user_id in (select id from public.profiles where is_admin = false);

-- 21. badge_grants (Doc's own badges are never touched here)
create table if not exists clean_slate_backup.badge_grants (like public.badge_grants including all excluding generated excluding identity);
alter table clean_slate_backup.badge_grants enable row level security;
insert into clean_slate_backup.badge_grants
  select * from public.badge_grants
  where user_id in (select id from public.profiles where is_admin = false)
  on conflict do nothing;
delete from public.badge_grants
  where user_id in (select id from public.profiles where is_admin = false);

-- 22. push_subscriptions (Doc's own device stays registered)
create table if not exists clean_slate_backup.push_subscriptions (like public.push_subscriptions including all excluding generated excluding identity);
alter table clean_slate_backup.push_subscriptions enable row level security;
insert into clean_slate_backup.push_subscriptions
  select * from public.push_subscriptions
  where user_id in (select id from public.profiles where is_admin = false)
  on conflict do nothing;
delete from public.push_subscriptions
  where user_id in (select id from public.profiles where is_admin = false);

-- 23. announcement_dismissals
create table if not exists clean_slate_backup.announcement_dismissals (like public.announcement_dismissals including all excluding generated excluding identity);
alter table clean_slate_backup.announcement_dismissals enable row level security;
insert into clean_slate_backup.announcement_dismissals
  select * from public.announcement_dismissals
  where user_id in (select id from public.profiles where is_admin = false)
  on conflict do nothing;
delete from public.announcement_dismissals
  where user_id in (select id from public.profiles where is_admin = false);

-- 24. notifications (every row, test noise, including Doc's own)
create table if not exists clean_slate_backup.notifications (like public.notifications including all excluding generated excluding identity);
alter table clean_slate_backup.notifications enable row level security;
insert into clean_slate_backup.notifications
  select * from public.notifications
  on conflict do nothing;
delete from public.notifications;

-- 25. push_outbox (every row, test noise, including Doc's own)
create table if not exists clean_slate_backup.push_outbox (like public.push_outbox including all excluding generated excluding identity);
alter table clean_slate_backup.push_outbox enable row level security;
insert into clean_slate_backup.push_outbox
  select * from public.push_outbox
  on conflict do nothing;
delete from public.push_outbox;

-- 26. push_test_broadcast_dedup (every row, test noise)
create table if not exists clean_slate_backup.push_test_broadcast_dedup (like public.push_test_broadcast_dedup including all excluding generated excluding identity);
alter table clean_slate_backup.push_test_broadcast_dedup enable row level security;
insert into clean_slate_backup.push_test_broadcast_dedup
  select * from public.push_test_broadcast_dedup
  on conflict do nothing;
delete from public.push_test_broadcast_dedup;

-- 27. stripe_events (every row, test noise, including Doc's own)
create table if not exists clean_slate_backup.stripe_events (like public.stripe_events including all excluding generated excluding identity);
alter table clean_slate_backup.stripe_events enable row level security;
insert into clean_slate_backup.stripe_events
  select * from public.stripe_events
  on conflict do nothing;
delete from public.stripe_events;

-- ============================================================================
-- Two columns in the schema point at a profile with no automatic cleanup
-- of their own (badge_grants.granted_by, scheduled_weeks.created_by). Every
-- row that still exists at this point and might point at a non admin is
-- cleared here, so the final step below never hits a foreign key error.
-- A third column, announcements.created_by, needs no such step at all: it
-- cannot be blank, and only an admin can ever write it in the first place,
-- so it is left exactly as it is, on purpose.
-- ============================================================================

-- 28. badge_grants.granted_by
create table if not exists clean_slate_backup.fk_adjustments (
  table_name text not null,
  row_id uuid not null,
  column_name text not null,
  old_value uuid not null,
  primary key (table_name, row_id, column_name)
);
alter table clean_slate_backup.fk_adjustments enable row level security;
insert into clean_slate_backup.fk_adjustments (table_name, row_id, column_name, old_value)
  select 'badge_grants', id, 'granted_by', granted_by
  from public.badge_grants
  where granted_by in (select id from public.profiles where is_admin = false)
  on conflict do nothing;
update public.badge_grants
  set granted_by = null
  where granted_by in (select id from public.profiles where is_admin = false);

-- 29. scheduled_weeks.created_by
insert into clean_slate_backup.fk_adjustments (table_name, row_id, column_name, old_value)
  select 'scheduled_weeks', id, 'created_by', created_by
  from public.scheduled_weeks
  where created_by in (select id from public.profiles where is_admin = false)
  on conflict do nothing;
update public.scheduled_weeks
  set created_by = null
  where created_by in (select id from public.profiles where is_admin = false);

-- ============================================================================
-- profiles: backed up here, but never explicitly deleted. Deleting the
-- matching auth.users row right below removes it for us (profiles.id is
-- set up to cascade from auth.users.id), which is also the only way to
-- remove the real account, never the profiles row alone.
-- ============================================================================

-- 30. profiles
create table if not exists clean_slate_backup.profiles (like public.profiles including all excluding generated excluding identity);
alter table clean_slate_backup.profiles enable row level security;
insert into clean_slate_backup.profiles
  select * from public.profiles
  where is_admin = false
  on conflict do nothing;

-- 31. auth.users (the real account. Removing this cascades to profiles,
-- and to anything else still pointing at it, as a final safety net.)
create table if not exists clean_slate_backup.users (like auth.users including all excluding generated excluding identity);
alter table clean_slate_backup.users enable row level security;
insert into clean_slate_backup.users
  select * from auth.users
  where id in (select id from public.profiles where is_admin = false)
  on conflict do nothing;
delete from auth.users
  where id in (select id from public.profiles where is_admin = false);

commit;

-- ============================================================================
-- Final report. If the delete above worked, every "remaining" count below
-- should read 0, and the admin account should still be there.
-- ============================================================================

select
  'ADMIN ACCOUNT STILL PRESENT' as check_name,
  (select count(*) from public.profiles where is_admin = true)::text as value
union all
select 'community_comment_reactions remaining (non admin)', (select count(*) from public.community_comment_reactions where author_id in (select id from public.profiles where is_admin = false))::text
union all
select 'community_reactions remaining (non admin)', (select count(*) from public.community_reactions where author_id in (select id from public.profiles where is_admin = false))::text
union all
select 'community_comments remaining (non admin)', (select count(*) from public.community_comments where author_id in (select id from public.profiles where is_admin = false))::text
union all
select 'community_posts remaining (non admin)', (select count(*) from public.community_posts where author_id in (select id from public.profiles where is_admin = false))::text
union all
select 'stories remaining (non admin)', (select count(*) from public.stories where created_by in (select id from public.profiles where is_admin = false))::text
union all
select 'group_chat_cheers remaining (non admin)', (select count(*) from public.group_chat_cheers where member_id in (select id from public.profiles where is_admin = false))::text
union all
select 'group_chat_messages remaining (non admin)', (select count(*) from public.group_chat_messages where sender_id in (select id from public.profiles where is_admin = false))::text
union all
select 'group_chat_reads remaining (non admin)', (select count(*) from public.group_chat_reads where member_id in (select id from public.profiles where is_admin = false))::text
union all
select 'doc_messages remaining (non admin)', (select count(*) from public.doc_messages where member_id in (select id from public.profiles where is_admin = false))::text
union all
select 'doc_threads remaining (non admin)', (select count(*) from public.doc_threads where member_id in (select id from public.profiles where is_admin = false))::text
union all
select 'class_bookings remaining (non admin)', (select count(*) from public.class_bookings where user_id in (select id from public.profiles where is_admin = false))::text
union all
select 'class_waitlist remaining (non admin)', (select count(*) from public.class_waitlist where user_id in (select id from public.profiles where is_admin = false))::text
union all
select 'class_packs remaining (non admin)', (select count(*) from public.class_packs where user_id in (select id from public.profiles where is_admin = false))::text
union all
select 'in_person_purchases remaining (non admin)', (select count(*) from public.in_person_purchases where user_id in (select id from public.profiles where is_admin = false))::text
union all
select 'subscriptions remaining (non admin)', (select count(*) from public.subscriptions where user_id in (select id from public.profiles where is_admin = false))::text
union all
select 'founding_fifty_members remaining (non admin)', (select count(*) from public.founding_fifty_members where id in (select id from public.profiles where is_admin = false))::text
union all
select 'wod_completions remaining (non admin)', (select count(*) from public.wod_completions where user_id in (select id from public.profiles where is_admin = false))::text
union all
select 'deck_completions remaining (non admin)', (select count(*) from public.deck_completions where user_id in (select id from public.profiles where is_admin = false))::text
union all
select 'deck_browse_order remaining (non admin)', (select count(*) from public.deck_browse_order where user_id in (select id from public.profiles where is_admin = false))::text
union all
select 'challenge_entries remaining (non admin)', (select count(*) from public.challenge_entries where user_id in (select id from public.profiles where is_admin = false))::text
union all
select 'badge_grants remaining (non admin)', (select count(*) from public.badge_grants where user_id in (select id from public.profiles where is_admin = false))::text
union all
select 'push_subscriptions remaining (non admin)', (select count(*) from public.push_subscriptions where user_id in (select id from public.profiles where is_admin = false))::text
union all
select 'announcement_dismissals remaining (non admin)', (select count(*) from public.announcement_dismissals where user_id in (select id from public.profiles where is_admin = false))::text
union all
select 'notifications remaining (all)', (select count(*) from public.notifications)::text
union all
select 'push_outbox remaining (all)', (select count(*) from public.push_outbox)::text
union all
select 'push_test_broadcast_dedup remaining (all)', (select count(*) from public.push_test_broadcast_dedup)::text
union all
select 'stripe_events remaining (all)', (select count(*) from public.stripe_events)::text
union all
select 'profiles remaining (non admin)', (select count(*) from public.profiles where is_admin = false)::text
union all
select 'auth.users remaining (non admin)', (select count(*) from auth.users where id in (select id from public.profiles where is_admin = false))::text
union all
select 'backup rows: clean_slate_backup.users', (select count(*) from clean_slate_backup.users)::text
union all
select 'backup rows: clean_slate_backup.profiles', (select count(*) from clean_slate_backup.profiles)::text
union all
select 'backup rows: clean_slate_backup.community_posts', (select count(*) from clean_slate_backup.community_posts)::text
union all
select 'backup rows: clean_slate_backup.fk_adjustments', (select count(*) from clean_slate_backup.fk_adjustments)::text
union all
select 'Doc''s own wod_completions kept', (select count(*) from public.wod_completions where user_id in (select id from public.profiles where is_admin = true))::text
union all
select 'Doc''s own deck_completions kept', (select count(*) from public.deck_completions where user_id in (select id from public.profiles where is_admin = true))::text
union all
select 'Doc''s own badge_grants kept', (select count(*) from public.badge_grants where user_id in (select id from public.profiles where is_admin = true))::text;

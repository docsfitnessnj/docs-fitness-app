-- ============================================================================
-- CLEAN SLATE: PREVIEW
-- ============================================================================
-- Read only. Changes nothing in the database at all. Paste this whole
-- file into the Supabase SQL editor and run it to see exactly what the
-- clean_slate_delete.sql script would remove, before ever running it.
--
-- This shows, in order:
--   1. The admin email it found, and how many accounts will be removed
--   2. Every account that will be removed, by display name and email
--   3. One table, listing every table name, the rows that WILL be
--      deleted, and the rows that will be KEPT
-- ============================================================================

do $$
declare
  v_admin_count integer;
  v_admin_email text;
  v_non_admin_count integer;
  v_hard_check_ok boolean;
  r record;
begin
  select count(*) into v_admin_count
  from public.profiles
  where is_admin = true;

  if v_admin_count = 0 then
    raise exception 'No admin account was found. Nothing can be deleted safely until one exists.';
  end if;

  select u.email into v_admin_email
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.is_admin = true
  order by p.created_at
  limit 1;

  select exists (
    select 1
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.is_admin = true
      and lower(u.email) = lower('docsfitnessnj@gmail.com')
  ) into v_hard_check_ok;

  if not v_hard_check_ok then
    raise warning 'The expected admin email was not found among the admin accounts. clean_slate_delete.sql will refuse to run until this is fixed.';
  end if;

  select count(*) into v_non_admin_count
  from public.profiles
  where is_admin = false;

  raise notice '============================================================';
  raise notice 'Note: the delete script is locked on and after December 21, 2026.';
  raise notice 'Admin email found: %  (% admin account(s) total)', v_admin_email, v_admin_count;
  raise notice 'Accounts that will be removed: %', v_non_admin_count;
  raise notice '============================================================';
  raise notice 'Accounts that will be removed, by display name and email:';

  for r in
    select coalesce(p.display_name, '(no name set)') as display_name, u.email as email
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.is_admin = false
    order by u.email
  loop
    raise notice '  % <%>', r.display_name, r.email;
  end loop;

  raise notice '============================================================';
  raise notice 'Scroll down for the full table by table counts.';
  raise notice '============================================================';
end $$;

select
  table_name,
  rows_will_be_deleted,
  rows_will_be_kept
from (
  values
    ('community_comment_reactions',
      (select count(*) from public.community_comment_reactions where author_id in (select id from public.profiles where is_admin = false)),
      (select count(*) from public.community_comment_reactions where author_id not in (select id from public.profiles where is_admin = false) or author_id is null)),
    ('community_reactions',
      (select count(*) from public.community_reactions where author_id in (select id from public.profiles where is_admin = false)),
      (select count(*) from public.community_reactions where author_id not in (select id from public.profiles where is_admin = false) or author_id is null)),
    ('community_comments',
      (select count(*) from public.community_comments where author_id in (select id from public.profiles where is_admin = false)),
      (select count(*) from public.community_comments where author_id not in (select id from public.profiles where is_admin = false) or author_id is null)),
    ('community_posts',
      (select count(*) from public.community_posts where author_id in (select id from public.profiles where is_admin = false)),
      (select count(*) from public.community_posts where author_id not in (select id from public.profiles where is_admin = false) or author_id is null)),
    ('stories',
      (select count(*) from public.stories where created_by in (select id from public.profiles where is_admin = false)),
      (select count(*) from public.stories where created_by not in (select id from public.profiles where is_admin = false) or created_by is null)),
    ('group_chat_cheers',
      (select count(*) from public.group_chat_cheers where member_id in (select id from public.profiles where is_admin = false)),
      (select count(*) from public.group_chat_cheers where member_id not in (select id from public.profiles where is_admin = false) or member_id is null)),
    ('group_chat_messages',
      (select count(*) from public.group_chat_messages where sender_id in (select id from public.profiles where is_admin = false)),
      (select count(*) from public.group_chat_messages where sender_id not in (select id from public.profiles where is_admin = false) or sender_id is null)),
    ('group_chat_reads',
      (select count(*) from public.group_chat_reads where member_id in (select id from public.profiles where is_admin = false)),
      (select count(*) from public.group_chat_reads where member_id not in (select id from public.profiles where is_admin = false) or member_id is null)),
    ('doc_messages',
      (select count(*) from public.doc_messages where member_id in (select id from public.profiles where is_admin = false)),
      (select count(*) from public.doc_messages where member_id not in (select id from public.profiles where is_admin = false) or member_id is null)),
    ('doc_threads',
      (select count(*) from public.doc_threads where member_id in (select id from public.profiles where is_admin = false)),
      (select count(*) from public.doc_threads where member_id not in (select id from public.profiles where is_admin = false) or member_id is null)),
    ('class_bookings',
      (select count(*) from public.class_bookings where user_id in (select id from public.profiles where is_admin = false)),
      (select count(*) from public.class_bookings where user_id not in (select id from public.profiles where is_admin = false) or user_id is null)),
    ('class_waitlist',
      (select count(*) from public.class_waitlist where user_id in (select id from public.profiles where is_admin = false)),
      (select count(*) from public.class_waitlist where user_id not in (select id from public.profiles where is_admin = false) or user_id is null)),
    ('class_packs',
      (select count(*) from public.class_packs where user_id in (select id from public.profiles where is_admin = false)),
      (select count(*) from public.class_packs where user_id not in (select id from public.profiles where is_admin = false) or user_id is null)),
    ('in_person_purchases',
      (select count(*) from public.in_person_purchases where user_id in (select id from public.profiles where is_admin = false)),
      (select count(*) from public.in_person_purchases where user_id not in (select id from public.profiles where is_admin = false) or user_id is null)),
    ('subscriptions',
      (select count(*) from public.subscriptions where user_id in (select id from public.profiles where is_admin = false)),
      (select count(*) from public.subscriptions where user_id not in (select id from public.profiles where is_admin = false) or user_id is null)),
    ('founding_fifty_members',
      (select count(*) from public.founding_fifty_members where id in (select id from public.profiles where is_admin = false)),
      (select count(*) from public.founding_fifty_members where id not in (select id from public.profiles where is_admin = false) or id is null)),
    ('wod_completions (Doc''s own are kept)',
      (select count(*) from public.wod_completions where user_id in (select id from public.profiles where is_admin = false)),
      (select count(*) from public.wod_completions where user_id not in (select id from public.profiles where is_admin = false) or user_id is null)),
    ('deck_completions (Doc''s own are kept)',
      (select count(*) from public.deck_completions where user_id in (select id from public.profiles where is_admin = false)),
      (select count(*) from public.deck_completions where user_id not in (select id from public.profiles where is_admin = false) or user_id is null)),
    ('deck_browse_order',
      (select count(*) from public.deck_browse_order where user_id in (select id from public.profiles where is_admin = false)),
      (select count(*) from public.deck_browse_order where user_id not in (select id from public.profiles where is_admin = false) or user_id is null)),
    ('challenge_entries',
      (select count(*) from public.challenge_entries where user_id in (select id from public.profiles where is_admin = false)),
      (select count(*) from public.challenge_entries where user_id not in (select id from public.profiles where is_admin = false) or user_id is null)),
    ('badge_grants (Doc''s own are kept)',
      (select count(*) from public.badge_grants where user_id in (select id from public.profiles where is_admin = false)),
      (select count(*) from public.badge_grants where user_id not in (select id from public.profiles where is_admin = false) or user_id is null)),
    ('push_subscriptions (Doc''s own phone is kept)',
      (select count(*) from public.push_subscriptions where user_id in (select id from public.profiles where is_admin = false)),
      (select count(*) from public.push_subscriptions where user_id not in (select id from public.profiles where is_admin = false) or user_id is null)),
    ('announcement_dismissals',
      (select count(*) from public.announcement_dismissals where user_id in (select id from public.profiles where is_admin = false)),
      (select count(*) from public.announcement_dismissals where user_id not in (select id from public.profiles where is_admin = false) or user_id is null)),
    ('notifications (every row, including Doc''s own)',
      (select count(*) from public.notifications),
      0),
    ('push_outbox (every row, including Doc''s own)',
      (select count(*) from public.push_outbox),
      0),
    ('push_test_broadcast_dedup (every row)',
      (select count(*) from public.push_test_broadcast_dedup),
      0),
    ('stripe_events (every row, including Doc''s own)',
      (select count(*) from public.stripe_events),
      0),
    ('profiles',
      (select count(*) from public.profiles where is_admin = false),
      (select count(*) from public.profiles where is_admin = true)),
    ('auth.users',
      (select count(*) from auth.users where id in (select id from public.profiles where is_admin = false)),
      (select count(*) from auth.users where id in (select id from public.profiles where is_admin = true)))
) as t (table_name, rows_will_be_deleted, rows_will_be_kept)
order by table_name;

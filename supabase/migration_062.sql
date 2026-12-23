-- CHECKPOINT 8 TUNE UP 14, items 4 and 6 -- Message Doc notifications in
-- both directions, and @mention autocomplete that notifies exactly the
-- members who were picked, never anyone who merely shares a first name.
--
-- Both items need schema. Items 4 and 6 are combined into this one file
-- per the brief's own singular "Items 4 and 6 need a migration."

-- ----------------------------------------------------------------------------
-- 1. profiles.push_prefs gets a new 'messages' switch, matching the
-- existing switches exactly (class_reminders, class_changes, replies,
-- mentions, trial_ending, new_cow, announcements, new_wod). The column
-- already exists (migration_054) with a default built from
-- jsonb_build_object -- no prior migration has ever added a key to it, so
-- this is the first one. Two steps, both needed: widen the DEFAULT so a
-- brand new row gets the key from the start, then backfill every EXISTING
-- row that doesn't already have it. The backfill is safe to re-run any
-- number of times -- the where clause only ever matches a row that's
-- still missing the key, so a second run matches zero rows.
-- ----------------------------------------------------------------------------
alter table public.profiles
  alter column push_prefs set default jsonb_build_object(
    'class_reminders', true,
    'class_changes', true,
    'replies', true,
    'mentions', true,
    'trial_ending', true,
    'new_cow', true,
    'announcements', true,
    'new_wod', false,
    'messages', true
  );

update public.profiles
set push_prefs = push_prefs || jsonb_build_object('messages', true)
where not (push_prefs ? 'messages');

-- ----------------------------------------------------------------------------
-- 2. Message Doc notifications, both directions. doc_messages already
-- distinguishes who wrote a given message structurally: its own INSERT
-- policy's WITH CHECK (sender_id = auth.uid() and (member_id = auth.uid()
-- or is_admin(auth.uid()))) guarantees sender_id = member_id can only mean
-- the member wrote it, and sender_id <> member_id can only mean admin
-- wrote it into that member's own thread -- so this trigger never needs
-- its own is_admin() check, the RLS layer already proved it.
--
-- Member writes -> notify Doc (the one real admin account, same
-- oldest-admin-wins lookup this schema already uses in three other
-- places). Doc writes -> notify that exact member. Both go through
-- enqueue_push with pref_key 'messages' -- that function always checks
-- the RECIPIENT's own push_prefs, so this one call site correctly reads
-- Doc's own switch when notifying Doc, and the member's own switch when
-- notifying the member, with no special-casing needed either way.
-- enqueue_push's own p_actor_user_id guard (new.sender_id here) is what
-- makes "never notify someone about their own message" already true by
-- construction -- a message's own sender is never its own recipient in
-- either branch below, so that guard never actually has anything to catch
-- here, but it costs nothing to pass it the same way every other call
-- site in this schema already does.
--
-- Dedupe key is 'message:' || the real message id, so a redelivered or
-- retried insert (there isn't one in practice, but the convention is
-- universal in this schema) can never double-send. URL code matches what
-- pushDeepLink.ts/notificationDeepLink.ts already expect: the bare
-- 'message' code for a member opening their own one real thread, and
-- 'message:<memberId>' for Doc opening that exact member's conversation
-- in Doc's Inbox.
-- ----------------------------------------------------------------------------
create or replace function public.notify_doc_message_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_id uuid;
  v_sender_name text;
begin
  if new.sender_id = new.member_id then
    -- The member wrote it -- notify Doc.
    select id into v_admin_id
    from public.profiles
    where is_admin = true
    order by created_at asc
    limit 1;

    if v_admin_id is null then
      return new;
    end if;

    select coalesce(display_name, 'Someone') into v_sender_name
    from public.profiles
    where id = new.sender_id;

    perform public.enqueue_push(
      v_admin_id, 'message', 'New Message', v_sender_name || ' sent you a message.',
      'message:' || new.member_id::text, 'message:' || new.id::text,
      'messages', false, new.sender_id, now()
    );
  else
    -- Doc wrote it, into this member's own thread -- notify the member.
    perform public.enqueue_push(
      new.member_id, 'message', 'New Message from Doc', 'Doc sent you a message.',
      'message', 'message:' || new.id::text,
      'messages', false, new.sender_id, now()
    );
  end if;

  return new;
end;
$$;

drop trigger if exists trg_notify_doc_message_created on public.doc_messages;
create trigger trg_notify_doc_message_created
  after insert on public.doc_messages
  for each row execute function public.notify_doc_message_created();

-- ----------------------------------------------------------------------------
-- 3. @mention autocomplete. The picker records the exact member ids a
-- poster actually chose, in a new, plain uuid[] column on each of the
-- three tables a member can @mention from: community_posts,
-- community_comments, and group_chat_messages. Not null, defaulting to an
-- empty array, so an existing row (or any insert that never touches this
-- column) needs no coalesce() anywhere downstream.
--
-- find_mentioned_user_ids (built in an earlier round) stays exactly as it
-- is -- it still matches by first name, and that's still a real bug for
-- that path alone, but the brief is explicit that typing a name by hand
-- without using the picker must keep working exactly the way it does
-- today, bug included. The fix below is additive and touches nothing
-- else about either function's own existing, already-correct recipient
-- logic (notify_comment_created's own reply-goes-to-the-parent-comment's-
-- author vs. plain-comment-goes-to-the-post's-author split, its exact
-- dedupe key names, its exact variable names/types) -- the ONLY change in
-- both functions below is the mention loop's own inner query, which now
-- unions the picker's own exact ids with that same text-matching
-- fallback, deduped by the union itself, so a picker-mentioned member is
-- matched by id alone (no first-name collision risk), a hand-typed name
-- still falls back to the existing text match, and a member who happens
-- to be both picker-mentioned and text-matched (their own full name also
-- satisfies the old first-name rule) is still only notified once.
-- ----------------------------------------------------------------------------
alter table public.community_posts
  add column if not exists mentioned_user_ids uuid[] not null default '{}'::uuid[];

alter table public.community_comments
  add column if not exists mentioned_user_ids uuid[] not null default '{}'::uuid[];

alter table public.group_chat_messages
  add column if not exists mentioned_user_ids uuid[] not null default '{}'::uuid[];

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
  select coalesce(display_name, 'Someone') into v_author_name from public.profiles where id = new.author_id;

  if new.parent_comment_id is not null then
    select author_id into v_target from public.community_comments where id = new.parent_comment_id;
    if v_target is not null then
      perform public.enqueue_push(
        v_target, 'reply', 'New Reply', v_author_name || ' replied to your comment.',
        'post:' || new.post_id::text || ':' || new.id::text, 'reply_comment:' || new.id::text,
        'replies', false, new.author_id, now()
      );
    end if;
  else
    select author_id into v_target from public.community_posts where id = new.post_id;
    if v_target is not null then
      perform public.enqueue_push(
        v_target, 'comment', 'New Comment', v_author_name || ' commented on your post.',
        'post:' || new.post_id::text || ':' || new.id::text, 'comment_post:' || new.id::text,
        'replies', false, new.author_id, now()
      );
    end if;
  end if;

  for v_mention in
    select distinct m.id from (
      -- The picker is authoritative the moment it's used: a mention made
      -- by tapping a real member in the picker is recorded as an exact
      -- id, and must never ALSO re-run the old, first-name-only regex
      -- match against the posted text the picker itself just inserted --
      -- that would silently re-notify any OTHER member who happens to
      -- share that same first name, the exact bug this picker exists to
      -- close. The regex fallback only ever runs when mentioned_user_ids
      -- is genuinely empty, i.e. nothing was picked at all, which is
      -- exactly "typing a name by hand without using the picker."
      select unnest(new.mentioned_user_ids) as id
      where array_length(new.mentioned_user_ids, 1) > 0
      union
      select f.id from public.find_mentioned_user_ids(new.body, new.author_id) as f(id)
      where coalesce(array_length(new.mentioned_user_ids, 1), 0) = 0
    ) m(id)
    where m.id is not null and m.id <> new.author_id
  loop
    perform public.enqueue_push(
      v_mention, 'mention', 'You Were Mentioned',
      v_author_name || ' mentioned you in a comment.',
      'post:' || new.post_id::text || ':' || new.id::text, 'mention_comment:' || new.id::text || ':' || v_mention::text,
      'mentions', false, new.author_id, now()
    );
  end loop;

  return new;
end;
$$;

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
  for v_mention in
    select distinct m.id from (
      -- Same rule as notify_comment_created: once the picker was used,
      -- it is the whole, exact answer -- never re-run the old first
      -- name only regex against the picker's own inserted text, which
      -- would silently add anyone else sharing that same first name.
      select unnest(new.mentioned_user_ids) as id
      where array_length(new.mentioned_user_ids, 1) > 0
      union
      select f.id from public.find_mentioned_user_ids(new.body, new.author_id) as f(id)
      where coalesce(array_length(new.mentioned_user_ids, 1), 0) = 0
    ) m(id)
    where m.id is not null and m.id <> new.author_id
  loop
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

-- group_chat_messages has no mention-notification mechanism at all today
-- -- this is a brand new trigger, not a replace. The recipient loop is
-- additionally gated on has_group_chat_access(v_mention): a member who
-- has lost (or never had) real access to the group chat shouldn't be
-- pushed about being mentioned somewhere they can't even open. Community
-- posts carry no equivalent gate (anyone can read one), which is exactly
-- why notify_post_created/notify_comment_created above never need this
-- check.
create or replace function public.notify_group_chat_message_mentions()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sender_name text;
  v_mention uuid;
begin
  if new.deleted then
    return new;
  end if;

  select coalesce(display_name, 'Someone') into v_sender_name
  from public.profiles
  where id = new.sender_id;

  for v_mention in
    select distinct m.id from (
      -- Same rule as notify_comment_created/notify_post_created: once
      -- the picker was used, it is the whole, exact answer -- never
      -- re-run the old first name only regex against the picker's own
      -- inserted text, which would silently add anyone else sharing
      -- that same first name.
      select unnest(new.mentioned_user_ids) as id
      where array_length(new.mentioned_user_ids, 1) > 0
      union
      select f.id from public.find_mentioned_user_ids(new.body, new.sender_id) as f(id)
      where coalesce(array_length(new.mentioned_user_ids, 1), 0) = 0
    ) m(id)
    where m.id is not null
      and m.id <> new.sender_id
      and public.has_group_chat_access(m.id)
  loop
    perform public.enqueue_push(
      v_mention, 'mention', 'You Were Mentioned',
      v_sender_name || ' mentioned you in Doc''s Group Chat.',
      'groupchat', 'mention_groupchat:' || new.id::text || ':' || v_mention::text,
      'mentions', false, new.sender_id, now()
    );
  end loop;

  return new;
end;
$$;

drop trigger if exists trg_notify_group_chat_message_mentions on public.group_chat_messages;
create trigger trg_notify_group_chat_message_mentions
  after insert on public.group_chat_messages
  for each row execute function public.notify_group_chat_message_mentions();

-- ----------------------------------------------------------------------------
-- 4. CHECKPOINT 8 TUNE UP 14 PART A, item 2 -- the same 5-emoji reaction row
-- the group chat already uses (heart, shaka, fire, muscle, laughing), now on
-- doc_messages too. Mirrors group_chat_cheers' own exact shape (message_id,
-- member_id, emoji, created_at, unique on all three), adapted for
-- doc_messages' own two real differences: there is no has_group_chat_access()
-- equivalent here, so SELECT/INSERT both join back to doc_messages and check
-- that THIS message's own thread (dm.member_id) belongs to the requesting
-- session, or that session is admin -- the same "a thread's own member or
-- admin" rule every doc_messages policy already uses. And doc_messages has
-- no deleted boolean at all (unsend is a real, hard DELETE, confirmed by its
-- own DELETE policy) -- so unlike group_chat_cheers' own "and not m.deleted"
-- INSERT check, nothing equivalent is needed here: a deleted message's own
-- cheers already cascade-delete via the FK below, and the exists() check
-- below can never find a message that's already gone.
--
-- No per-thread "which conversation" column is added purely for realtime
-- filtering -- useDocThread.ts subscribes unfiltered within its own
-- per-thread channel (RLS already limits delivery to rows this session can
-- actually read) and discards, client side, any event whose message_id
-- isn't already loaded in that one open thread. Notifications are
-- deliberately not wired to this table at all, per the brief.
-- ----------------------------------------------------------------------------
create table if not exists public.doc_message_cheers (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.doc_messages (id) on delete cascade,
  member_id uuid not null references public.profiles (id) on delete cascade,
  emoji text not null default '❤️',
  created_at timestamptz not null default now(),
  unique (message_id, member_id, emoji)
);

create index if not exists doc_message_cheers_message_id_idx
  on public.doc_message_cheers (message_id);

alter table public.doc_message_cheers enable row level security;

drop policy if exists "a thread's own member or admin can read its cheers" on public.doc_message_cheers;
create policy "a thread's own member or admin can read its cheers"
  on public.doc_message_cheers for select
  to authenticated
  using (
    exists (
      select 1 from public.doc_messages dm
      where dm.id = message_id
        and (dm.member_id = auth.uid() or public.is_admin(auth.uid()))
    )
  );

drop policy if exists "a thread's own member or admin can cheer a message as themselves" on public.doc_message_cheers;
create policy "a thread's own member or admin can cheer a message as themselves"
  on public.doc_message_cheers for insert
  to authenticated
  with check (
    member_id = auth.uid()
    and exists (
      select 1 from public.doc_messages dm
      where dm.id = message_id
        and (dm.member_id = auth.uid() or public.is_admin(auth.uid()))
    )
  );

drop policy if exists "members can remove their own cheer on a doc message" on public.doc_message_cheers;
create policy "members can remove their own cheer on a doc message"
  on public.doc_message_cheers for delete
  to authenticated
  using (member_id = auth.uid());

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'doc_message_cheers'
  ) then
    alter publication supabase_realtime add table public.doc_message_cheers;
  end if;
end $$;

-- CHECKPOINT 8 TUNE UP 8, item 9 -- one-level-deep replies on community
-- comments.
--
-- `community_comments.parent_comment_id` already existed in the live
-- schema from day one (never added by any numbered migration -- confirmed
-- directly by grep across every migration_*.sql file before writing this
-- one; only `media_url`/`media_type` (migration_017.sql) and `edited_at`
-- (migration_050.sql) were ever ALTER TABLE'd onto this table). This
-- migration adds the one real piece that was missing -- an index for the
-- new per-post query pattern of "every reply under this top-level comment"
-- -- plus a server-side BEFORE INSERT trigger that structurally enforces
-- "one level only, like Instagram" regardless of what any client sends,
-- and fixes the exact notification wording bug item 8 reported (both the
-- plain-comment-on-a-post and the reply-to-a-comment branches of
-- notify_comment_created() -- first added in migration_054.sql, this is a
-- CREATE OR REPLACE of that same function, never a retroactive edit to
-- migration_054.sql itself -- used type 'reply'/title 'New Reply' for
-- BOTH cases, and fetched the commenter's own display name but never
-- actually used it in either notification body).
--
-- No RLS change is needed anywhere in this migration: a reply is
-- structurally just another ordinary row in community_comments, already
-- fully covered by that table's own existing SELECT/INSERT/UPDATE/DELETE
-- policies (readable by any signed-in member; insert/update/delete gated
-- on author_id = auth.uid() or admin) -- see supabase/setup.sql.

-- 1. An index on the new query shape ("every reply under this comment"),
-- which the column itself never had before this round.
create index if not exists community_comments_parent_comment_id_idx
  on public.community_comments (parent_comment_id);

-- 2. Defense in depth: even if a future client bug ever sent a
-- parent_comment_id that itself already points at a reply, this collapses
-- it to that reply's own top-level ancestor before the row is ever
-- written -- the real, permanent guarantee behind "replies to a reply
-- attach to the same top level comment, one level only." The app's own
-- client (PostDetailModal.tsx) already does the identical flattening
-- itself before calling addComment, so this is a backstop, not the only
-- place the rule is enforced.
create or replace function public.flatten_comment_reply_depth()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_grandparent uuid;
begin
  if new.parent_comment_id is not null then
    select parent_comment_id into v_grandparent
    from public.community_comments
    where id = new.parent_comment_id;
    if v_grandparent is not null then
      new.parent_comment_id := v_grandparent;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists flatten_comment_reply_depth_trigger on public.community_comments;
create trigger flatten_comment_reply_depth_trigger
  before insert on public.community_comments
  for each row
  execute function public.flatten_comment_reply_depth();

-- 3. The real fix for item 8's reported notification wording bug. A
-- plain comment on a post now reads "New Comment" / "{NAME} commented on
-- your post." -- a genuinely different type and title from a reply to a
-- comment, which now correctly reads "New Reply" / "{NAME} replied to
-- your comment." Both bodies now actually use the commenter's own real
-- display name (v_author_name was already being fetched in the original
-- migration_054.sql version of this function, but never read into either
-- enqueue_push call -- confirmed directly before writing this fix). The
-- url passed to enqueue_push now also carries the new comment's own id
-- (post:<postId>:<commentId>, extending the existing post:<postId> shape)
-- so a tap on either notification can open that exact comment in view,
-- not just the post it lives on -- see _shared/pushDeepLink.ts and
-- src/lib/notificationDeepLink.ts for the matching client-side parsing.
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

  for v_mention in select * from public.find_mentioned_user_ids(new.body, new.author_id) loop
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

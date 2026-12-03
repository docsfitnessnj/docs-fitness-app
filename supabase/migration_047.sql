-- Doc's Fitness — migration 047
-- ============================================================================
-- MESSAGE DOC ROUND: instant open + a real voice note player
--
-- JOB 1 (instant open) needed exactly one thing from the database: a cheap
-- way for Doc's own inbox LIST (DocsInboxScreen's thread list, and the
-- hamburger drawer's own "DOC'S INBOX" unread dot) to know, per member,
-- "what's the last message and is it unread" WITHOUT fetching every
-- message ever sent across every member's entire history the way
-- DocsInboxContext.tsx used to (one `select *` over the whole doc_messages
-- table, every mount, every send, every markRead -- the real root cause of
-- "opening any thread in Doc's inbox" never feeling instant once there's
-- any real message volume at all).
--
-- doc_thread_summaries() is a plain, read-only aggregating function --
-- Postgres has no "group by member, take the latest row" shape PostgREST
-- can express on its own, so this is a lateral join doing exactly that,
-- server-side, in one query, admin-only (same `where public.is_admin(...)`
-- convention admin_list_members() already established -- a non-admin
-- caller gets zero rows back, never an error). Nothing it returns (a
-- message preview, a boolean "has voice", a media type, two timestamps) is
-- new data -- it's the exact same doc_threads / doc_messages rows this app
-- already read in full; this just computes "the one row per thread that
-- matters for the list" where the data already lives, instead of shipping
-- the whole table to the client to compute it there.
--
-- The per-thread CONVERSATION itself (opening a specific thread, member or
-- admin side) needed no new SQL at all -- it's the same shape useGroupChat's
-- own pagination already uses (`.order('created_at', {ascending:false})
-- .limit(30)`, reversed), now actually applied here instead of fetching a
-- member's whole history at once. See src/lib/useDocThread.ts /
-- src/lib/docsInboxCache.ts for the client side of both halves of this job.
--
-- The one companion index (below) speeds up both that per-thread pagination
-- query AND the lateral join inside doc_thread_summaries() itself -- a plain
-- performance aid, no behavior change.
--
-- JOB 3 (voice note format) needed no database change at all -- the fix is
-- entirely client-side (convert to a universally-playable format before
-- upload; see src/lib/voiceNoteFormat.ts) and the existing voice_url /
-- voice_duration_ms columns already hold whatever format gets uploaded,
-- same as before this round.
--
-- Database testing (the house's own standing requirement for any schema
-- change) ran this migration against a real local Postgres 16 instance: a
-- true fresh install of the patched setup.sql; the same migration re-
-- applied a second time against an already-migrated database (a genuine
-- no-op, confirmed via `create or replace function`'s own idempotency and
-- `create index if not exists`); and a direct functional test of
-- doc_thread_summaries() itself -- seeded real doc_threads / doc_messages
-- rows across several members, confirmed a non-admin session gets zero
-- rows back, and confirmed an admin session gets exactly one row per
-- member with the real latest message's own text/sender/media/voice flag
-- and both last-read timestamps, never an older message's data. See this
-- round's own PR description for the full proof.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. A companion index for doc_messages -- every per-thread query (the
-- pagination fetch, and the lateral join just below) filters on member_id
-- and orders by created_at; this is the one index shape that serves both.
-- ----------------------------------------------------------------------------
create index if not exists doc_messages_member_id_created_at_idx
  on public.doc_messages (member_id, created_at desc);

-- ----------------------------------------------------------------------------
-- 2. doc_thread_summaries() -- the admin-only, lightweight thread list.
-- Returns one row per member who has ever sent or received at least one
-- message, with that thread's own real latest message and both read
-- timestamps -- everything DocsInboxScreen's list view and the hamburger
-- drawer's "DOC'S INBOX" unread dot need, computed server-side instead of
-- scanning every message in the whole table on the client.
-- ----------------------------------------------------------------------------
create or replace function public.doc_thread_summaries()
returns table (
  member_id uuid,
  member_name text,
  member_avatar_url text,
  last_message_id uuid,
  last_text text,
  last_has_voice boolean,
  last_media_type text,
  last_sender_id uuid,
  last_created_at timestamptz,
  member_last_read_at timestamptz,
  admin_last_read_at timestamptz
)
language sql
security definer
set search_path = public
stable
as $$
  select
    t.member_id,
    coalesce(p.display_name, 'Member') as member_name,
    p.avatar_url as member_avatar_url,
    m.id as last_message_id,
    m.body as last_text,
    (m.voice_url is not null) as last_has_voice,
    m.media_type as last_media_type,
    m.sender_id as last_sender_id,
    m.created_at as last_created_at,
    t.member_last_read_at,
    t.admin_last_read_at
  from public.doc_threads t
  join public.profiles p on p.id = t.member_id
  join lateral (
    select dm.id, dm.body, dm.voice_url, dm.media_type, dm.sender_id, dm.created_at
    from public.doc_messages dm
    where dm.member_id = t.member_id
    order by dm.created_at desc
    limit 1
  ) m on true
  where public.is_admin(auth.uid())
  order by m.created_at desc;
$$;

grant execute on function public.doc_thread_summaries() to authenticated;

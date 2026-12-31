-- ============================================================================
-- migration_077: drafts for Community posts, admin only.
--
-- SAVE DRAFT in the composer keeps a post's title, words and category here
-- until it is posted. Nothing here is a post and no member can read a row.
-- It adds one new table and changes nothing else.
--
-- Safe to run once, and safe to run again.
-- ============================================================================

create table if not exists public.post_drafts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title text not null default '',
  body text not null default '',
  category text not null default 'General',
  -- Who was picked from the @mention list, so they are told when it is posted.
  mentions jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists post_drafts_author_updated_idx
  on public.post_drafts (author_id, updated_at desc);

alter table public.post_drafts enable row level security;
revoke all on public.post_drafts from anon, authenticated;
-- An admin signs in as "authenticated" too, so the role gets the table and the
-- policy lets only an admin through, and only to their own drafts.
grant select, insert, update, delete on public.post_drafts to authenticated;

drop policy if exists "only admins use their own post drafts" on public.post_drafts;
create policy "only admins use their own post drafts"
  on public.post_drafts for all
  to authenticated
  using (author_id = auth.uid() and public.is_admin(auth.uid()))
  with check (author_id = auth.uid() and public.is_admin(auth.uid()));

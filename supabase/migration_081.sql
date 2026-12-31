-- ============================================================================
-- migration_081: a new story reaches an open app live.
--
-- The app has always listened for new rows in stories, but the table was never
-- added to the supabase_realtime publication, so nothing was ever sent. Who
-- may read a story is still decided by the table's own row level security,
-- which this does not touch.
--
-- Safe to run once, and safe to run again.
-- ============================================================================

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'stories'
  ) then
    alter publication supabase_realtime add table public.stories;
  end if;
end $$;

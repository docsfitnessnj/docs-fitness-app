-- ============================================================================
-- migration_080: Message Doc and DOC'S INBOX update live.
--
-- The app has always listened for new and unsent rows in doc_messages, but the
-- table was never added to the supabase_realtime publication, so nothing was
-- ever sent. This adds it. Who may read a message is still decided by the
-- table's own row level security, which this does not touch.
--
-- Safe to run once, and safe to run again.
-- ============================================================================

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'doc_messages'
  ) then
    alter publication supabase_realtime add table public.doc_messages;
  end if;
end $$;

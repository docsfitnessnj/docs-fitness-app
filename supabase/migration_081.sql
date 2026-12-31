-- ============================================================================
-- migration_081: a new story reaches an open app live, and Doc can grant every
-- badge.
--
-- 1. The app has always listened for new rows in stories, but the table was never
-- added to the supabase_realtime publication, so nothing was ever sent. Who
-- may read a story is still decided by the table's own row level security,
-- which this does not touch.
--
-- 2. badge_grants refused 'crew' and 'founding_50', which normally come from
-- the plan itself. Doc can now grant them by hand like any other badge. Such a
-- row is only for show: it gives no access and takes no Founding 50 spot. Who
-- may write is unchanged: an admin may add or remove any row, and a member may
-- still only add the badges the app gives out for their own activity, for
-- themselves. These two are not among those.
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

do $$
declare
  existing_constraint text;
begin
  select con.conname into existing_constraint
  from pg_constraint con
  join pg_attribute att on att.attrelid = con.conrelid and att.attnum = any(con.conkey)
  where con.conrelid = 'public.badge_grants'::regclass
    and att.attname = 'badge_id'
    and con.contype = 'c'
  limit 1;

  if existing_constraint is not null then
    execute format('alter table public.badge_grants drop constraint %I', existing_constraint);
  end if;

  alter table public.badge_grants add constraint badge_grants_badge_id_check
    check (badge_id in (
      'joker', 'on_fire', 'cow_killer', 'the_regular', 'day_one_doug', 'hundred_down', 'cow_champ',
      'legacy', 'upstairs', 'og', 'crew', 'founding_50'
    ));
end $$;

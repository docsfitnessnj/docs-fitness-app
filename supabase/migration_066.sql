-- ============================================================================
-- migration_066: which badges a member has already celebrated
-- ============================================================================
-- Run this AFTER the app update is merged and live. Until it runs, the app
-- works as always and simply celebrates nothing. Safe to run more than once.
--
-- One row per member per badge, written when the member taps DONE. A member
-- can read and add only their own rows, and nothing can change or remove one.
-- It does not touch badge_grants or anything a member has earned.

do $$
declare
  first_run boolean := to_regclass('public.badge_celebrations') is null;
begin
  create table if not exists public.badge_celebrations (
    user_id uuid not null references public.profiles (id) on delete cascade,
    badge_id text not null,
    celebrated_at timestamptz not null default now(),
    primary key (user_id, badge_id)
  );

  -- Every badge a member already has, now or in a past week, counts as
  -- celebrated. Only on the first run: later it would swallow new badges.
  if first_run then
    insert into public.badge_celebrations (user_id, badge_id)
    select user_id, badge_id from public.badge_grants
    union
    select id, 'founding_50' from public.founding_fifty_members
    union
    select id, 'crew' from public.profiles where public.has_full_content_access(id)
    union
    select p.id, 'legacy' from public.profiles p
    where p.legacy_starting_count
      + (select count(*) from public.class_bookings b where b.user_id = p.id and b.status = 'booked') >= 50;
  end if;
end $$;

alter table public.badge_celebrations enable row level security;

drop policy if exists "members read their own badge celebrations" on public.badge_celebrations;
create policy "members read their own badge celebrations"
  on public.badge_celebrations for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "members add their own badge celebrations" on public.badge_celebrations;
create policy "members add their own badge celebrations"
  on public.badge_celebrations for insert to authenticated
  with check (user_id = auth.uid());

grant select, insert on public.badge_celebrations to authenticated;

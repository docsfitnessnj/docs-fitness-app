-- ============================================================================
-- migration_075: THE OG badge.
--
-- For in person Monthly Unlimited members who joined during launch weekend.
-- Granted by the database when a subscriptions row is in_person_monthly and
-- active or trialing (trialing is a member moving over from Somble), until
-- Sunday, January 3, 2027 at 5:00 PM New York time. Permanent, once each.
-- Members cannot give it to themselves: the insert policy on badge_grants
-- does not name it, on purpose.
--
-- The app has the same cutoff in src/data/badges.ts. Change both together.
--
-- Safe to run once, and safe to run again. A run after the cutoff grants
-- nothing.
-- ============================================================================

-- 1. Let badge_grants hold it. The check is found by its column, since its
--    name is not guaranteed.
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
      'legacy', 'upstairs', 'og'
    ));
end $$;

-- 2. Grant it with the plan.
create or replace function public.grant_og_badge()
returns trigger
language plpgsql
security definer
set search_path = public
set lock_timeout = '1s'
as $$
begin
  if now() < timestamptz '2027-01-03 17:00:00 America/New_York' then
    insert into public.badge_grants (user_id, badge_id)
    values (new.user_id, 'og')
    on conflict (user_id, badge_id, period_key) do nothing;
  end if;
  return null;
exception when others then
  -- A badge never gets in the way of a payment.
  raise warning 'grant_og_badge failed for %: %', new.user_id, sqlerrm;
  return null;
end;
$$;

revoke all on function public.grant_og_badge() from public;

drop trigger if exists grant_og_badge on public.subscriptions;
create trigger grant_og_badge
  after insert or update on public.subscriptions
  for each row
  when (new.plan = 'in_person_monthly' and new.status in ('active', 'trialing'))
  execute function public.grant_og_badge();

-- 3. Members who already have the plan today.
insert into public.badge_grants (user_id, badge_id)
select s.user_id, 'og'
from public.subscriptions s
where s.plan = 'in_person_monthly'
  and s.status in ('active', 'trialing')
  and now() < timestamptz '2027-01-03 17:00:00 America/New_York'
on conflict (user_id, badge_id, period_key) do nothing;

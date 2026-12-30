-- ============================================================================
-- migration_076: lifetime class counts that follow a member in from Somble.
--
-- Counts are loaded by hand into legacy_counts_pending, by email, from a
-- private script. A member who signs up with that email starts with the count
-- as profiles.legacy_starting_count, which is what the LEGACY badge reads. A
-- count loaded after they signed up is applied to them right away. The larger
-- number always wins, so nothing here can lower a count.
--
-- NEVER put a real email or count in this repository. It is public.
--
-- Safe to run once, and safe to run again.
-- ============================================================================

-- 1. The list. Emails are always stored lowercase and trimmed.
create table if not exists public.legacy_counts_pending (
  email text primary key check (email <> '' and email = lower(btrim(email))),
  legacy_count integer not null check (legacy_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.legacy_counts_pending enable row level security;
revoke all on public.legacy_counts_pending from anon, authenticated;
-- An admin signs in as "authenticated" too, so reading is granted to that role
-- and the policy lets only admins see a row.
grant select on public.legacy_counts_pending to authenticated;

drop policy if exists "only admins read pending legacy counts" on public.legacy_counts_pending;
create policy "only admins read pending legacy counts"
  on public.legacy_counts_pending for select
  to authenticated
  using (public.is_admin(auth.uid()));

create or replace function public.tidy_legacy_count_pending()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.email := lower(btrim(new.email));
  if tg_op = 'UPDATE' and (new.email, new.legacy_count) is distinct from (old.email, old.legacy_count) then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists tidy_legacy_count_pending on public.legacy_counts_pending;
create trigger tidy_legacy_count_pending
  before insert or update on public.legacy_counts_pending
  for each row execute function public.tidy_legacy_count_pending();

-- 2. A new profile starts with its count. This runs before the row is saved,
--    so the number is there for the member's very first read.
create or replace function public.start_with_legacy_count()
returns trigger
language plpgsql
security definer
set search_path = public
set lock_timeout = '1s'
as $$
declare
  v_count integer;
begin
  select p.legacy_count into v_count
  from auth.users u
  join public.legacy_counts_pending p on p.email = lower(btrim(u.email))
  where u.id = new.id;

  new.legacy_starting_count := greatest(new.legacy_starting_count, v_count);
  return new;
exception when others then
  -- A count never gets in the way of a sign up.
  raise warning 'start_with_legacy_count failed for %: %', new.id, sqlerrm;
  return new;
end;
$$;

revoke all on function public.start_with_legacy_count() from public;

drop trigger if exists start_with_legacy_count on public.profiles;
create trigger start_with_legacy_count
  before insert on public.profiles
  for each row execute function public.start_with_legacy_count();

-- 3. A count loaded after the member already signed up.
create or replace function public.apply_legacy_count_pending()
returns trigger
language plpgsql
security definer
set search_path = public
set lock_timeout = '1s'
as $$
begin
  -- Lets this one update past enforce_legacy_starting_count_admin_only. It is
  -- off again right after, and a failure puts it back by itself.
  perform set_config('docsfitness.applying_legacy_count', 'on', true);
  update public.profiles
  set legacy_starting_count = new.legacy_count
  where id in (select u.id from auth.users u where lower(btrim(u.email)) = new.email)
    and legacy_starting_count < new.legacy_count;
  perform set_config('docsfitness.applying_legacy_count', 'off', true);
  return null;
exception when others then
  -- The count stays on the list. Loading it again tries again.
  raise warning 'apply_legacy_count_pending failed: %', sqlerrm;
  return null;
end;
$$;

revoke all on function public.apply_legacy_count_pending() from public;

drop trigger if exists apply_legacy_count_pending on public.legacy_counts_pending;
create trigger apply_legacy_count_pending
  after insert or update on public.legacy_counts_pending
  for each row execute function public.apply_legacy_count_pending();

-- 4. The guard on legacy_starting_count, as before, except that it lets the
--    update in step 3 through. Nothing a browser can call can turn that
--    setting on.
create or replace function public.enforce_legacy_starting_count_admin_only()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.legacy_starting_count is distinct from old.legacy_starting_count and not public.is_admin(auth.uid())
     and coalesce(current_setting('docsfitness.applying_legacy_count', true), '') <> 'on' then
    new.legacy_starting_count := old.legacy_starting_count;
  end if;
  return new;
end;
$$;

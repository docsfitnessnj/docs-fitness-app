-- ============================================================================
-- migration_064: keep every attempt (CHECKPOINT 8 TUNE UP 17)
-- ============================================================================
-- Run this AFTER the app update is merged and live. Safe to run more than
-- once. It does not delete a row or change what any member logged.
--
-- Until now a member could only have one saved log per weekday workout and
-- one per Deck of WODs card. This removes those two limits, so every attempt
-- is kept as its own row.

-- 1. Remove the one log per workout and one log per card limits.
do $$
declare
  c record;
begin
  for c in
    select conrelid::regclass as table_name, conname
    from pg_constraint
    where contype = 'u'
      and conrelid in ('public.wod_completions'::regclass, 'public.deck_completions'::regclass)
  loop
    execute format('alter table %s drop constraint %I', c.table_name, c.conname);
  end loop;
end $$;

-- 2. The limits also made lookups fast. These keep them fast.
create index if not exists wod_completions_user_day_idx on public.wod_completions (user_id, day_key);
create index if not exists deck_completions_user_card_idx on public.deck_completions (user_id, card_id);

-- 3. A second attempt logged between the app update and this script was saved
--    under a temporary name such as 'mon#<its own id>', which the old limit
--    allowed. This gives those rows their normal name.
update public.wod_completions set day_key = split_part(day_key, '#', 1) where position('#' in day_key) > 0;
update public.deck_completions set card_id = split_part(card_id, '#', 1) where position('#' in card_id) > 0;

-- 4. An app still open on the old version edits and deletes by day or card,
--    which could now mean several attempts at once. From a member's app, one
--    request may only ever change or delete one attempt.
create or replace function public.one_attempt_at_a_time()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.role() = 'authenticated' and (select count(*) from changed_rows) > 1 then
    raise exception 'Please close and reopen the app, then try again.';
  end if;
  return null;
end;
$$;

drop trigger if exists one_attempt_per_update on public.wod_completions;
create trigger one_attempt_per_update
  after update on public.wod_completions
  referencing old table as changed_rows
  for each statement execute function public.one_attempt_at_a_time();

drop trigger if exists one_attempt_per_delete on public.wod_completions;
create trigger one_attempt_per_delete
  after delete on public.wod_completions
  referencing old table as changed_rows
  for each statement execute function public.one_attempt_at_a_time();

drop trigger if exists one_attempt_per_update on public.deck_completions;
create trigger one_attempt_per_update
  after update on public.deck_completions
  referencing old table as changed_rows
  for each statement execute function public.one_attempt_at_a_time();

drop trigger if exists one_attempt_per_delete on public.deck_completions;
create trigger one_attempt_per_delete
  after delete on public.deck_completions
  referencing old table as changed_rows
  for each statement execute function public.one_attempt_at_a_time();

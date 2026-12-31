-- ============================================================================
-- migration_079: Doc's own checklist on WEEKLY RELEASES, admin only.
--
-- One row is one day bubble Doc has ticked. No row means not ticked, so every
-- week starts empty. Nothing about videos, releases or what members see reads
-- it. It adds one new table and changes nothing else.
--
-- Safe to run once, and safe to run again.
-- ============================================================================

create table if not exists public.scheduled_week_ticks (
  week_id uuid not null references public.scheduled_weeks (id) on delete cascade,
  slot text not null check (slot in ('mon', 'tue', 'cow', 'thu', 'fri')),
  ticked_at timestamptz not null default now(),
  primary key (week_id, slot)
);

alter table public.scheduled_week_ticks enable row level security;
revoke all on public.scheduled_week_ticks from anon, authenticated;
-- An admin signs in as "authenticated" too, so the role gets the table and the
-- policy lets only an admin through.
grant select, insert, delete on public.scheduled_week_ticks to authenticated;

drop policy if exists "only admins use the weekly checklist" on public.scheduled_week_ticks;
create policy "only admins use the weekly checklist"
  on public.scheduled_week_ticks for all
  to authenticated
  using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

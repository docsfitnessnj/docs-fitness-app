-- ============================================================================
-- migration_078: SOMBLE CANCELLED, Doc's own tick on the Switchover list.
--
-- Adds switchover_list.somble_cancelled_at and one admin only function that
-- sets or clears it. The table's admin only access is unchanged, and nothing
-- about matching, trials, discounts or pack credits reads this column.
-- Uploading the list again now keeps the ticks; that upload is otherwise the
-- same as before.
--
-- Safe to run once, and safe to run again.
-- ============================================================================

begin;

alter table public.switchover_list add column if not exists somble_cancelled_at timestamptz;

create or replace function public.admin_switchover_set_somble_cancelled(p_row_id uuid, p_cancelled boolean)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_at timestamptz;
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'FORBIDDEN';
  end if;

  update public.switchover_list
  set somble_cancelled_at = case when p_cancelled then coalesce(somble_cancelled_at, now()) end
  where id = p_row_id
  returning somble_cancelled_at into v_at;
  if not found then
    raise exception 'NOT_FOUND';
  end if;
  return v_at;
end;
$$;

revoke execute on function public.admin_switchover_set_somble_cancelled(uuid, boolean) from public, anon;
grant execute on function public.admin_switchover_set_somble_cancelled(uuid, boolean) to authenticated;

-- One more column at the end. Its shape changes, so it has to be dropped first.
drop function if exists public.admin_switchover_status();
create or replace function public.admin_switchover_status()
returns table (
  id uuid,
  email text,
  name text,
  type text,
  paid_through date,
  discount text,
  credits integer,
  linked_user_id uuid,
  linked_display_name text,
  done boolean,
  done_at timestamptz,
  created_at timestamptz,
  signup_status text,
  somble_cancelled_at timestamptz
)
language sql
security definer
set search_path = public
stable
as $$
  select
    sl.id,
    sl.email,
    sl.name,
    sl.type,
    sl.paid_through,
    sl.discount,
    sl.credits,
    sl.linked_user_id,
    lp.display_name as linked_display_name,
    sl.done,
    sl.done_at,
    sl.created_at,
    case
      when sl.done then 'done'
      when sl.linked_user_id is not null then 'signed_up'
      when exists (select 1 from auth.users u where lower(u.email) = sl.email) then 'signed_up'
      else 'not_signed_up'
    end as signup_status,
    sl.somble_cancelled_at
  from public.switchover_list sl
  left join public.profiles lp on lp.id = sl.linked_user_id
  where public.is_admin(auth.uid())
  order by sl.created_at asc;
$$;
grant execute on function public.admin_switchover_status() to authenticated;

create or replace function public.admin_switchover_replace_pending(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
  v_ticks jsonb;
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'FORBIDDEN';
  end if;

  -- The rows below are replaced, so Doc's own SOMBLE CANCELLED ticks are
  -- remembered first and put back on the same email and type.
  select coalesce(jsonb_agg(jsonb_build_object('email', email, 'type', type, 'at', somble_cancelled_at)), '[]'::jsonb)
  into v_ticks
  from public.switchover_list
  where done = false and somble_cancelled_at is not null;

  delete from public.switchover_list where done = false;

  insert into public.switchover_list (email, name, type, paid_through, discount, credits)
  select
    lower(trim(r ->> 'email')),
    trim(r ->> 'name'),
    r ->> 'type',
    case when coalesce(r ->> 'paid_through', '') <> '' then (r ->> 'paid_through')::date else null end,
    coalesce(r ->> 'discount', 'none'),
    case when coalesce(r ->> 'credits', '') <> '' then (r ->> 'credits')::integer else null end
  from jsonb_array_elements(p_rows) as r
  on conflict (email, type) do update set
    name = excluded.name,
    paid_through = excluded.paid_through,
    discount = excluded.discount,
    credits = excluded.credits,
    updated_at = now()
  where switchover_list.done = false;

  update public.switchover_list sl
  set somble_cancelled_at = (t ->> 'at')::timestamptz
  from jsonb_array_elements(v_ticks) as t
  where sl.email = t ->> 'email' and sl.type = t ->> 'type' and sl.somble_cancelled_at is null;

  select count(*) into v_count from public.switchover_list where done = false;
  return v_count;
end;
$$;
grant execute on function public.admin_switchover_replace_pending(jsonb) to authenticated;

commit;

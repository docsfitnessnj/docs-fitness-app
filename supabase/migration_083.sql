-- ============================================================================
-- migration_083: ADD A CLASS, a class that happens only once. Admin only.
--
-- The CLASS ROSTER screen calls admin_add_one_time_class. It makes a class
-- template with no weekdays, so the class never repeats, and one real session
-- from it. Everything else (booking, canceling, reminders, the roster) already
-- works from the session, so nothing else changes.
--
-- Safe to run once, and safe to run again. It touches no existing class.
-- ============================================================================

create or replace function public.admin_add_one_time_class(
  p_class_name text,
  p_class_type text,
  p_date date,
  p_start_time time,
  p_capacity integer default 50
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := btrim(coalesce(p_class_name, ''));
  v_pilates boolean := p_class_type = 'Group Mat Pilates';
  v_capacity integer := p_capacity;
  v_price integer;
  v_price_id text;
  v_key text;
  v_id uuid;
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'FORBIDDEN: only an admin may add a class.';
  end if;
  if v_name = '' or length(v_name) > 60 then
    raise exception 'BAD_NAME: Enter a class name, 60 letters or fewer.';
  end if;
  if p_class_type is null
    or p_class_type not in ('Kettlebell Strength', 'Kettlebell Cardio', 'Hybrid', 'Group Mat Pilates') then
    raise exception 'BAD_TYPE: Pick a class type.';
  end if;
  if p_date is null or p_start_time is null
    or ((p_date + p_start_time) at time zone 'America/New_York') <= now() then
    raise exception 'BAD_TIME: Pick a date and time that are still ahead.';
  end if;

  -- Pilates keeps its own rules: everyone pays its price, and it has no limit.
  if v_pilates then
    v_capacity := null;
    select price_cents, stripe_price_id into v_price, v_price_id
    from public.class_templates where class_key = 'pilates-wed-830a';
    v_price := coalesce(v_price, 2000);
  elsif v_capacity is null or v_capacity < 1 or v_capacity > 500 then
    raise exception 'BAD_CAPACITY: Capacity must be a number from 1 to 500.';
  end if;

  -- The same class at the same time always gets the same key, so a second tap
  -- can never add it twice.
  v_key := 'once-' || to_char(p_date, 'YYYY-MM-DD') || '-' || to_char(p_start_time, 'HH24MI')
    || '-' || left(md5(lower(v_name)), 8);

  insert into public.class_templates
    (class_key, class_name, class_type, start_time_local, weekdays, default_capacity, is_guest_class, price_cents, stripe_price_id, active)
  values
    (v_key, v_name, p_class_type, p_start_time, '{}'::smallint[], v_capacity, v_pilates, v_price, v_price_id, false)
  on conflict (class_key) do nothing;

  insert into public.class_sessions
    (class_key, session_date, start_time_local, class_name, class_type, capacity, is_guest_class, price_cents, stripe_price_id)
  values
    (v_key, p_date, p_start_time, v_name, p_class_type, v_capacity, v_pilates, v_price, v_price_id)
  on conflict (class_key, session_date) do nothing
  returning id into v_id;

  if v_id is null then
    raise exception 'ALREADY_ADDED: That class is already on the schedule. If it was canceled, restore it from the roster.';
  end if;
  return v_id;
end;
$$;

revoke all on function public.admin_add_one_time_class(text, text, date, time, integer) from public, anon;
grant execute on function public.admin_add_one_time_class(text, text, date, time, integer) to authenticated;

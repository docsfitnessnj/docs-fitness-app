-- MONTHLY UNLIMITED THAT STARTS LATER. Run this after migration_073.
--
-- A member moving over from Somble has a Monthly Unlimited subscription that
-- Stripe calls trialing until the date they are already paid through. They are
-- full members the whole time, but book_class only accepted active, so the app
-- showed SIGN UP and the server refused. trialing now counts like active here.
-- Every other status, and every other payment method, is unchanged.
--
-- Safe to run more than once.

create or replace function public.book_class(
  p_session_id uuid,
  p_payment_method text,
  p_user_id uuid default null,
  p_stripe_checkout_session_id text default null
)
returns public.class_bookings
language plpgsql
security definer
set search_path = public
as $$
declare
  effective_user_id uuid;
  session_row public.class_sessions;
  booked_count integer;
  existing_booking_id uuid;
  result_row public.class_bookings;
begin
  if p_payment_method in ('drop_in_paid', 'pilates_paid') then
    if auth.role() <> 'service_role' then
      raise exception 'FORBIDDEN: % may only be booked by a confirmed server-side payment.', p_payment_method;
    end if;
    if p_user_id is null then
      raise exception 'MISSING_USER: a service-role booking must specify p_user_id.';
    end if;
    effective_user_id := p_user_id;
  else
    effective_user_id := auth.uid();
    if effective_user_id is null then
      raise exception 'NOT_AUTHENTICATED';
    end if;
  end if;

  -- Row lock first — every concurrent booker of this exact session
  -- serializes here before anyone reads booked_count.
  select * into session_row from public.class_sessions where id = p_session_id for update;
  if session_row.id is null then
    raise exception 'SESSION_NOT_FOUND';
  end if;
  if session_row.canceled then
    raise exception 'CLASS_CANCELED: this class was canceled.';
  end if;

  select id into existing_booking_id
  from public.class_bookings
  where session_id = p_session_id and user_id = effective_user_id and status = 'booked';
  if existing_booking_id is not null then
    raise exception 'ALREADY_BOOKED';
  end if;

  -- For every payment method, a paid one from stripe-webhook too, which then
  -- refunds it.
  if session_row.start_at <= now() then
    raise exception 'CLASS_STARTED: this class has already started.';
  end if;

  select count(*) into booked_count from public.class_bookings where session_id = p_session_id and status = 'booked';
  if session_row.capacity is not null and booked_count >= session_row.capacity then
    raise exception 'CLASS_FULL';
  end if;

  if p_payment_method = 'unlimited' then
    if not (
      public.is_admin(effective_user_id)
      or exists (
        select 1 from public.subscriptions
        where user_id = effective_user_id and plan = 'in_person_monthly' and status in ('active', 'trialing')
      )
    ) then
      raise exception 'NOT_ELIGIBLE: no active Monthly Unlimited subscription.';
    end if;
  elsif p_payment_method = 'pack_credit' then
    -- Spends a credit for THIS caller via the existing, auth.uid()-scoped
    -- RPC from migration_019 — raises on its own if there's no eligible
    -- pack, which this function lets propagate (no booking row is created).
    perform public.use_class_pack_credit();
  elsif p_payment_method = 'first_class_free' then
    if session_row.is_guest_class then
      raise exception 'NOT_ELIGIBLE: first class free does not apply to Pilates.';
    end if;
    -- For true first timers only: any booking ever made counts, past or
    -- upcoming, cancelled or not, however it was paid. The one exception is
    -- a free first class that was cancelled. ClassBookingContext asks the
    -- same question before it offers the free class.
    if exists (
      select 1 from public.class_bookings
      where user_id = effective_user_id
        and not (payment_method = 'first_class_free' and status = 'cancelled')
    ) then
      raise exception 'ALREADY_USED: the first class free offer is for a first booking only.';
    end if;
  end if;
  -- drop_in_paid / pilates_paid: no further eligibility check needed here
  -- — Stripe has already been paid, and the service-role gate above is the
  -- real guard; the partial unique index class_bookings_one_first_class_free_held_idx
  -- is the final backstop against a race on the first_class_free branch
  -- regardless of the exists() check above.

  insert into public.class_bookings (session_id, user_id, payment_method, stripe_checkout_session_id)
  values (p_session_id, effective_user_id, p_payment_method, p_stripe_checkout_session_id)
  returning * into result_row;

  return result_row;
end;
$$;

grant execute on function public.book_class(uuid, text, uuid, text) to authenticated;

-- The waitlist is not used by the app today. It had the same check, so it gets
-- the same answer.
create or replace function public.join_waitlist(p_session_id uuid, p_payment_method text)
returns public.class_waitlist
language plpgsql
security definer
set search_path = public
as $$
declare
  effective_user_id uuid := auth.uid();
  session_row public.class_sessions;
  booked_count integer;
  result_row public.class_waitlist;
begin
  if effective_user_id is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  if p_payment_method not in ('unlimited', 'pack_credit') then
    raise exception 'INVALID_PAYMENT_METHOD: only unlimited or pack_credit members can join a waitlist.';
  end if;

  select * into session_row from public.class_sessions where id = p_session_id;
  if session_row.id is null then
    raise exception 'SESSION_NOT_FOUND';
  end if;
  if session_row.is_guest_class or session_row.capacity is null then
    raise exception 'NOT_ELIGIBLE: this class has no waitlist.';
  end if;

  if p_payment_method = 'unlimited' then
    if not (
      public.is_admin(effective_user_id)
      or exists (select 1 from public.subscriptions where user_id = effective_user_id and plan = 'in_person_monthly' and status in ('active', 'trialing'))
    ) then
      raise exception 'NOT_ELIGIBLE: no active Monthly Unlimited subscription.';
    end if;
  else
    if not exists (
      select 1 from public.class_packs
      where user_id = effective_user_id and credits_remaining > 0 and expires_at > now()
    ) then
      raise exception 'NOT_ELIGIBLE: no class pack credits available.';
    end if;
  end if;

  select count(*) into booked_count from public.class_bookings where session_id = p_session_id and status = 'booked';
  if session_row.capacity is not null and booked_count < session_row.capacity then
    raise exception 'NOT_FULL: this class still has room — book it directly.';
  end if;

  if exists (select 1 from public.class_bookings where session_id = p_session_id and user_id = effective_user_id and status = 'booked') then
    raise exception 'ALREADY_BOOKED';
  end if;

  insert into public.class_waitlist (session_id, user_id, payment_method)
  values (p_session_id, effective_user_id, p_payment_method)
  returning * into result_row;

  return result_row;
end;
$$;

grant execute on function public.join_waitlist(uuid, text) to authenticated;

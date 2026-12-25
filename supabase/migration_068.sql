-- CHECKPOINT 8 UX ROUND 10 (migration_068). Run it BEFORE merging. It works
-- with the version of the app from before this round, and is safe to run twice.
--
-- 1. A free first class that was cancelled no longer counts, so a first timer
--    who cancels before class can book it again. Nobody can hold two at once.
-- 2. book_class() gives the free first class only to an account with no other
--    booking, ever.
-- 3. cancel_class_booking() refuses a class that has already started.
--
-- No existing row is changed.

create unique index if not exists class_bookings_one_first_class_free_held_idx
  on public.class_bookings (user_id)
  where payment_method = 'first_class_free' and status = 'booked';
drop index if exists public.class_bookings_one_first_class_free_ever_idx;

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

  select id into existing_booking_id
  from public.class_bookings
  where session_id = p_session_id and user_id = effective_user_id and status = 'booked';
  if existing_booking_id is not null then
    raise exception 'ALREADY_BOOKED';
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
        where user_id = effective_user_id and plan = 'in_person_monthly' and status = 'active'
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

create or replace function public.cancel_class_booking(p_booking_id uuid)
returns table (payment_method text, needs_stripe_refund boolean, stripe_checkout_session_id text)
language plpgsql
security definer
set search_path = public
as $$
declare
  booking_row public.class_bookings;
  session_row public.class_sessions;
  settings_row public.class_booking_settings;
  next_waiter public.class_waitlist;
  promoted_booking public.class_bookings;
  pack_spent boolean;
begin
  select * into booking_row from public.class_bookings where id = p_booking_id and user_id = auth.uid() and status = 'booked';
  if booking_row.id is null then
    raise exception 'NOT_FOUND';
  end if;

  select * into session_row from public.class_sessions where id = booking_row.session_id for update;

  if now() >= session_row.start_at then
    raise exception 'CLASS_STARTED';
  end if;

  select * into settings_row from public.class_booking_settings where id = 1;
  if settings_row.enforce_cutoff and session_row.start_at is not null
     and now() > (session_row.start_at - (settings_row.cutoff_hours || ' hours')::interval) then
    raise exception 'CUTOFF_PASSED';
  end if;

  update public.class_bookings set status = 'cancelled', cancelled_at = now() where id = p_booking_id;

  if booking_row.payment_method = 'pack_credit' then
    perform public.refund_class_pack_credit();
  end if;

  -- A spot just freed on a capped session — promote the longest-waiting
  -- eligible waitlist entry, if any. Pilates (uncapped) never has a
  -- waitlist to promote from in the first place.
  if session_row.capacity is not null then
    select * into next_waiter
    from public.class_waitlist
    where session_id = booking_row.session_id and status = 'waiting'
    order by created_at asc
    limit 1
    for update;

    if next_waiter.id is not null then
      if next_waiter.payment_method = 'pack_credit' then
        pack_spent := public._promote_waitlist_spend_pack_credit(next_waiter.user_id);
      else
        pack_spent := true; -- unlimited: nothing to spend
      end if;

      -- Only actually promote if the credit spend succeeded (or wasn't
      -- needed) — a waitlisted member whose pack lapsed between joining
      -- and now simply stays on the waitlist for the NEXT cancellation,
      -- rather than ever being booked without having paid for it.
      if pack_spent then
        insert into public.class_bookings (session_id, user_id, payment_method)
        values (next_waiter.session_id, next_waiter.user_id, next_waiter.payment_method)
        returning * into promoted_booking;
        update public.class_waitlist set status = 'promoted' where id = next_waiter.id;
      end if;
    end if;
  end if;

  return query select
    booking_row.payment_method,
    booking_row.payment_method in ('drop_in_paid', 'pilates_paid'),
    booking_row.stripe_checkout_session_id;
end;
$$;

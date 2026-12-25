-- CHECKPOINT 8 UX ROUND 12 (migration_069). Run it AFTER merging, once the
-- "Deploy Supabase Edge Functions" run for the merge is green: canceling a class
-- calls a new email function and a new way into the refund function. It is safe
-- to run twice.
--
-- 1. The schedule can see that a class is canceled, and nobody can book one.
-- 2. Canceling a class cancels every booking on it, puts pack credits and free
--    first classes back, asks for card refunds, and tells everyone.
-- 3. A canceled class can be restored until it starts.
--
-- No existing row is changed.

-- CHECKPOINT 8 UX ROUND 12 (migration_069): a class the gym cancels.
-- cancel_count goes up by one each time a class is canceled, and the bookings
-- that cancellation took with it carry the same number. That is how restoring a
-- class knows exactly who to tell, and why nothing is ever sent twice.
alter table public.class_sessions
  add column if not exists canceled boolean not null default false;
alter table public.class_sessions
  add column if not exists cancel_count integer not null default 0;
alter table public.class_bookings
  add column if not exists class_cancel_number integer;
-- Set when a canceled class owes this booking its money back, and when the
-- refund-booking function has actually sent it.
alter table public.class_bookings
  add column if not exists refund_due_at timestamptz;
alter table public.class_bookings
  add column if not exists refunded_at timestamptz;

drop function if exists public.class_sessions_with_availability(date);
create function public.class_sessions_with_availability(through_date date default null)
returns table (
  id uuid,
  class_key text,
  session_date date,
  start_at timestamptz,
  class_name text,
  class_type text,
  location_name text,
  capacity integer,
  is_guest_class boolean,
  price_cents integer,
  stripe_price_id text,
  booked_count integer,
  waiting_count integer,
  canceled boolean
)
language sql
security definer
set search_path = public
stable
as $$
  select
    cs.id,
    cs.class_key,
    cs.session_date,
    cs.start_at,
    cs.class_name,
    cs.class_type,
    cs.location_name,
    cs.capacity,
    cs.is_guest_class,
    cs.price_cents,
    cs.stripe_price_id,
    coalesce(b.cnt, 0)::integer as booked_count,
    coalesce(w.cnt, 0)::integer as waiting_count,
    cs.canceled
  from public.class_sessions cs
  left join (
    select session_id, count(*) as cnt from public.class_bookings where status = 'booked' group by session_id
  ) b on b.session_id = cs.id
  left join (
    select session_id, count(*) as cnt from public.class_waitlist where status = 'waiting' group by session_id
  ) w on w.session_id = cs.id
  where cs.session_date >= current_date
    and cs.session_date <= coalesce(through_date, current_date + 21)
  order by cs.session_date, cs.start_at;
$$;

grant execute on function public.class_sessions_with_availability(date) to authenticated;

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

  -- Checked again now that the class is locked: if the gym canceled the class
  -- while this was waiting, the credit has already gone back once.
  update public.class_bookings set status = 'cancelled', cancelled_at = now()
  where id = p_booking_id and status = 'booked';
  if not found then
    raise exception 'NOT_FOUND';
  end if;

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

drop trigger if exists class_bookings_notify_cancelled on public.class_bookings;
create trigger class_bookings_notify_cancelled
  after update on public.class_bookings
  for each row
  -- A canceled class sends its own email to everyone at once instead.
  when (old.status = 'booked' and new.status = 'cancelled' and new.class_cancel_number is null)
  execute function public.notify_booking_cancelled();

-- What a canceled class does with each way of paying, in the same words as
-- CANCEL_LINES in useClassBooking.ts and classCancelLineFor in bookingEmails.ts.
create or replace function public.class_cancel_line(p_payment_method text)
returns text
language sql
immutable
as $$
  select case p_payment_method
    when 'pack_credit' then 'Your class credit goes back on your pack.'
    when 'drop_in_paid' then 'You''ll get a full refund to your card.'
    when 'pilates_paid' then 'You''ll get a full refund to your card.'
    when 'first_class_free' then 'Your free first class goes back on your account.'
    else 'Your spot opens up for someone else.'
  end;
$$;

-- Asks the refund-booking function for every refund a canceled class still
-- owes. Called when a class is canceled and again every 10 minutes, so a
-- refund that could not be sent the first time is not forgotten. Stripe never
-- refunds the same payment twice, however often this asks.
create or replace function public.request_class_refunds()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_secret text;
  b record;
begin
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'db_webhook_secret';
  if v_secret is null then
    return;
  end if;
  for b in
    select id from public.class_bookings
    where refund_due_at > now() - interval '7 days'
      and refunded_at is null
      and stripe_checkout_session_id is not null
  loop
    perform net.http_post(
      url := 'https://qooezwnskaqvmquydijg.supabase.co/functions/v1/refund-booking',
      body := jsonb_build_object('bookingId', b.id),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret)
    );
  end loop;
exception when others then
  raise warning 'request_class_refunds: could not dispatch (%)', sqlerrm;
end;
$$;

revoke execute on function public.request_class_refunds() from public, anon, authenticated;

-- One email to everyone a class cancellation took off the list, either that
-- the class is canceled or that it is back on.
create or replace function public.email_class_change(p_session_id uuid, p_cancel_number integer, p_change text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_secret text;
begin
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'db_webhook_secret';
  if v_secret is null then
    return;
  end if;
  perform net.http_post(
    url := 'https://qooezwnskaqvmquydijg.supabase.co/functions/v1/send-class-change-email',
    body := jsonb_build_object('session_id', p_session_id, 'cancel_number', p_cancel_number, 'change', p_change),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret)
  );
exception when others then
  raise warning 'email_class_change: could not dispatch % for class % (%)', p_change, p_session_id, sqlerrm;
end;
$$;

revoke execute on function public.email_class_change(uuid, integer, text) from public, anon, authenticated;

-- Cancels the class and makes everyone booked on it whole, all or nothing.
-- The row lock is the same one book_class() and cancel_class_booking() take,
-- so a booking made at the same moment is either included here or refused.
create or replace function public.admin_cancel_class_session(p_session_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.class_sessions;
  v_class text;
  v_number integer;
  v_urgent boolean;
  b record;
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'FORBIDDEN: only an admin may cancel a class.';
  end if;
  select * into v_session from public.class_sessions where id = p_session_id for update;
  if v_session.id is null then
    raise exception 'NOT_FOUND: that class session does not exist.';
  end if;
  if v_session.canceled then
    raise exception 'ALREADY_CANCELED: this class is already canceled.';
  end if;

  v_number := v_session.cancel_count + 1;
  update public.class_sessions set canceled = true, cancel_count = v_number where id = p_session_id;

  v_class := v_session.class_name || ' on ' || (select r.class_label from public.class_reminder_for(v_session.start_at) r);
  -- Quiet hours hold this until 6 AM, unless the class would be over by then.
  v_urgent := public.compute_push_scheduled_for(false, now()) >= v_session.start_at;

  -- Not sent yet, and no longer true.
  update public.push_outbox set status = 'canceled'
  where status = 'pending' and dedupe_key like 'class_restored:' || p_session_id::text || ':%';

  for b in
    update public.class_bookings
    set status = 'cancelled', cancelled_at = now(), class_cancel_number = v_number,
        refund_due_at = case when payment_method in ('drop_in_paid', 'pilates_paid') then now() end
    where session_id = p_session_id and status = 'booked'
    returning user_id, payment_method
  loop
    if b.payment_method = 'pack_credit' then
      -- The pack that runs out first, the same one a booking spends from. One
      -- that ran out since the booking still gets its credit if it is all
      -- there is.
      update public.class_packs
      set credits_remaining = credits_remaining + 1
      where id = (
        select cp.id from public.class_packs cp
        where cp.user_id = b.user_id and cp.credits_remaining < cp.total_credits
        order by cp.expires_at <= now(), abs(extract(epoch from cp.expires_at - now()))
        limit 1
        for update
      );
    end if;

    perform public.enqueue_push(
      b.user_id, 'class_canceled', 'Class Canceled',
      v_class || ' is canceled. ' || public.class_cancel_line(b.payment_method),
      'class', 'class_canceled:' || p_session_id::text || ':' || v_number,
      'class_changes', v_urgent, null, now()
    );
  end loop;

  if exists (select 1 from public.class_bookings where session_id = p_session_id and class_cancel_number = v_number) then
    perform public.request_class_refunds();
    perform public.email_class_change(p_session_id, v_number, 'canceled');
    begin
      perform public.process_push_outbox_if_due();
    exception when others then
      raise warning 'admin_cancel_class_session: immediate dispatch failed for % (%)', p_session_id, sqlerrm;
    end;
  end if;
end;
$$;

grant execute on function public.admin_cancel_class_session(uuid) to authenticated;

-- Puts a canceled class back on the schedule. Nobody is rebooked or charged;
-- everyone the cancellation took off the list is told they can book again.
create or replace function public.admin_restore_class_session(p_session_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.class_sessions;
  v_class text;
  v_urgent boolean;
  b record;
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'FORBIDDEN: only an admin may restore a class.';
  end if;
  select * into v_session from public.class_sessions where id = p_session_id for update;
  if v_session.id is null then
    raise exception 'NOT_FOUND: that class session does not exist.';
  end if;
  if not v_session.canceled then
    raise exception 'NOT_CANCELED: this class is not canceled.';
  end if;
  if v_session.start_at <= now() then
    raise exception 'CLASS_STARTED: this class has already started.';
  end if;

  update public.class_sessions set canceled = false where id = p_session_id;

  v_class := v_session.class_name || ' on ' || (select r.class_label from public.class_reminder_for(v_session.start_at) r);
  v_urgent := public.compute_push_scheduled_for(false, now()) >= v_session.start_at;

  update public.push_outbox set status = 'canceled'
  where status = 'pending' and dedupe_key like 'class_canceled:' || p_session_id::text || ':%';

  for b in
    select user_id from public.class_bookings
    where session_id = p_session_id and class_cancel_number = v_session.cancel_count
  loop
    perform public.enqueue_push(
      b.user_id, 'class_restored', 'Class Is Back On',
      v_class || ' is back on. Book again if you can make it.',
      'class', 'class_restored:' || p_session_id::text || ':' || v_session.cancel_count,
      'class_changes', v_urgent, null, now()
    );
  end loop;

  if exists (select 1 from public.class_bookings where session_id = p_session_id and class_cancel_number = v_session.cancel_count) then
    perform public.email_class_change(p_session_id, v_session.cancel_count, 'restored');
    begin
      perform public.process_push_outbox_if_due();
    exception when others then
      raise warning 'admin_restore_class_session: immediate dispatch failed for % (%)', p_session_id, sqlerrm;
    end;
  end if;
end;
$$;

grant execute on function public.admin_restore_class_session(uuid) to authenticated;

-- A new time is still announced here. A canceled class no longer is.
create or replace function public.notify_class_session_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  b record;
  v_label text;
  v_stamp text := extract(epoch from now())::bigint::text;
begin
  if new.canceled = false and (new.session_date <> old.session_date or new.start_time_local <> old.start_time_local) then
    v_label := to_char(new.start_at at time zone 'America/New_York', 'FMDay FMHH12:MI AM');
    for b in select user_id from public.class_bookings where session_id = new.id and status = 'booked' loop
      perform public.enqueue_push(
        b.user_id, 'class_changed', 'Class Time Changed',
        'Your class moved to ' || v_label || '. See you then.',
        'class', 'class_changed:' || new.id::text || ':' || v_stamp,
        'class_changes', false, null, now()
      );
    end loop;
  end if;
  return new;
end;
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if not exists (select 1 from cron.job where jobname = 'request-class-refunds') then
      perform cron.schedule(
        'request-class-refunds',
        '*/10 * * * *',
        $cron$select public.request_class_refunds();$cron$
      );
    end if;
  end if;
end;
$$;

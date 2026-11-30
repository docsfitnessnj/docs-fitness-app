-- Doc's Fitness -- migration 040
-- ============================================================================
-- Round 76: EMAIL -- class booking and cancellation emails. Four new sends,
-- all through the existing Resend setup (_shared/resend.ts), the existing
-- shared email layout (_shared/emailLayout.ts), and EMAIL TEST MODE
-- (email_settings.mode, migration_033.sql) exactly like every other
-- member-facing email this app already sends: a member booking
-- confirmation, a member cancellation confirmation, an owner booking
-- alert, and an owner cancellation alert.
--
-- ARCHITECTURE: two new, purely additive row-level triggers on
-- class_bookings -- AFTER INSERT (a booking was created) and AFTER UPDATE
-- (a booking's status flipped from 'booked' to 'cancelled') -- dispatching
-- to two new Edge Functions (send-booking-email, send-cancellation-email)
-- over pg_net, the IDENTICAL dispatch shape migration_033.sql's own
-- handle_new_user()/release_scheduled_weeks_if_due() already established
-- (read the shared db_webhook_secret from Vault, net.http_post with that
-- secret as the x-webhook-secret header, the whole call wrapped in its own
-- `begin ... exception when others ...` block so a missing/broken
-- pg_net/Vault setup can only ever skip the email side effect, never block
-- or roll back the real booking/cancellation write that already committed
-- by the time the AFTER trigger fires). Both Edge Functions re-derive
-- every fact they need (class name/time/capacity, the member's own tier,
-- the real pack-credit count, the real dollar amount paid) via their OWN
-- live queries against a freshly-passed `booking_id` -- the exact same
-- "pass only an id, re-query everything live" shape
-- send-weekly-release-email already uses for `week_id` -- rather than
-- trying to carry a snapshot of fast-moving state through the trigger's
-- own payload, which would risk staleness for no real benefit (pg_net's
-- own HTTP delivery is asynchronous, so by the time either Edge Function
-- actually runs, the WHOLE enclosing transaction -- book_class()'s credit
-- spend, or cancel_class_booking()'s own later credit refund -- has
-- already committed, so a live re-query always sees the final, correct
-- state).
--
-- THIS MIGRATION DOES NOT MODIFY book_class() OR cancel_class_booking() IN
-- ANY WAY -- neither function's body, return value, or behavior changes by
-- one byte. The two new triggers are bolted on entirely separately, which
-- is also what makes this mechanism robust against ANY future write to
-- class_bookings that flips a row from booked to cancelled -- not just the
-- one real path that exists today (a member's own self-cancel through
-- cancel_class_booking(), which is hard-scoped to `user_id = auth.uid()`).
-- There is no "Doc removes a member from the CLASS ROSTER" feature
-- anywhere in this app today (confirmed directly by reading
-- AdminRosterScreen.tsx -- it is read-only: a roster list, a capacity
-- editor, and the Pilates revenue card, with no cancel/remove control of
-- any kind) -- this round does not add one, per its own explicit
-- instruction not to touch cancellation logic. The cancellation trigger
-- below derives `canceled_by` from auth.uid() at the moment of the
-- UPDATE: 'Member' when it matches the booking's own user_id (the only
-- real case today), 'Doc' for anything else (a null auth.uid(), meaning a
-- service-role/raw-SQL action with no member JWT context at all, or a
-- different real user's id, meaning some future admin tool acting on
-- someone else's behalf) -- so the exact moment a future round adds a
-- real "Doc removes them" feature (whether as a new admin RPC or a direct
-- table edit), this mechanism reports it correctly with zero further
-- change here.
--
-- IDEMPOTENCY -- "retries and duplicate webhooks must never send twice":
-- no new flag column is needed, because the underlying class_bookings
-- writes are already exactly-once by construction, confirmed directly by
-- reading every path that can reach them:
--   - A duplicate Stripe webhook delivery (drop_in_paid/pilates_paid) is
--     already deduped BEFORE it ever reaches book_class() at all --
--     stripe-webhook/index.ts inserts the real event into stripe_events
--     keyed by Stripe's own event.id (its primary key) and returns early
--     on a redelivery (`{received: true, duplicate: true}`), never
--     calling book_class() a second time for the same event.
--   - A client-side retry of a direct booking (pack_credit / unlimited /
--     first_class_free) hits book_class()'s own pre-existing
--     ALREADY_BOOKED check (a second attempt for the same
--     session_id + user_id with status='booked' already present) before
--     any second row is ever inserted -- so the AFTER INSERT trigger only
--     ever fires once per real booking.
--   - A client-side retry of a cancellation hits cancel_class_booking()'s
--     own pre-existing NOT_FOUND check (its WHERE clause requires
--     status = 'booked' on the row it's looking for) -- a second call for
--     an already-cancelled booking finds nothing and raises before any
--     second UPDATE happens, so the AFTER UPDATE trigger (itself further
--     scoped by `WHEN (OLD.status = 'booked' AND NEW.status =
--     'cancelled')`) only ever fires once per real cancellation.
-- Both of the above are verified directly against a real local Postgres
-- instance in this round's own database-testing pass (see the PR
-- description), not just reasoned about.
--
-- "An email failure must never block, slow, or undo a booking or
-- cancellation": pg_net.http_post() itself is fire-and-forget (it queues
-- the real HTTP call for a background worker and returns almost
-- instantly, never waiting on the Edge Function's own response), and the
-- whole call is wrapped in its own exception handler -- an uncaught
-- exception inside an AFTER trigger would otherwise roll back the entire
-- transaction, including the real booking/cancellation write that already
-- happened earlier in the very same transaction; the exception handler is
-- what prevents that. Verified directly in this round's own local-Postgres
-- testing pass by forcing the dispatch to fail outright (no Vault secret
-- configured) and confirming the real booking/cancellation write still
-- lands exactly as it would otherwise.
--
-- Safe to run once, and safe to re-run.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. notify_booking_created() -- fires once per real booking, covering
-- every payment method through the ONE real insert point (book_class(),
-- migration_023.sql) -- a direct member booking (pack_credit / unlimited /
-- first_class_free, inserted synchronously inside the member's own RPC
-- call) and a webhook-confirmed paid booking (drop_in_paid / pilates_paid,
-- inserted by stripe-webhook's own service-role call to the SAME
-- function) are both just an INSERT into class_bookings -- there is no
-- second insert point anywhere in this schema to also cover.
-- ----------------------------------------------------------------------------
create or replace function public.notify_booking_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_secret text;
begin
  begin
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'db_webhook_secret';
    if v_secret is not null then
      perform net.http_post(
        url := 'https://qooezwnskaqvmquydijg.supabase.co/functions/v1/send-booking-email',
        body := jsonb_build_object('booking_id', new.id),
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret)
      );
    end if;
  exception when others then
    -- A missing pg_net/Vault setup (a fresh local test database, or before
    -- the owner's own one-time Vault step -- see migration_033.sql's own
    -- top comment) must never block a real booking -- the insert this
    -- trigger fires AFTER has already committed by the time this runs.
    raise warning 'notify_booking_created: could not dispatch send-booking-email for booking % (%)', new.id, sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists class_bookings_notify_created on public.class_bookings;
create trigger class_bookings_notify_created
  after insert on public.class_bookings
  for each row
  when (new.status = 'booked')
  execute function public.notify_booking_created();

-- ----------------------------------------------------------------------------
-- 2. notify_booking_cancelled() -- fires once per real cancellation, from
-- ANY write that flips a row from 'booked' to 'cancelled' -- today that is
-- only ever cancel_class_booking() (migration_023.sql, hard-scoped to the
-- booking's own owner), but this trigger is bolted onto the TABLE, not
-- that one function, so it would correctly fire for a future admin-cancel
-- feature too, with zero further change needed here.
-- ----------------------------------------------------------------------------
create or replace function public.notify_booking_cancelled()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_secret text;
  v_canceled_by text;
begin
  -- auth.uid() still reflects whoever's own JWT context initiated the
  -- UPDATE statement that fired this trigger -- `security definer` only
  -- changes the EXECUTING role for permission purposes, never the
  -- session's own auth.uid() (read from request.jwt.claims, a GUC set by
  -- PostgREST per-request, unrelated to which database role actually runs
  -- the function body). cancel_class_booking() is hard-scoped to
  -- `user_id = auth.uid()` in its own WHERE clause, so the only way its
  -- own call ever reaches this trigger at all is with auth.uid() equal to
  -- the booking's own user_id -- 'Member', the only real case today. A
  -- null auth.uid() (a service-role/raw-SQL action with no member JWT
  -- context at all -- e.g. Doc editing the row directly) or any OTHER
  -- real user's id (a hypothetical future admin tool acting on someone
  -- else's behalf) both read as 'Doc'.
  v_canceled_by := case
    when auth.uid() is null then 'Doc'
    when auth.uid() = new.user_id then 'Member'
    else 'Doc'
  end;

  begin
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'db_webhook_secret';
    if v_secret is not null then
      perform net.http_post(
        url := 'https://qooezwnskaqvmquydijg.supabase.co/functions/v1/send-cancellation-email',
        body := jsonb_build_object('booking_id', new.id, 'canceled_by', v_canceled_by),
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret)
      );
    end if;
  exception when others then
    raise warning 'notify_booking_cancelled: could not dispatch send-cancellation-email for booking % (%)', new.id, sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists class_bookings_notify_cancelled on public.class_bookings;
create trigger class_bookings_notify_cancelled
  after update on public.class_bookings
  for each row
  when (old.status = 'booked' and new.status = 'cancelled')
  execute function public.notify_booking_cancelled();

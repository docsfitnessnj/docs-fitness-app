-- Doc's Fitness — migration 046
-- ============================================================================
-- EMAIL ROUND: TRIAL ENDING REMINDER (3 DAYS BEFORE)
--
-- Signup copy has always promised a reminder before the 14 day trial ends.
-- It never existed. This migration adds the one permanent, append-only
-- flag that makes "exactly one reminder per trial, ever" a real,
-- database-enforced guarantee, plus a daily pg_cron backstop for the one
-- real gap the preferred trigger (Stripe's own customer.subscription.
-- trial_will_end webhook event) can't close on its own: this app's webhook
-- endpoint has only ever listened for checkout.session.completed,
-- customer.subscription.created/updated/deleted, and invoice.payment_failed
-- (see supabase/functions/README.md's own stripe-webhook entry, unchanged
-- since round one) -- trial_will_end was never in that list, so there is
-- real, direct evidence (not just an inability to check) that the live
-- Stripe dashboard's webhook endpoint is NOT currently subscribed to it.
-- See this round's own PR description for the exact dashboard step Doc
-- must take, and supabase/functions/stripe-webhook/index.ts's own new
-- case for the client-side half of this fix.
--
-- WHY A COLUMN ON subscriptions, NOT profiles: unlike welcome_sent_at
-- (migration_044, one send ever per ACCOUNT, so it lives on profiles),
-- this flag is scoped to one SPECIFIC TRIAL -- but Round 79's own
-- has_used_trial (migration_043) already closed the double-trial exploit
-- for good: once an account has ever trialed, it can never trial again,
-- on any plan, ever (create-checkout.ts refuses trial_period_days
-- outright for any account with has_used_trial true). So "exactly one
-- reminder per trial, ever" and "exactly one reminder per ACCOUNT, ever"
-- are the same guarantee in practice -- there can only ever be one real
-- trial per account, so one column on subscriptions (which itself only
-- ever holds one row per user_id, onConflict: 'user_id') is sufficient,
-- with no need to reset it across a hypothetical second trial that this
-- app's own existing rules already make impossible.
--
-- WHY IT'S SAFE AGAINST upsertSubscription()'s OWN FULL-ROW UPSERT: that
-- function's real .upsert() call (stripe-webhook/index.ts) only ever
-- specifies the Stripe-sourced columns it actually knows about (plan,
-- status, trial_end, cancel_at_period_end, ...) -- PostgREST's own upsert
-- only overwrites the columns present in the payload, so a column this
-- app never includes there (trial_reminder_sent_at) is never touched by
-- it, with no clobber risk and no guard trigger needed (unlike
-- has_used_trial, which lives on profiles and genuinely needed one,
-- because that flag has to survive a LATER, trial-less upsert that WOULD
-- otherwise null out trial_end on the very same row).
--
-- THE GUARDED CLAIM, two independent writers, same shape as every other
-- exactly-once email this app sends (migration_040's booking/cancellation
-- triggers, migration_044's welcome_sent_at): an UPDATE guarded on
-- `where ... and trial_reminder_sent_at is null`, never a read-then-write.
-- 1. stripe-webhook's own new customer.subscription.trial_will_end case
--    (the preferred, real-time trigger) claims it directly, inline, via
--    the service-role admin client -- no HTTP hop needed, since
--    stripe-webhook is already a Deno function that can import the shared
--    renderer and dispatchToMembers directly, exactly the same shape its
--    own upsertSubscription() already uses for the CREW welcome send.
-- 2. send_trial_ending_reminders_if_due() below (the backstop, run once
--    daily via pg_cron) claims it per-row inside its own loop, then
--    dispatches over pg_net to the new send-trial-reminder-email function
--    -- the identical "pass an id, re-query everything live" shape every
--    other trigger-fired email in this app already uses.
-- Either one winning the claim is sufficient and correct; a retry or a
-- redelivered webhook event attempting the same claim a second time finds
-- the column already non-null and sends nothing further.
--
-- "Skip it if the member already canceled (including cancel at period
-- end)": both writers check `status = 'trialing'` (excludes a real
-- cancellation, which flips status to 'canceled' via customer.subscription.
-- deleted) AND `cancel_at_period_end = false` (excludes a trial scheduled
-- to end without converting, which Stripe keeps at status 'trialing' with
-- cancel_at_period_end = true right up until the trial actually ends).
--
-- "An email failure never affects billing or access": every net.http_post
-- call below is wrapped in its own `begin ... exception when others ...`
-- block (a missing/not-yet-configured pg_net/Vault setup can only ever
-- skip the email side effect), and the TypeScript side (stripe-webhook)
-- wraps its own send attempt in try/catch that only ever logs -- neither
-- can ever roll back or block the real subscription write that already
-- committed earlier in the same transaction/request.
--
-- Mirrored into setup.sql (unlike migration_044's one-time backfill,
-- there is no backfill concern here at all -- a brand new column that
-- starts null for every row, with nothing to protect on a fresh install).
--
-- Database testing (the house's own standing requirement for any schema
-- change) ran this migration against a real local Postgres 16 instance:
-- a true fresh install of the patched setup.sql; the same migration
-- re-applied a second time against an already-migrated database (a
-- genuine no-op); and a direct functional test of the guarded claim (a
-- duplicate claim attempt affects 0 rows), the daily candidate query (only
-- a genuinely-trialing, not-cancel-scheduled, not-yet-reminded row 3 days
-- out matches), and the skip-if-canceled / skip-if-cancel-at-period-end
-- cases. See this round's own PR description for the full proof.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. subscriptions.trial_reminder_sent_at -- the one permanent, append-only
-- flag both writers claim atomically before dispatching anything. Never
-- included in upsertSubscription()'s own .upsert() payload, so it can
-- never be clobbered by a later subscription-state write for the same
-- account -- see this migration's own top comment.
-- ----------------------------------------------------------------------------
alter table public.subscriptions
  add column if not exists trial_reminder_sent_at timestamptz;

-- ----------------------------------------------------------------------------
-- 2. send_trial_ending_reminders_if_due() -- the daily backstop. Finds
-- every subscription genuinely trialing, not scheduled to cancel, not yet
-- reminded, whose trial ends exactly 3 calendar days from today in
-- Eastern time (the same timezone the reminder email's own [DATE] is
-- formatted in) -- claims trial_reminder_sent_at per-row before
-- dispatching, the identical shape send_neutral_welcome_emails_if_due()
-- already established. The vault-secret read happens once, before the
-- loop -- if it's missing, this returns immediately, claiming nothing, so
-- tomorrow's tick gets a genuine, unclaimed retry rather than a batch of
-- accounts silently marked "reminded" with no email ever having gone out.
-- ----------------------------------------------------------------------------
create or replace function public.send_trial_ending_reminders_if_due()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_secret text;
begin
  begin
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'db_webhook_secret';
  exception when others then
    v_secret := null;
  end;

  if v_secret is null then
    return;
  end if;

  for r in
    select s.user_id
    from public.subscriptions s
    where s.status = 'trialing'
      and s.plan = 'monthly'
      and s.cancel_at_period_end = false
      and s.trial_reminder_sent_at is null
      and s.trial_end is not null
      and (s.trial_end at time zone 'America/New_York')::date = ((now() at time zone 'America/New_York')::date + 3)
  loop
    -- The atomic claim: only the invocation whose own UPDATE genuinely
    -- affects this exact row may dispatch anything for it -- safe against
    -- two overlapping daily ticks, or this ticking the same day the real
    -- webhook event also lands for the same account.
    update public.subscriptions set trial_reminder_sent_at = now()
    where user_id = r.user_id and trial_reminder_sent_at is null;

    if found then
      begin
        perform net.http_post(
          url := 'https://qooezwnskaqvmquydijg.supabase.co/functions/v1/send-trial-reminder-email',
          body := jsonb_build_object('user_id', r.user_id),
          headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret)
        );
      exception when others then
        raise warning 'send_trial_ending_reminders_if_due: could not dispatch for % (%)', r.user_id, sqlerrm;
      end;
    end if;
  end loop;
end;
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if not exists (select 1 from cron.job where jobname = 'send-trial-ending-reminders') then
      perform cron.schedule(
        'send-trial-ending-reminders',
        '0 15 * * *',
        $cron$select public.send_trial_ending_reminders_if_due();$cron$
      );
    end if;
  end if;
end;
$$;

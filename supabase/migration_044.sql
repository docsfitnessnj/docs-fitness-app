-- Doc's Fitness — migration 044
-- ============================================================================
-- EMAIL ROUND, item 1: the welcome email's own timing and version, fixed
-- at the source.
--
-- The real problem this migration solves: notify-new-signup (migration_033)
-- fires the instant a new profile row is created -- strictly BEFORE either
-- real checkout path that could ever grant access even runs -- so the app
-- has no way to know, at that exact moment, whether an ONLINE-door signup
-- is going to end up THE CREW (a real trial or paid plan) or DOCKSIDE
-- (zero workouts, Round 77). Round 79's own fix made the online copy
-- tier-neutral to stop it from overselling a Dockside account's own
-- workouts -- correct given the timing it had to work with, but it
-- undersold the workouts to every trial/paid member too. The real fix is
-- timing, not softer copy: wait, and send whichever of two true copies
-- actually applies once the truth is known.
--
-- Three send paths, all gated on the SAME permanent, append-only flag:
--
-- 1. IN PERSON door (signup_path = 'book_class') -- UNCHANGED, still sends
--    immediately at account creation. handle_new_user() claims
--    welcome_sent_at atomically as part of the SAME insert that creates
--    the row (there is no race to resolve here at all -- the row cannot
--    have had this flag set by anything else before it exists), then
--    tells notify-new-signup it already claimed the send so that function
--    knows to actually dispatch the in_person version.
--
-- 2. ONLINE door (online_trial / undecided / no signup_path) -- sends
--    NOTHING at account creation (welcome_sent_at stays null). The
--    instant a trial or paid online plan is actually granted, this app's
--    ONE place that ever grants online access (stripe-webhook's own
--    upsertSubscription(), the TypeScript side of this fix, not this
--    migration) atomically claims welcome_sent_at and dispatches the CREW
--    version -- "via the Stripe webhook, never the browser return,"
--    exactly per the brief, since this app has never trusted the
--    browser's own checkout-return page for anything access-related (see
--    create-checkout/index.ts's own top comment) and this is no
--    exception.
--
-- 3. The 30-minute NEUTRAL fallback -- send_neutral_welcome_emails_if_due()
--    below, on a pg_cron sweep every 10 minutes (the brief's own "every 10
--    minutes is fine"): any account whose welcome_sent_at is STILL null
--    30+ minutes after creation, and who still has no full access
--    (has_full_content_access() false), and who didn't come through the
--    book_class door (that door's own claim already happened atomically
--    at creation -- if it's somehow still null for a book_class account,
--    that means the IN PERSON send itself failed, and the correct
--    response is "no welcome at all," never substituting the wrong,
--    ONLINE-flavored neutral copy for a member who came in through a
--    completely different door), gets the NEUTRAL copy -- the Round 79
--    tier-neutral text, unchanged.
--
-- EVERY ONE of the three claims above is the identical shape: an UPDATE
-- guarded on `where ... and welcome_sent_at is null`, never a
-- read-then-write. This is what makes "retries and duplicate webhooks
-- never send twice" a real, database-enforced guarantee rather than a
-- hope -- two Stripe events landing for the same account moments apart
-- (checkout.session.completed and customer.subscription.created commonly
-- both fire for one brand-new subscription), a redelivered webhook, or
-- two overlapping cron ticks can all attempt the same claim; Postgres's
-- own row-level locking means only ONE of them can ever see the row still
-- match `welcome_sent_at is null` and actually perform the update, so only
-- that one invocation goes on to dispatch anything. An email send itself
-- failing after a successful claim is an accepted, documented trade-off
-- (consistent with this whole app's established "claim atomically, then
-- best-effort send, log on failure, never retry via a side channel that
-- could send the wrong content instead" convention -- the exact same
-- shape migration_040's booking/cancellation email triggers already use)
-- -- never a reason to leave the claim open for a different, later event
-- to pick up and potentially send the WRONG version with.
--
-- "An email failure never blocks signup, checkout, or access" holds for
-- the exact same reason it already does everywhere else in this codebase:
-- every HTTP dispatch below is wrapped in its own `begin ... exception
-- when others ...` block, and on the TypeScript side (stripe-webhook,
-- notify-new-signup) every welcome-send attempt is wrapped in its own
-- try/catch that only ever logs.
--
-- "Accounts created before this round ships get nothing new" --
-- backfilled below: every existing profiles row gets welcome_sent_at set
-- to its own created_at the instant this migration runs, so none of them
-- can ever match any of the three send paths' own `welcome_sent_at is
-- null` guard. Deliberately NOT mirrored into setup.sql (a fresh install
-- has no pre-existing rows to protect -- the same convention
-- migration_038's own team-rename backfill, and migration_043's own
-- has_used_trial backfill, already established).
--
-- Database testing (the house's own standing requirement for any schema
-- change) ran this migration three times against a real local Postgres 16
-- instance: a true fresh install of the patched setup.sql; a simulated
-- pre-migration install (the real pre-044 setup.sql) seeded with real
-- accounts in every relevant state, migrated on top with the backfill
-- confirmed correct; and the same migration re-applied a second time
-- against the already-migrated database -- a genuine no-op. See this
-- round's own PR description for the full functional proof (a real
-- duplicate-claim race, a real 30-minute sweep run, a real book_class
-- send-failure case).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. profiles.welcome_sent_at -- the one permanent flag every send path
-- claims atomically before dispatching anything.
-- ----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists welcome_sent_at timestamptz;

-- One-time backfill, this file only (never setup.sql) -- see this
-- migration's own top comment for why. Safe to re-run: a second run
-- touches zero rows as long as no account was created between the two
-- runs with welcome_sent_at still null (the ordinary case for any real
-- deploy, where this migration runs exactly once).
update public.profiles
set welcome_sent_at = coalesce(created_at, now())
where welcome_sent_at is null;

-- ----------------------------------------------------------------------------
-- 2. handle_new_user() -- claims welcome_sent_at atomically, as part of
-- the same insert, for a book_class signup only; tells notify-new-signup
-- it did so (and passes the real user id, which the original definition
-- never did) so that function knows whether to actually send anything.
-- Every line this round didn't touch (the newsletter opt-in persistence,
-- the owner's New Member Alert dispatch, the exception-wrapped pg_net
-- call) is byte-for-byte unchanged from migration_033.sql.
-- ----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_display_name text;
  v_signup_path text;
  v_newsletter boolean;
  v_secret text;
  v_welcome_claimed_at timestamptz;
begin
  v_display_name := coalesce(nullif(split_part(new.email, '@', 1), ''), 'Member');
  v_signup_path := new.raw_user_meta_data->>'signup_path';
  v_newsletter := coalesce((new.raw_user_meta_data->>'newsletter_opt_in')::boolean, false);

  -- The IN PERSON door's own welcome still sends immediately -- claimed
  -- right here, inside the very insert that creates the row, so there is
  -- no window in which anything else could race this. Every other door
  -- gets null: deliberately unclaimed, waiting on stripe-webhook's own
  -- CREW send or the 30-minute NEUTRAL sweep below.
  v_welcome_claimed_at := case when v_signup_path = 'book_class' then now() else null end;

  insert into public.profiles (id, display_name, created_at, signup_path, newsletter_opt_in, welcome_sent_at)
  values (new.id, v_display_name, now(), v_signup_path, v_newsletter, v_welcome_claimed_at)
  on conflict (id) do nothing;

  begin
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'db_webhook_secret';
    if v_secret is not null then
      perform net.http_post(
        url := 'https://qooezwnskaqvmquydijg.supabase.co/functions/v1/notify-new-signup',
        body := jsonb_build_object(
          'user_id', new.id,
          'email', new.email,
          'display_name', v_display_name,
          'signup_path', v_signup_path,
          'newsletter_opt_in', v_newsletter,
          'welcome_claimed', v_welcome_claimed_at is not null
        ),
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret)
      );
    end if;
  exception when others then
    -- A missing pg_net/Vault setup (a fresh local test database, or
    -- before the owner's own one-time Vault step) must never block real
    -- account creation -- the insert above has already succeeded by the
    -- time this runs.
    raise warning 'handle_new_user: could not dispatch notify-new-signup (%)', sqlerrm;
  end;

  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. send_neutral_welcome_emails_if_due() -- the 30-minute NEUTRAL
-- fallback, run every 10 minutes via pg_cron. The vault-secret read
-- happens once, before the loop (not re-fetched per candidate) -- if it's
-- missing, this function returns immediately, claiming nothing, so the
-- NEXT tick (10 minutes later) gets a genuine, unclaimed retry rather than
-- a batch of accounts silently marked "sent" with no email ever having
-- gone out.
-- ----------------------------------------------------------------------------
create or replace function public.send_neutral_welcome_emails_if_due()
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
    select p.id, u.email, p.display_name
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.welcome_sent_at is null
      and p.created_at <= now() - interval '30 minutes'
      -- Defensive, not load-bearing: a book_class account's own
      -- welcome_sent_at is already claimed synchronously at creation
      -- (handle_new_user() above), so it can never reach this loop with
      -- the column still null in the first place. This exists purely so
      -- that if some future code path ever creates a book_class profile
      -- without going through that trigger correctly, this sweep still
      -- can't accidentally hand it the wrong (online-flavored) copy.
      and (p.signup_path is distinct from 'book_class')
      and not public.has_full_content_access(p.id)
  loop
    -- The atomic claim: only the invocation whose own UPDATE genuinely
    -- affects this exact row may dispatch anything for it -- see this
    -- migration's own top comment for why this is what makes two
    -- overlapping cron ticks safe.
    update public.profiles set welcome_sent_at = now()
    where id = r.id and welcome_sent_at is null;

    if found then
      begin
        perform net.http_post(
          url := 'https://qooezwnskaqvmquydijg.supabase.co/functions/v1/send-neutral-welcome-email',
          body := jsonb_build_object('email', r.email, 'display_name', r.display_name),
          headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret)
        );
      exception when others then
        raise warning 'send_neutral_welcome_emails_if_due: could not dispatch for % (%)', r.id, sqlerrm;
      end;
    end if;
  end loop;
end;
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if not exists (select 1 from cron.job where jobname = 'send-neutral-welcome-emails') then
      perform cron.schedule(
        'send-neutral-welcome-emails',
        '*/10 * * * *',
        $cron$select public.send_neutral_welcome_emails_if_due();$cron$
      );
    end if;
  end if;
end;
$$;

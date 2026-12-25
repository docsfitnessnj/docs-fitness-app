# Supabase Edge Functions

Real, trusted Stripe billing work for every membership tier — online AND,
from Stripe round two, the three IN PERSON plans (Monthly Unlimited, 10
Class Pack, Drop In). This app is a static site with no server of its own,
so anything that must be trusted (reading `STRIPE_SECRET_KEY`, verifying a
webhook signature, deciding who really gets access) runs here instead of
in the browser.

- `create-checkout` — a signed-in member calls this to start a real Stripe
  Checkout session for one of 6 plans: Monthly or Annual (Online), Monthly
  Unlimited (IN PERSON) — all 3 real subscriptions — or 10 Class Pack / Drop
  In / Downbeach Pilates (IN PERSON, migration_023), three one-time
  payments. Re-checks Founding 50 eligibility itself server-side; the
  client never gets to say "give me the founding price," and never gets to
  send a raw Stripe price id either — only a plan name, which this
  function maps to the real price itself. Drop In / Downbeach Pilates also
  require a `classSessionId`, carried through in the Checkout Session's own
  metadata so the webhook can book the exact right class. Round 65:
  `allow_promotion_codes: true` on every Checkout session it creates — Doc
  creates the actual promotion codes himself in the Stripe dashboard
  (Products -> Coupons / Promotion codes); there is no in-app promo UI.
- `stripe-webhook` — Stripe calls this directly (not the app). Verifies the
  request's signature, then writes the real truth about a member's
  subscription (`subscriptions` table) or one-time in-person purchase
  (`class_packs` for 10 Class Pack, `in_person_purchases` for Drop In/
  Downbeach Pilates/10 Class Pack) to the database — the only place any of
  that ever happens. For Drop In and Downbeach Pilates specifically
  (migration_023), also calls `book_class` itself (service-role, the same
  function the member-facing client calls for unlimited/pack_credit/
  first_class_free bookings) to create the real booking the instant
  payment confirms — never trusting the browser's own return trip — and
  writes `in_person_purchases.booking_error` if that ever fails, so a paid
  checkout with no booking is visible in admin rather than silently lost.
  Also keeps `profiles.in_person_plan` in sync for Monthly Unlimited and 10
  Class Pack, the column Member Manager's roster and
  `has_group_chat_access()` key off. Listens for the same event types as
  round one (`checkout.session.completed`, `customer.subscription.created/
  updated/deleted`, `invoice.payment_failed`) — no Stripe dashboard webhook
  configuration change has ever been needed since round one, as long as the
  endpoint stays subscribed to those 4 event types. EMAIL ROUND: also
  handles `customer.subscription.trial_will_end` now (the trial ending
  reminder's own preferred, real-time trigger, below) — **this is a FIFTH
  event type this endpoint has never listened for before, and there is
  real evidence (not just an inability to check from here) that the live
  Stripe dashboard's webhook endpoint is NOT currently subscribed to it.
  Doc must add it: Stripe Dashboard -> Developers -> Webhooks -> the real
  endpoint URL -> "+ Select events" (or "Update details") -> check
  `customer.subscription.trial_will_end` under the Subscription category ->
  Save.** Until that's done, the real-time path above simply never fires
  (Stripe never sends the event at all) and every member relies entirely
  on the daily pg_cron backstop below instead — no reminder is lost
  either way, just delayed to within one day of the deadline rather than
  firing the instant Stripe computes it, 3 days out.
- `customer-portal` — a signed-in member with an existing subscription (online
  or in-person Monthly Unlimited) calls this to open Stripe's hosted billing
  portal (update card, cancel).
- `refund-booking` (migration_023) — called by the client right after
  cancelling a booking whose own payment method was `drop_in_paid` or
  `pilates_paid` (`cancel_class_booking`'s own `needs_stripe_refund` flag).
  Takes only a `bookingId` — every other fact (whose booking it is, what
  was actually paid, whether it's really cancelled) is re-derived
  server-side from the booking's own row, never trusted from the client,
  so this can only ever refund a booking that's genuinely the caller's
  own, genuinely cancelled, and genuinely paid.
- `send-booking-email` (migration_040, Round 76) — called by
  `class_bookings_notify_created`'s own Postgres trigger over `pg_net`,
  once per real booking, covering every payment method through the one
  real insert point (`book_class`) — a direct member booking and a
  webhook-confirmed paid booking both just insert a row. Takes only a
  `booking_id` and re-derives everything else live (class/session,
  booked count, the member's own real plan via
  `_shared/memberPlanLabel.ts`, the real pack-credit count or dollar
  amount paid), then sends the member's own booking confirmation through
  `dispatchToMembers()` (EMAIL TEST MODE applies) and Doc's own Owner
  Booking Alert via a direct `sendEmail()` call (does not — same
  exemption as the New Member Alert/Payment Alert). `verify_jwt` is
  `false`; `DB_WEBHOOK_SECRET` is the real gate.
- `send-class-change-email` (migration_069) — called by the database when an
  admin cancels or restores a class. One email to everyone that cancellation
  took off the list. Same shared secret as the two booking emails.
- `send-cancellation-email` (migration_040, Round 76) — the same shape as
  `send-booking-email`, called by `class_bookings_notify_cancelled`'s own
  trigger whenever a booking's status flips from `booked` to `cancelled`
  — bolted onto the table itself, not onto `cancel_class_booking()`
  specifically, so it would also fire for any future admin-initiated
  cancellation with zero further change. Sends the member's own
  cancellation confirmation and Doc's own Owner Cancellation Alert, with
  the same `DB_WEBHOOK_SECRET` gate.
- `admin-send-test-booking-emails` (Round 76) — a **permanent** admin-only
  feature (the EMAIL admin screen's SEND TEST BOOKING EMAILS button),
  reachable any number of times. Sends all four booking/cancellation
  emails with sample data straight to Doc's own inbox, through the exact
  same `_shared/bookingEmails.ts` renderers the two functions above use,
  each tagged in its subject so all four are easy to tell apart. Same
  asymmetry as `admin-send-test-email`: deliberately never imports
  `dispatchToMembers`, so it's unaffected by EMAIL TEST MODE. `verify_jwt`
  is `true`, same admin check as every other admin-only function here.
- `stripe-webhook` also sends Doc's own Payment Alert (Round 56) — a
  plain, scannable email to his own inbox the instant a real payment
  lands, from the same `checkout.session.completed` handler, after every
  real payment/booking side effect above has already completed. Wrapped
  in its own try/catch at the call site so a Resend failure can never
  surface as a failed webhook. This is an owner-only alert — it never
  touches `email_settings`/EMAIL TEST MODE, since it only ever reaches
  Doc's own inbox regardless. EMAIL ROUND: `upsertSubscription()` (the one
  function every real subscription write in this app flows through) also
  sends the new member's own THE CREW welcome email, the instant a trial
  or paid online plan is actually granted (`subscription.status` is
  `trialing`/`active`) — an UPDATE guarded on
  `profiles.welcome_sent_at is null` is the atomic claim that makes this
  exactly-once even across two Stripe events landing moments apart or a
  redelivered webhook; only the invocation whose own UPDATE genuinely
  affects a row goes on to send anything, through
  `_shared/memberEmailDispatch.ts`'s `dispatchToMembers()` like every other
  member-facing send.
- `notify-new-signup` (migration_033, Round 56; widened Round 64; EMAIL
  ROUND) — called by `handle_new_user()`'s own Postgres trigger over
  `pg_net`, once per new account, with the signup's user id/email/display
  name/`signup_path` (which of the About page's two fast-path doors, if
  any, was tapped), whether the newsletter checkbox was checked, and
  (EMAIL ROUND) `welcome_claimed` — whether the trigger itself already
  atomically claimed `profiles.welcome_sent_at` for this exact signup.
  Sends Doc's New Member Alert (a direct `sendEmail()` call, untouched by
  EMAIL TEST MODE — it only ever reaches Doc's own inbox) and adds the new
  member to the Resend Audience "The Weekly Kettlebell" if the checkbox
  was checked, unconditionally. The new member's own welcome email,
  though, now sends ONLY when `welcome_claimed` is true — which only ever
  happens for the `book_class` (IN PERSON) door, the one door that still
  gets an immediate welcome at account creation. Every other door
  (`online_trial`/`undecided`/no `signup_path`) gets nothing here at all —
  see `_shared/welcomeEmail.ts`'s own top comment and `stripe-webhook`'s
  entry above for where its welcome actually comes from. All jobs are
  independent and best-effort; a failure in any one is logged, never
  thrown back at the trigger. No Supabase JWT exists inside a Postgres
  trigger, so `verify_jwt` is `false` here; `DB_WEBHOOK_SECRET` (below) is
  the real gate instead.
- `send-neutral-welcome-email` (migration_044, EMAIL ROUND) — called by
  `send_neutral_welcome_emails_if_due()`'s own `pg_net` call, every 10
  minutes, for any account that still has no welcome 30+ minutes after
  creation and still has no full access — the real atomic claim (the same
  `welcome_sent_at is null`-guarded UPDATE shape) already happened inside
  that SQL function, per candidate, before this call was ever made, so
  this function has no idempotency logic of its own: it just renders the
  NEUTRAL welcome copy (`_shared/welcomeEmail.ts`) and sends it through
  `dispatchToMembers()`. Same `DB_WEBHOOK_SECRET` gate as every other
  trigger-fired function here.
- `send-weekly-release-email` (migration_033, Round 56) — called by
  `release_scheduled_weeks_if_due()`'s own `pg_net` call, exactly once per
  released week (the same `released_at is null` guard that already makes
  the release post exactly-once covers this too). Renders the Sunday Drop
  email (shared, byte-for-byte, with `admin-send-test-email` below via
  `_shared/weeklyReleaseEmail.ts`) and sends it through
  `_shared/memberEmailDispatch.ts`'s `dispatchToMembers()` — the one real
  enforcement point for EMAIL TEST MODE (`email_settings.mode`). Same
  `DB_WEBHOOK_SECRET` gate as `notify-new-signup`.
- `admin-send-test-email` (Round 56) — a **permanent** admin-only feature
  (the EMAIL admin screen's SEND TEST EMAIL button, reachable any number
  of times), not a one-time launch-day step. Renders the real Sunday Drop
  email for the next scheduled week (or the most recently released one)
  through the exact same shared renderer `send-weekly-release-email` uses,
  and sends it only to Doc's own inbox — deliberately never imports
  `dispatchToMembers`, so it's unaffected by EMAIL TEST MODE in either
  direction. `verify_jwt` is `true`; a real signed-in admin session is
  required, checked the same way every other admin-only Edge Function in
  this app does.
- `admin-send-test-welcome-emails` (Round 64; EMAIL ROUND) — a
  **permanent** admin-only feature (the EMAIL admin screen's SEND TEST
  WELCOME EMAILS button, beside SEND TEST EMAIL), reachable any number of
  times. Sends all THREE welcome-email versions — THE CREW, NEUTRAL, and
  IN PERSON — straight to Doc's own inbox through the exact same
  `_shared/welcomeEmail.ts` renderer every real send path above uses, each
  tagged in its subject (`[WELCOME TEST: CREW]`/`[WELCOME TEST:
  NEUTRAL]`/`[WELCOME TEST: IN PERSON]`) so they're easy to tell apart.
  Same asymmetry as `admin-send-test-email`: deliberately never imports
  `dispatchToMembers`, so it's unaffected by EMAIL TEST MODE. `verify_jwt`
  is `true`, same admin check as every other admin-only function here.
- `send-trial-reminder-email` (migration_046, EMAIL ROUND) — called by
  `send_trial_ending_reminders_if_due()`'s own `pg_net` call, once daily,
  for any `monthly`-plan subscription still genuinely `trialing`, not
  scheduled to cancel, not yet reminded, whose trial ends exactly 3
  calendar days out (America/New_York) — the real atomic claim (the same
  `trial_reminder_sent_at is null`-guarded UPDATE shape) already happened
  inside that SQL function, per candidate, before this call was ever made,
  so this function has no idempotency logic of its own: it takes only
  `{user_id}`, re-derives the real trial end date/email/display name live,
  renders `_shared/trialReminderEmail.ts`, and sends it through
  `dispatchToMembers()`. This is the backstop for the real-time path
  above — see that entry's own dashboard step. Same `DB_WEBHOOK_SECRET`
  gate as every other trigger-fired function here.
- `admin-send-test-trial-reminder-email` (migration_046, EMAIL ROUND) — a
  **permanent** admin-only feature (the EMAIL admin screen's SEND TEST
  TRIAL REMINDER button), reachable any number of times. Sends the real
  trial ending reminder, with a trial end date 3 days out from whenever
  it's pressed, straight to Doc's own inbox through the exact same
  `_shared/trialReminderEmail.ts` renderer the two real send paths above
  use. Same asymmetry as `admin-send-test-email`: deliberately never
  imports `dispatchToMembers`, so it's unaffected by EMAIL TEST MODE.
  `verify_jwt` is `true`, same admin check as every other admin-only
  function here.
- `sync-newsletter-contact` (migration_048, FIX ROUND item 11a) — the
  app -> Resend direction of the Settings "The Weekly Kettlebell" toggle.
  Called from `ProfileContext.tsx`'s `setNewsletterOptIn`, alongside (not
  instead of) its own existing `profiles.newsletter_opt_in` write.
  `verify_jwt` is `true` — the email/display name used both directions
  (subscribe or unsubscribe) come from the CALLER's own verified session,
  never a client-supplied value, so a member can only ever sync their own
  contact. Flipping the toggle ON adds/resubscribes them in the real
  Resend Audience (`_shared/resend.ts`'s `setContactSubscribed`); flipping
  it OFF genuinely unsubscribes them there too — the gap the app only ever
  ADDING, never removing, used to leave open.
- `resend-contact-webhook` (migration_048, FIX ROUND item 11b) — the
  Resend -> app direction: when a member unsubscribes directly from one of
  Doc's emails (the footer link, or Resend's own hosted preference
  center), Resend fires a real `contact.updated`/`contact.deleted`
  webhook, and this function flips `profiles.newsletter_opt_in` back to
  `false` to match, via `find_profile_id_by_email()` (migration_048 —
  `profiles` has no email column of its own; this is the one place that
  ever needs to map a bare email back to a member id, granted ONLY to
  `service_role`). A webhook was chosen over a scheduled polling job: it's
  real-time (reflects the change within seconds, at the moment it
  happens) rather than laggy by however long a schedule's own interval is,
  and it never has to list Resend's whole audience just to notice the rare
  unsubscribe. `verify_jwt` is `false` — Resend has no Supabase session at
  all; its own Svix-signed `svix-id`/`svix-timestamp`/`svix-signature`
  headers (verified in `_shared/svixVerify.ts`, pure and offline-testable
  with no external imports — see `svixVerify.test.ts`) are the real gate,
  checked against the raw, unparsed request body before anything touches
  it as JSON.
- `lead-magnet-signup` (migration_051, LEAD MAGNET ROUND) — the real
  backend for the standalone KB Size Guide landing page at
  `docsfitnessnj.github.io/docs-fitness-app/kb`. Called directly from that
  page's own JS with no Supabase session or apikey at all (the page has no
  login of any kind) — `verify_jwt` is `false` for exactly that reason,
  and every real protection (a hidden honeypot field, basic per-IP and
  per-email rate limiting, never sending the guide to the same email more
  than once per 10 minutes) lives inside the function itself. On a genuine
  new signup: records the visitor in `lead_magnet_signups`
  (`lead_magnet_signup_counts()`, admin-gated, is how Member Manager's own
  LEAD MAGNET count reads it — the raw table has no policy granting
  anon/authenticated access of any kind, including a signed-in member's
  own), adds or updates them in the real Resend Audience "The Weekly
  Kettlebell" without ever silently resubscribing someone who already
  unsubscribed (`_shared/resend.ts`'s `addOrUpdateLeadContact`), then sends
  the real guide delivery email (`_shared/kbGuideEmail.ts`) through a
  direct `sendEmail()` call — deliberately never `dispatchToMembers()`,
  since a lead-magnet visitor is never an app member and EMAIL TEST MODE
  has nothing to protect here; this flow needs to be live from the moment
  it ships. **Doc uploads the real PDF once, by hand, after merging:**
  Supabase dashboard -> Storage -> the `public-files` bucket
  (migration_051 creates it empty) -> upload the real guide, named exactly
  `kb-size-guide.pdf`. The landing page and the delivery email both already
  point at that exact fixed URL, so the guide goes live the instant that
  one upload happens, with no further code change needed on either side.

## Deploying

`.github/workflows/deploy-supabase-functions.yml` deploys every function in
this folder automatically on every push to `main` that touches
`supabase/functions/**`, using the Supabase CLI and a **`SUPABASE_ACCESS_TOKEN`
repository secret Doc adds himself** (GitHub repo Settings -> Secrets and
variables -> Actions -> New repository secret). Functions will not deploy —
and Stripe checkout/webhook/portal will not work — until that secret exists.

Get the token from the Supabase dashboard: account avatar (top right) ->
Access Tokens -> Generate new token.

## Secrets these functions read at runtime

Set in the Supabase dashboard for this project (Project Settings -> Edge
Functions -> Secrets), never in this repo:

- `STRIPE_SECRET_KEY` — from the Stripe dashboard, Developers -> API keys
  (sandbox/test mode). Starts with `sk_test_`.
- `STRIPE_WEBHOOK_SECRET` — created when you add the webhook endpoint in the
  Stripe dashboard (Developers -> Webhooks -> Add endpoint), pointing at
  `https://qooezwnskaqvmquydijg.supabase.co/functions/v1/stripe-webhook`.
  Stripe shows you the signing secret (`whsec_...`) right after you create
  the endpoint.
- `RESEND_API_KEY` (Round 56) — a full-access API key from the Resend
  dashboard, for the `docsfitnessnj.com` domain (already verified there).
  Read by `_shared/resend.ts` exactly like `STRIPE_SECRET_KEY` above —
  never hardcoded, never logged.
- `RESEND_AUDIENCE_ID` (Round 56, optional) — the Resend Audience id for
  "The Weekly Kettlebell," if you've already created it by hand (e.g.
  while importing the existing subscriber list via CSV). If unset,
  `notify-new-signup` looks it up by name on first use and creates it if
  it doesn't exist yet — setting this just skips that lookup.
- `RESEND_WEBHOOK_SECRET` (FIX ROUND, item 11b) — lets
  `resend-contact-webhook` prove a request genuinely came from Resend, not
  a stranger POSTing to a public URL. **Two steps, in the Resend
  dashboard, one time:**
  1. In the Resend dashboard, go to Webhooks -> Add Webhook. Set the
     endpoint URL to
     `https://qooezwnskaqvmquydijg.supabase.co/functions/v1/resend-contact-webhook`.
  2. Under "Events to send," select `contact.updated` and
     `contact.deleted` (under the Audiences / Contacts category — no other
     event types are needed for this). Save.
  Resend shows you the webhook's own signing secret (starts with
  `whsec_`) right after you create it — set that exact value as
  `RESEND_WEBHOOK_SECRET` here, as an Edge Function secret (never in this
  repo). Until this is done, a real unsubscribe from a Doc's Fitness email
  is silently never reflected back in the app's own Settings toggle
  (caught and logged by the function itself returning a plain "not
  configured" response — nothing else breaks).
- `DB_WEBHOOK_SECRET` (Round 56; also read by every later trigger-fired
  function added since, including migration_044's own
  `send-neutral-welcome-email`) — a shared secret ONLY you generate, used
  so a Postgres trigger/cron function can call one of these Edge Functions
  over `pg_net` and prove it's really them — none of them has a Supabase
  JWT to check instead, since a Postgres trigger has no session of its
  own. **Two places, the same value:**
  1. In the Supabase SQL editor, run:
     `select vault.create_secret('<a long random string you generate>', 'db_webhook_secret');`
  2. Set `DB_WEBHOOK_SECRET` to that exact same string as an Edge Function
     secret here.
  Both steps are required — the migration's own trigger reads the Vault
  secret to attach it to the outbound call; the receiving function reads
  the Edge Function secret to check it. Mismatched or missing either side
  means the New Member Alert and the Sunday Drop email silently never
  fire (caught, logged, and swallowed — never a failed signup or a failed
  week release).

`SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are
injected automatically by the Supabase platform into every deployed
function — nothing to set by hand for those three.

## Local testing

```
supabase login
supabase link --project-ref qooezwnskaqvmquydijg
supabase secrets set STRIPE_SECRET_KEY=sk_test_...
supabase secrets set STRIPE_WEBHOOK_SECRET=whsec_...
supabase functions deploy
```

To watch webhook events land during manual testing, use the Stripe CLI:
`stripe listen --forward-to https://qooezwnskaqvmquydijg.supabase.co/functions/v1/stripe-webhook`.

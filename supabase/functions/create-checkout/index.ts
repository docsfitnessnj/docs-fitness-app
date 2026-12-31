import { corsHeaders } from '../_shared/cors.ts';
import { getStripe } from '../_shared/stripe.ts';
import { getSupabaseAdmin, getSupabaseForUser } from '../_shared/supabaseAdmin.ts';
import { resolveOrigin } from '../_shared/origin.ts';
import { PlanKey, PRICE_IDS } from '../_shared/prices.ts';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

const ONE_TIME_PLANS: readonly PlanKey[] = ['ten_pack', 'drop_in', 'pilates_guest'];

// SOMBLE SWITCHOVER ROUND: the two real Stripe coupons a matched monthly
// switchover row can apply -- $80 off forever (bills the $120 plan at $40)
// for a family discount, $60 off forever (bills $60) for a hybrid one.
// Created idempotently, server side, in whichever Stripe mode the secret
// key is -- retrieve first, create only on a genuine 404, so this never
// errors on the normal case of the coupon already existing from an earlier
// checkout. These ids are a fixed, deliberate part of this app's own
// Stripe setup, never read from a secret or a database row.
const SWITCH_COUPONS: Record<'family' | 'hybrid', { id: string; amountOffCents: number }> = {
  family: { id: 'SWITCH_FAMILY', amountOffCents: 8000 },
  hybrid: { id: 'SWITCH_HYBRID', amountOffCents: 6000 },
};

async function ensureSwitchoverCoupon(
  stripe: ReturnType<typeof getStripe>,
  discount: 'family' | 'hybrid'
): Promise<string> {
  const { id, amountOffCents } = SWITCH_COUPONS[discount];
  try {
    await stripe.coupons.retrieve(id);
  } catch {
    // Doesn't exist yet in this Stripe mode -- create it. If two requests
    // somehow raced to create the same coupon id at once, Stripe's own
    // "resource_already_exists" error on the loser is harmless here: the
    // coupon id itself is what matters below, not which call actually
    // created it.
    try {
      await stripe.coupons.create({ id, amount_off: amountOffCents, currency: 'usd', duration: 'forever' });
    } catch (createErr) {
      console.error('create-checkout: could not create switchover coupon', id, createErr);
    }
  }
  return id;
}

async function customerExists(stripe: ReturnType<typeof getStripe>, id: string): Promise<boolean> {
  try {
    const customer = await stripe.customers.retrieve(id);
    return !customer.deleted;
  } catch (err) {
    // Only "no such customer" means it is gone. Anything else is a real
    // Stripe problem, and the request fails as it always did.
    if ((err as { code?: string }).code === 'resource_missing') return false;
    throw err;
  }
}

// Starts a real Stripe Checkout session for whichever of the 6
// member-choosable plans (online monthly/annual, in-person Monthly
// Unlimited, 10 Class Pack, Drop In, or Downbeach Pilates) the client asked
// for. The Founding
// 50 rate is never something the client asks for directly — this function
// re-checks eligibility itself (live launch window, under 50 claimed, this
// account hasn't already claimed one) and silently falls back to the
// standard $27 price the moment any of that isn't true, exactly as round
// one's brief required. Never trust what the client showed on screen.
//
// Business decisions this function enforces server-side, never trusting the
// client: the Founding 50 rate has no trial — it charges $17 immediately at
// checkout, rate locked in for as long as the membership stays active.
// Standard monthly and annual keep their 14-day trial unchanged, live
// window or not. Monthly Unlimited (IN PERSON) also has no trial — in
// person's hook is the first class free, handled entirely client-side
// before any checkout is ever started, not a Stripe trial. 10 Class Pack
// and Drop In are one-time payments, not subscriptions.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405);
  }

  try {
    const supabaseForUser = getSupabaseForUser(req.headers.get('Authorization'));
    const { data: userData, error: userError } = await supabaseForUser.auth.getUser();
    if (userError || !userData.user) {
      return json({ error: 'Not signed in.' }, 401);
    }
    const user = userData.user;

    const body = await req.json().catch(() => ({}));
    const origin = resolveOrigin(body.origin);
    const admin = getSupabaseAdmin();
    const stripe = getStripe();

    // Find or create this member's Stripe customer, remembering it so the
    // next checkout (or the billing portal) doesn't create a duplicate.
    // `trial_end` is read here too — see `hasEverTrialed` below, which
    // needs this row exactly as it stood BEFORE this checkout started.
    // profiles.has_used_trial (migration_043) is read in the same
    // Promise.all, for the same reason — it's the permanent record of
    // this account ever having trialed, immune to the upsert below
    // overwriting trial_end to null on a later, trial-less resubscribe.
    const [{ data: existingSub }, { data: profileRow }] = await Promise.all([
      admin.from('subscriptions').select('stripe_customer_id, trial_end').eq('user_id', user.id).maybeSingle(),
      admin.from('profiles').select('has_used_trial').eq('id', user.id).maybeSingle(),
    ]);

    let customerId = existingSub?.stripe_customer_id ?? null;
    // A customer saved while the app was in Stripe test mode does not exist
    // in live mode, and every checkout with it would fail. Start a new one.
    if (customerId && !(await customerExists(stripe, customerId))) customerId = null;
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: user.email ?? undefined,
        metadata: { supabase_user_id: user.id },
      });
      customerId = customer.id;
      await admin.from('subscriptions').upsert({ user_id: user.id, stripe_customer_id: customerId }, { onConflict: 'user_id' });
    }

    const rawPlan = body.plan;

    if (ONE_TIME_PLANS.includes(rawPlan)) {
      // 10 CLASS PACK ($200), DROP IN ($25), or DOWNBEACH PILATES WITH
      // MARINA ($20, migration_023) — a one-time payment, not a
      // subscription. The webhook grants the pack / books the class once
      // Stripe confirms the payment, never before — "never by trusting the
      // browser returning from Stripe," per the brief. drop_in and
      // pilates_guest carry the specific class_sessions row id in
      // metadata so the webhook knows exactly which class to book; the
      // request is rejected if either plan is missing it, since the
      // webhook has no other way to recover which class was meant.
      const planLabel: PlanKey = rawPlan;
      if ((planLabel === 'drop_in' || planLabel === 'pilates_guest') && typeof body.classSessionId !== 'string') {
        return json({ error: 'Missing classSessionId for this booking.' }, 400);
      }
      const classSessionId: string | undefined =
        planLabel === 'drop_in' || planLabel === 'pilates_guest' ? body.classSessionId : undefined;

      // Round 25: "CLASS FULL is a dead end, not a flow" — a real-device bug
      // found a stale/full client could still walk all the way through to a
      // real Stripe Checkout Session for a class with zero room left. This
      // is the server-side half of that fix: refuse BEFORE Stripe ever
      // creates the session, so a member is never charged for a class that
      // can't actually seat them. book_class's own atomic row-lock check
      // (webhook time) is still the real, final backstop — Stripe Checkout
      // creation and webhook confirmation aren't atomic with each other, so
      // this can't close that exact race, only the much larger, much more
      // common window a stale client sits in before ever tapping PAY. Never
      // runs for Pilates in practice — its own session row's `capacity` is
      // always null (uncapped by design), so the check below is a no-op
      // for it, exactly as it should be.
      if (classSessionId) {
        const { data: sessionRow, error: sessionError } = await admin
          .from('class_sessions')
          .select('capacity, canceled, start_at')
          .eq('id', classSessionId)
          .maybeSingle();
        if (sessionError || !sessionRow) {
          return json({ error: 'That class is no longer available.' }, 400);
        }
        if (sessionRow.canceled) {
          return json({ error: 'That class was canceled.' }, 400);
        }
        if (new Date(sessionRow.start_at).getTime() <= Date.now()) {
          return json({ error: 'That class has already started.' }, 400);
        }
        if (sessionRow.capacity !== null) {
          const { count: bookedCount, error: countError } = await admin
            .from('class_bookings')
            .select('id', { count: 'exact', head: true })
            .eq('session_id', classSessionId)
            .eq('status', 'booked');
          if (countError) {
            return json({ error: "Couldn't check class availability right now. Try again in a moment." }, 500);
          }
          if ((bookedCount ?? 0) >= sessionRow.capacity) {
            return json({ error: 'That class is full.' }, 400);
          }
        }
      }

      // Round 25: drop_in/pilates_guest carry their own plan on both return
      // URLs so the client can tell a cancelled CLASS BOOKING checkout
      // apart from a cancelled MEMBERSHIP PLAN one — "Stripe's cancel
      // return lands the member back on the schedule instantly," not the
      // Memberships screen a plan checkout's own cancel still correctly
      // opens. See checkoutRedirect.ts.
      const planParam = classSessionId ? `&plan=${planLabel}` : '';
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        customer: customerId,
        line_items: [{ price: PRICE_IDS[planLabel], quantity: 1 }],
        client_reference_id: user.id,
        metadata: {
          supabase_user_id: user.id,
          plan: planLabel,
          ...(classSessionId ? { class_session_id: classSessionId } : {}),
        },
        // Round 65: Doc creates the real promotion codes himself in the
        // Stripe dashboard -- this is the whole app-side change needed to
        // let a one-time purchase (10 Class Pack / Drop In / Pilates) honor
        // one at Checkout. No in-app promo UI.
        allow_promotion_codes: true,
        success_url: `${origin}/?checkout=success&session_id={CHECKOUT_SESSION_ID}${planParam}`,
        cancel_url: `${origin}/?checkout=cancel${planParam}`,
      });
      if (!session.url) {
        return json({ error: 'Could not start checkout.' }, 500);
      }
      return json({ url: session.url });
    }

    // Everything else is a subscription — online monthly/annual, or
    // in-person Monthly Unlimited.

    // TUNE UP ROUND: the real, final guarantee behind both of this round's
    // client-side pop ups (see MembershipsScreen.tsx / InPersonPlansScreen.tsx)
    // -- a member already on ANY recurring plan (online monthly/annual,
    // Founding 50, or in-person Monthly Unlimited) can never start a second
    // one here, no matter what a stale screen, a second tab, or a client
    // that somehow skipped its own pop up tries to do. Looked up directly
    // against Stripe itself, never this app's own `subscriptions` table --
    // that table holds exactly one row per member (upsert onConflict:
    // 'user_id'), so it could in principle miss a second, genuinely live
    // Stripe subscription that a later webhook event simply overwrote the
    // row with rather than ever reflecting both. `status: 'all'` plus the
    // explicit status filter below (rather than Stripe's own
    // `status: 'active'` list filter, which does not include `trialing` or
    // `past_due`) is what makes this catch a switchover member's own
    // deferred-first-charge subscription too -- that one genuinely reports
    // `trialing` in Stripe's own eyes the whole time its first real charge
    // is still pending, exactly the case the brief calls out by name. A
    // thrown error here (a genuine Stripe API failure) is deliberately left
    // to propagate to this function's own outer try/catch, which already
    // fails the whole request closed with a generic retry message -- the
    // safe direction to fail in for a check that exists purely to prevent a
    // real double charge, unlike the switchover lookup further below, which
    // fails open on purpose since that one is a nice-to-have, not a safety
    // guard.
    const existingSubs = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 20 });
    const hasLiveRecurringSubscription = existingSubs.data.some(
      (s) => s.status === 'active' || s.status === 'trialing' || s.status === 'past_due'
    );
    if (hasLiveRecurringSubscription) {
      return json(
        { error: 'ALREADY_SUBSCRIBED: you already have a membership. Manage or switch it from MANAGE BILLING.' },
        400
      );
    }

    let priceId: string = PRICE_IDS.monthly;
    let planLabel: PlanKey = 'monthly';

    if (rawPlan === 'in_person_monthly') {
      priceId = PRICE_IDS.in_person_monthly;
      planLabel = 'in_person_monthly';
    } else if (rawPlan === 'annual') {
      priceId = PRICE_IDS.annual;
      planLabel = 'annual';
    } else {
      // Default/'monthly' — the only plan the Founding 50 rate can ever
      // apply to.
      const [settingsRes, claimedRes, alreadyClaimedRes] = await Promise.all([
        admin.from('founding_fifty_settings').select('starts_at, ends_at, enabled').eq('id', 1).maybeSingle(),
        admin.from('founding_fifty_members').select('id', { count: 'exact', head: true }),
        admin.from('founding_fifty_members').select('id').eq('id', user.id).maybeSingle(),
      ]);
      const now = Date.now();
      const startsAt = settingsRes.data?.starts_at ? new Date(settingsRes.data.starts_at).getTime() : null;
      const endsAt = settingsRes.data?.ends_at ? new Date(settingsRes.data.ends_at).getTime() : null;
      const windowLive = startsAt !== null && endsAt !== null && now >= startsAt && now < endsAt;
      const soldOut = (claimedRes.count ?? 0) >= 50;
      const alreadyClaimed = !!alreadyClaimedRes.data;
      // The master switch (see migration_022.sql) — re-checked here, server
      // side, same as every other eligibility condition, so a stale or
      // forged client request can never get the founding rate while Doc has
      // the launch switched off, no matter what the saved dates say.
      const enabled = !!settingsRes.data?.enabled;
      const eligibleForFounding = enabled && windowLive && !soldOut && !alreadyClaimed;
      if (eligibleForFounding) {
        priceId = PRICE_IDS.founding;
        planLabel = 'founding';
      }
    }

    // SOMBLE SWITCHOVER ROUND: an in-person member moving over from Somble
    // gets their first REAL charge deferred to their Somble paid-through
    // date (never a free trial in this app's own sense -- see
    // migration_053's own top comment), and, if they were on a Somble
    // discount, the matching real Stripe coupon applied here, server side.
    // switchover_find_match_for_me() is auth.uid()-scoped -- called through
    // supabaseForUser (the signed-in member's own client), never the admin
    // client, which has no JWT context for auth.uid() to resolve against --
    // and only ever matches a row that isn't already done. A plain
    // in-person signup with no switchover row at all gets zero rows back
    // and behaves exactly as it did before this round.
    let switchoverRowId: string | null = null;
    let switchoverTrialEndUnix: number | null = null;
    let switchoverCouponId: string | null = null;
    if (planLabel === 'in_person_monthly') {
      const { data: switchoverMatches, error: switchoverError } = await supabaseForUser.rpc(
        'switchover_find_match_for_me',
        { p_type: 'monthly' }
      );
      if (switchoverError) {
        // Fail open -- a real switchover member who somehow hits an error
        // here should still be able to sign up as a plain in-person member
        // (and Doc can link/fix it by hand on the SWITCHOVER screen
        // afterward) rather than being blocked from checkout entirely.
        console.error('create-checkout: switchover_find_match_for_me failed', switchoverError);
      }
      const match = Array.isArray(switchoverMatches) ? switchoverMatches[0] : null;
      if (match) {
        switchoverRowId = match.id;
        if (match.paid_through_noon_et) {
          const paidThroughMs = new Date(match.paid_through_noon_et).getTime();
          // Only ever defer the charge to a date genuinely in the future --
          // "if paid_through is today or past, charge immediately like
          // normal" per the brief. switchoverTrialEndUnix simply stays
          // null in that case, which (combined with noTrial below, already
          // always true for in_person_monthly) charges immediately, same
          // as a plain in-person signup.
          //
          // Stripe Checkout refuses a trial_end less than 48 hours away, so
          // a paid-through date closer than that waits 49 hours instead (one
          // hour of margin). The charge is only ever later, never earlier.
          const nowMs = Date.now();
          if (paidThroughMs > nowMs) {
            const earliestTrialEndMs = nowMs + 49 * 60 * 60 * 1000;
            switchoverTrialEndUnix = Math.floor(Math.max(paidThroughMs, earliestTrialEndMs) / 1000);
          }
        }
        if (match.discount === 'family' || match.discount === 'hybrid') {
          switchoverCouponId = await ensureSwitchoverCoupon(stripe, match.discount);
        }
      }
    }

    // FIX ROUND, owner decision: ANNUAL (ONLINE) gets no trial, ever --
    // before this change `noTrial` never named it, so annual charged a
    // trial_period_days: 14 exactly like monthly, identical to the trial
    // path. It now charges immediately at checkout, same as founding/
    // in-person, unconditionally -- never gated on trial history, since it
    // was never eligible for a trial in the first place.
    //
    // Separately, a real gap: ONE TRIAL PER ACCOUNT, EVER, was never
    // actually enforced here for monthly -- `trial_period_days: 14` was
    // unconditional, so a member who cancelled and resubscribed got a
    // fresh trial every time Stripe created a new subscription object.
    // `subscriptions` carries exactly one row per user_id (upsert
    // onConflict: 'user_id', stripe-webhook's own upsertSubscription) and a
    // real cancellation (customer.subscription.deleted) only ever flips
    // `status` to 'canceled', never clearing `trial_end` or deleting the
    // row -- so a non-null `trial_end` on the row read above, BEFORE this
    // checkout call can overwrite it, reliably means this account has
    // already had a Stripe trial on some subscription (active, canceled,
    // expired, or converted), on monthly OR annual, regardless of which
    // plan it was on. A brand-new account with no row at all, or one whose
    // only history is an in-person-only plan (never trialed), both read
    // null and stay eligible.
    //
    // PR #221 follow-up: that `trial_end` read alone is NOT actually
    // closing the loop it was built for. upsertSubscription's own upsert
    // (same onConflict: 'user_id' row) writes a fresh `trial_end` on EVERY
    // checkout.session.completed/customer.subscription.created/updated
    // event for this user -- including the resubscribe-without-trial
    // event this very check correctly refused a trial to, whose own
    // subscription object has trial_end: null. That event's own webhook
    // handling genuinely clears the historical trial_end back to null on
    // this row. A member who trials, cancels, resubscribes paid (correctly
    // refused a second trial here), then cancels again, would read
    // trial_end as null on their THIRD checkout attempt and be granted a
    // second real trial -- exactly the exploit this comment used to miss.
    // profiles.has_used_trial (migration_043) is the fix: set once, the
    // first time any real trial starts (see upsertSubscription in
    // stripe-webhook), and never cleared again by a monotonic,
    // service-role-only database trigger -- immune to this exact overwrite.
    // `existingSub?.trial_end` stays in the OR as pure extra margin; it can
    // only make this check MORE restrictive, never less.
    const hasEverTrialed = !!profileRow?.has_used_trial || existingSub?.trial_end != null;

    // No trial on the Founding 50 rate ($17 charges immediately), on
    // in-person Monthly Unlimited (the first-class-free hook replaces a
    // trial for in person), on Annual (never trials, see above), or for
    // any account that's already had a trial before, on any plan, ever.
    // Only a never-trialed account picking Monthly reaches a real trial.
    const noTrial =
      planLabel === 'founding' || planLabel === 'in_person_monthly' || planLabel === 'annual' || hasEverTrialed;

    // SOMBLE SWITCHOVER ROUND: a matched switchover row's own metadata
    // (switchover: 'true', plus the real row id) rides on the SUBSCRIPTION
    // object itself, not just the Checkout Session -- upsertSubscription()
    // in stripe-webhook reads subscription.metadata directly for every
    // event type (created/updated, not just the one-time
    // checkout.session.completed), so this is what makes is_switchover
    // stick even across a later customer.subscription.updated event, not
    // just the first one.
    const switchoverMetadata = switchoverRowId
      ? { switchover: 'true', switchover_row_id: switchoverRowId }
      : {};

    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer: customerId,
      line_items: [{ price: priceId, quantity: 1 }],
      subscription_data: {
        ...(switchoverTrialEndUnix
          ? { trial_end: switchoverTrialEndUnix }
          : noTrial
            ? {}
            : { trial_period_days: 14 }),
        metadata: { supabase_user_id: user.id, plan: planLabel, ...switchoverMetadata },
      },
      client_reference_id: user.id,
      metadata: { supabase_user_id: user.id, plan: planLabel, ...switchoverMetadata },
      // Round 65: same promo-code allowance as the one-time-plan branch
      // above, for every subscription plan (online monthly/annual/founding,
      // in-person Monthly Unlimited) -- EXCEPT when a switchover coupon is
      // being applied: Stripe refuses discounts and allow_promotion_codes
      // together on the same Checkout Session.
      ...(switchoverCouponId
        ? { discounts: [{ coupon: switchoverCouponId }] }
        : { allow_promotion_codes: true }),
      success_url: `${origin}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/?checkout=cancel`,
    }).catch((err: any) => {
      // Stripe's own reason, for the function log only. Rethrown, so the
      // member still sees just the plain message in the outer catch below.
      console.error('create-checkout: Stripe refused the subscription checkout', {
        plan: planLabel,
        switchoverRowId,
        trialEnd: switchoverTrialEndUnix,
        coupon: switchoverCouponId,
        type: err?.type,
        code: err?.code,
        param: err?.param,
        message: err?.message,
        requestId: err?.requestId,
      });
      throw err;
    });

    if (!session.url) {
      return json({ error: 'Could not start checkout.' }, 500);
    }

    return json({ url: session.url });
  } catch (err) {
    console.error('create-checkout error', err);
    return json({ error: 'Could not start checkout right now. Try again in a moment.' }, 500);
  }
});

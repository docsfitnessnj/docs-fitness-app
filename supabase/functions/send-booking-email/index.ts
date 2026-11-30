import { corsHeaders } from '../_shared/cors.ts';
import { verifyWebhookSecret } from '../_shared/webhookAuth.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';
import { sendEmail } from '../_shared/resend.ts';
import { dispatchToMembers } from '../_shared/memberEmailDispatch.ts';
import { deriveMemberPlanLabel } from '../_shared/memberPlanLabel.ts';
import { buildBookingConfirmationEmail, buildOwnerBookingAlert, BookingFacts, BookingPaymentMethod } from '../_shared/bookingEmails.ts';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

const OWNER_EMAIL = 'docsfitnessnj@gmail.com';
const FROM_ALERTS = "Doc's Fitness Alerts <alerts@docsfitnessnj.com>";

// Called by migration_040.sql's class_bookings_notify_created trigger over
// pg_net -- verify_jwt is false (config.toml), since a Postgres trigger has
// no Supabase JWT at all; verifyWebhookSecret() is the real gate, the exact
// same shape notify-new-signup/send-weekly-release-email already use.
//
// Receives only `{booking_id}` and re-derives EVERY other fact live, from
// the service-role client -- the identical "pass an id, re-query
// everything" shape send-weekly-release-email already uses for `week_id`.
// This is deliberate, not an optimization: by the time this function
// actually runs (pg_net's own HTTP dispatch is asynchronous), the WHOLE
// transaction that fired the trigger -- including book_class()'s own
// earlier use_class_pack_credit() call, for a pack_credit booking -- has
// already committed, so a live read here is always the correct, final
// state, never a stale snapshot of what the trigger's own payload might
// have carried instead.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (!verifyWebhookSecret(req)) return json({ error: 'Unauthorized' }, 401);

  const body = await req.json().catch(() => ({}));
  const bookingId: string | undefined = body.booking_id;
  if (!bookingId) return json({ error: 'booking_id is required' }, 400);

  const admin = getSupabaseAdmin();

  const { data: booking } = await admin
    .from('class_bookings')
    .select('user_id, session_id, payment_method, stripe_checkout_session_id')
    .eq('id', bookingId)
    .maybeSingle();
  if (!booking) {
    console.error('send-booking-email: booking not found', bookingId);
    return json({ received: true, skipped: 'booking_not_found' });
  }

  const { data: session } = await admin
    .from('class_sessions')
    .select('class_name, start_at, capacity')
    .eq('id', booking.session_id)
    .maybeSingle();
  if (!session) {
    console.error('send-booking-email: session not found', booking.session_id);
    return json({ received: true, skipped: 'session_not_found' });
  }

  const { count: bookedCount } = await admin
    .from('class_bookings')
    .select('id', { count: 'exact', head: true })
    .eq('session_id', booking.session_id)
    .eq('status', 'booked');

  const paymentMethod = booking.payment_method as BookingPaymentMethod;

  // Only meaningful for pack_credit — the soonest-expiring pack is exactly
  // the one use_class_pack_credit() (migration_019.sql) would have spent
  // from. Deliberately NOT filtered on credits_remaining > 0 (unlike that
  // function's own eligibility check) — this booking may have just spent
  // the LAST credit on that exact pack, and the correct, honest "[N] left"
  // for this email is 0 in that case, not a fallthrough to a different,
  // untouched pack.
  let packCreditsRemaining: number | null = null;
  if (paymentMethod === 'pack_credit') {
    const { data: pack } = await admin
      .from('class_packs')
      .select('credits_remaining')
      .eq('user_id', booking.user_id)
      .gt('expires_at', new Date().toISOString())
      .order('expires_at', { ascending: true })
      .limit(1)
      .maybeSingle();
    packCreditsRemaining = pack?.credits_remaining ?? 0;
  }

  // Only meaningful for the two paid methods — the REAL amount actually
  // charged, joined via the booking's own stripe_checkout_session_id
  // (in_person_purchases.id), never a hardcoded guess.
  let amountCents: number | null = null;
  if ((paymentMethod === 'drop_in_paid' || paymentMethod === 'pilates_paid') && booking.stripe_checkout_session_id) {
    const { data: purchase } = await admin
      .from('in_person_purchases')
      .select('amount_cents')
      .eq('id', booking.stripe_checkout_session_id)
      .maybeSingle();
    amountCents = purchase?.amount_cents ?? null;
  }

  const { data: authUser } = await admin.auth.admin.getUserById(booking.user_id);
  const memberEmail = authUser?.user?.email ?? 'unknown';
  const { data: profile } = await admin.from('profiles').select('display_name').eq('id', booking.user_id).maybeSingle();
  const memberName = profile?.display_name?.trim() || 'Member';
  const memberPlanLabel = await deriveMemberPlanLabel(admin, booking.user_id);

  const facts: BookingFacts = {
    className: session.class_name,
    startAtIso: session.start_at,
    paymentMethod,
    packCreditsRemaining,
    amountCents,
    bookedCount: bookedCount ?? 0,
    capacity: session.capacity,
    memberName,
    memberEmail,
    memberPlanLabel,
  };

  // The member's own booking confirmation — routed through
  // dispatchToMembers exactly like every other member-facing email this
  // app sends, so EMAIL TEST MODE governs it identically (reroutes to
  // Doc's inbox with a [TEST] banner until the switch is LIVE).
  try {
    const confirmation = buildBookingConfirmationEmail(facts);
    const dispatchResult = await dispatchToMembers(confirmation.subject, confirmation.html, [
      { email: memberEmail, display_name: memberName },
    ]);
    if (!dispatchResult.ok) {
      console.error('send-booking-email: member confirmation dispatch failed', dispatchResult.errors);
    }
  } catch (err) {
    console.error('send-booking-email: member confirmation send failed', err);
  }

  // The owner's own alert — same destination/exemption as the existing
  // New Member Alert and Payment Alert: a direct sendEmail() call, never
  // routed through dispatchToMembers, so EMAIL TEST MODE has no bearing on
  // it at all.
  try {
    const alert = buildOwnerBookingAlert(facts);
    const result = await sendEmail({ from: FROM_ALERTS, to: OWNER_EMAIL, subject: alert.subject, text: alert.text });
    if (!result.ok) {
      console.error('send-booking-email: owner alert failed', result.error);
    }
  } catch (err) {
    console.error('send-booking-email: owner alert threw', err);
  }

  return json({ received: true });
});

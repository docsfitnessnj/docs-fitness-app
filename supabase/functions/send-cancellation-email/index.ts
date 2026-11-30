import { corsHeaders } from '../_shared/cors.ts';
import { verifyWebhookSecret } from '../_shared/webhookAuth.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';
import { sendEmail } from '../_shared/resend.ts';
import { dispatchToMembers } from '../_shared/memberEmailDispatch.ts';
import { deriveMemberPlanLabel } from '../_shared/memberPlanLabel.ts';
import { buildCancellationConfirmationEmail, buildOwnerCancellationAlert, CancellationFacts, BookingPaymentMethod } from '../_shared/bookingEmails.ts';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

const OWNER_EMAIL = 'docsfitnessnj@gmail.com';
const FROM_ALERTS = "Doc's Fitness Alerts <alerts@docsfitnessnj.com>";
const LATE_CANCEL_WINDOW_MS = 6 * 60 * 60 * 1000;

// Called by migration_040.sql's class_bookings_notify_cancelled trigger
// over pg_net -- same verify_jwt=false / shared-secret shape as
// send-booking-email. Receives `{booking_id, canceled_by}` -- canceled_by
// is the ONE fact this function genuinely cannot re-derive on its own
// (auth.uid() at the moment of the UPDATE, which only the trigger itself
// can see; this function runs later, as a plain HTTP request with no
// member JWT/session context at all, under the service role) -- every
// other fact is re-queried live, same reasoning as send-booking-email.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (!verifyWebhookSecret(req)) return json({ error: 'Unauthorized' }, 401);

  const body = await req.json().catch(() => ({}));
  const bookingId: string | undefined = body.booking_id;
  const canceledBy: 'Member' | 'Doc' = body.canceled_by === 'Doc' ? 'Doc' : 'Member';
  if (!bookingId) return json({ error: 'booking_id is required' }, 400);

  const admin = getSupabaseAdmin();

  const { data: booking } = await admin
    .from('class_bookings')
    .select('user_id, session_id, payment_method, stripe_checkout_session_id, cancelled_at')
    .eq('id', bookingId)
    .maybeSingle();
  if (!booking) {
    console.error('send-cancellation-email: booking not found', bookingId);
    return json({ received: true, skipped: 'booking_not_found' });
  }

  const { data: session } = await admin
    .from('class_sessions')
    .select('class_name, start_at, capacity')
    .eq('id', booking.session_id)
    .maybeSingle();
  if (!session) {
    console.error('send-cancellation-email: session not found', booking.session_id);
    return json({ received: true, skipped: 'session_not_found' });
  }

  const { count: bookedCount } = await admin
    .from('class_bookings')
    .select('id', { count: 'exact', head: true })
    .eq('session_id', booking.session_id)
    .eq('status', 'booked');

  const paymentMethod = booking.payment_method as BookingPaymentMethod;

  // Only meaningful for pack_credit. refund_class_pack_credit()
  // (migration_019.sql) "silently does nothing (returns zero rows) if the
  // caller has no pack with room for a refund" -- this function has no
  // way to see that specific call's own return value (it runs later, as
  // an independent HTTP request), so packRefundApplied is approximated
  // from the member's own current pack state: whether ANY of their packs
  // is still unexpired right now. For THIS cancellation, the booking's
  // own pack_credit payment method means a credit really was spent from
  // some pack at booking time, which by construction left that exact pack
  // below its own total_credits -- so an unexpired pack existing here
  // means the refund almost certainly landed on it; the only way it
  // genuinely could not have is if every one of the member's packs
  // expired in the (near-instantaneous) gap between the cancellation
  // committing and this function running, which this honestly still
  // reports correctly as no refund applied (no eligible pack = no refund
  // line, exactly matching refund_class_pack_credit()'s own real
  // behavior). See AGENTS.md's own Round 76 writeup for this reasoning in
  // full, reported rather than silently assumed.
  let packCreditsRemaining: number | null = null;
  let packRefundApplied = false;
  if (paymentMethod === 'pack_credit') {
    const { data: pack } = await admin
      .from('class_packs')
      .select('credits_remaining')
      .eq('user_id', booking.user_id)
      .gt('expires_at', new Date().toISOString())
      .order('expires_at', { ascending: true })
      .limit(1)
      .maybeSingle();
    if (pack) {
      packCreditsRemaining = pack.credits_remaining;
      packRefundApplied = true;
    }
  }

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

  const cancelledAtMs = booking.cancelled_at ? new Date(booking.cancelled_at).getTime() : Date.now();
  const startAtMs = new Date(session.start_at).getTime();
  const isLateCancel = startAtMs - cancelledAtMs <= LATE_CANCEL_WINDOW_MS;

  const facts: CancellationFacts = {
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
    canceledBy,
    packRefundApplied,
    isLateCancel,
  };

  try {
    const confirmation = buildCancellationConfirmationEmail(facts);
    const dispatchResult = await dispatchToMembers(confirmation.subject, confirmation.html, [
      { email: memberEmail, display_name: memberName },
    ]);
    if (!dispatchResult.ok) {
      console.error('send-cancellation-email: member confirmation dispatch failed', dispatchResult.errors);
    }
  } catch (err) {
    console.error('send-cancellation-email: member confirmation send failed', err);
  }

  try {
    const alert = buildOwnerCancellationAlert(facts);
    const result = await sendEmail({ from: FROM_ALERTS, to: OWNER_EMAIL, subject: alert.subject, text: alert.text });
    if (!result.ok) {
      console.error('send-cancellation-email: owner alert failed', result.error);
    }
  } catch (err) {
    console.error('send-cancellation-email: owner alert threw', err);
  }

  return json({ received: true });
});

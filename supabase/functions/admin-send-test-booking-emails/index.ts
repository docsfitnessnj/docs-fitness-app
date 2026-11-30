import { corsHeaders } from '../_shared/cors.ts';
import { getSupabaseAdmin, getSupabaseForUser } from '../_shared/supabaseAdmin.ts';
import { sendEmail } from '../_shared/resend.ts';
import { MEMBER_REPLY_TO } from '../_shared/memberEmailDispatchCore.ts';
import {
  buildBookingConfirmationEmail,
  buildCancellationConfirmationEmail,
  buildOwnerBookingAlert,
  buildOwnerCancellationAlert,
  BookingFacts,
  CancellationFacts,
} from '../_shared/bookingEmails.ts';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

const OWNER_EMAIL = 'docsfitnessnj@gmail.com';
const FROM_MEMBER = "Doc's Fitness <doc@docsfitnessnj.com>";
const FROM_ALERTS = "Doc's Fitness Alerts <alerts@docsfitnessnj.com>";

// A plausible, representative sample booking -- a pack-credit booking for
// Dawn Patrol, roughly a day from now, so the rendered class date/time is
// always real and in the future regardless of when this is actually run.
function sampleBookingFacts(): BookingFacts {
  const start = new Date(Date.now() + 24 * 60 * 60 * 1000);
  start.setUTCHours(10, 30, 0, 0); // ~5:30 AM ET
  return {
    className: 'Dawn Patrol',
    startAtIso: start.toISOString(),
    paymentMethod: 'pack_credit',
    packCreditsRemaining: 6,
    amountCents: null,
    bookedCount: 14,
    capacity: 50,
    memberName: 'Jamie Test',
    memberEmail: 'jamie.test@example.com',
    memberPlanLabel: '10 Class Pack',
  };
}

// A SECOND sample, specifically inside the 6-hour cutoff, so the owner
// cancellation alert's own LATE CANCEL line has something real to show
// every time this button is pressed rather than only sometimes.
function sampleCancellationFacts(): CancellationFacts {
  const start = new Date(Date.now() + 2 * 60 * 60 * 1000); // 2 hours out
  const cancelledAt = new Date();
  return {
    className: 'Downbeach Pilates with Marina',
    startAtIso: start.toISOString(),
    paymentMethod: 'pilates_paid',
    packCreditsRemaining: null,
    amountCents: 2000,
    bookedCount: 7,
    capacity: null,
    memberName: 'Jamie Test',
    memberEmail: 'jamie.test@example.com',
    memberPlanLabel: 'Online (Free)',
    canceledBy: 'Member',
    packRefundApplied: false,
    isLateCancel: start.getTime() - cancelledAt.getTime() <= 6 * 60 * 60 * 1000,
  };
}

// A PERMANENT admin feature (EMAIL screen's own SEND TEST BOOKING EMAILS
// button), reachable any number of times, in either EMAIL TEST MODE --
// deliberately never imports memberEmailDispatch.ts / dispatchToMembers at
// all, the same asymmetry admin-send-test-email/admin-send-test-welcome-
// emails already establish: every one of these four sends goes straight
// to Doc's own inbox, through the exact same renderers
// send-booking-email/send-cancellation-email use, tagged so all four are
// easy to tell apart in one inbox.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const supabaseForUser = getSupabaseForUser(req.headers.get('Authorization'));
  const { data: userData, error: userError } = await supabaseForUser.auth.getUser();
  if (userError || !userData.user) return json({ error: 'Not signed in.' }, 401);

  const admin = getSupabaseAdmin();
  const { data: profile } = await admin.from('profiles').select('is_admin').eq('id', userData.user.id).maybeSingle();
  if (!profile?.is_admin) return json({ error: 'Admin only.' }, 403);

  const bookingFacts = sampleBookingFacts();
  const cancellationFacts = sampleCancellationFacts();

  const memberBooking = buildBookingConfirmationEmail(bookingFacts);
  const memberCancellation = buildCancellationConfirmationEmail(cancellationFacts);
  const ownerBooking = buildOwnerBookingAlert(bookingFacts);
  const ownerCancellation = buildOwnerCancellationAlert(cancellationFacts);

  const results = await Promise.all([
    sendEmail({ from: FROM_MEMBER, to: OWNER_EMAIL, subject: `[BOOKING TEST] ${memberBooking.subject}`, html: memberBooking.html, reply_to: MEMBER_REPLY_TO }),
    sendEmail({ from: FROM_MEMBER, to: OWNER_EMAIL, subject: `[CANCELLATION TEST] ${memberCancellation.subject}`, html: memberCancellation.html, reply_to: MEMBER_REPLY_TO }),
    sendEmail({ from: FROM_ALERTS, to: OWNER_EMAIL, subject: `[OWNER BOOKING ALERT TEST] ${ownerBooking.subject}`, text: ownerBooking.text }),
    sendEmail({ from: FROM_ALERTS, to: OWNER_EMAIL, subject: `[OWNER CANCELLATION ALERT TEST] ${ownerCancellation.subject}`, text: ownerCancellation.text }),
  ]);

  const failed = results.find((r) => !r.ok);
  if (failed) return json({ error: failed.error ?? 'Resend send failed.' }, 502);

  return json({ sent: true });
});

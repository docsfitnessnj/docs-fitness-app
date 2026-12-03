import { corsHeaders } from '../_shared/cors.ts';
import { getSupabaseAdmin, getSupabaseForUser } from '../_shared/supabaseAdmin.ts';
import { sendEmail } from '../_shared/resend.ts';
import { MEMBER_REPLY_TO } from '../_shared/memberEmailDispatchCore.ts';
import { buildTrialReminderEmail } from '../_shared/trialReminderEmail.ts';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

const OWNER_EMAIL = 'docsfitnessnj@gmail.com';
const FROM_MEMBER = "Doc's Fitness <doc@docsfitnessnj.com>";

// A PERMANENT admin feature (EMAIL screen's own SEND TEST TRIAL REMINDER
// button), reachable any number of times, in either EMAIL TEST MODE --
// deliberately never imports memberEmailDispatch.ts / dispatchToMembers at
// all, the same asymmetry admin-send-test-email/admin-send-test-welcome-
// emails/admin-send-test-booking-emails already establish: this send goes
// straight to Doc's own inbox, through the exact same renderer
// send-trial-reminder-email and stripe-webhook's own real-time case use.
// Always a trial ending 3 days from the moment this is pressed, so the
// rendered [DATE] is always real and in the future regardless of when
// this is actually run.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const supabaseForUser = getSupabaseForUser(req.headers.get('Authorization'));
  const { data: userData, error: userError } = await supabaseForUser.auth.getUser();
  if (userError || !userData.user) return json({ error: 'Not signed in.' }, 401);

  const admin = getSupabaseAdmin();
  const { data: profile } = await admin.from('profiles').select('is_admin').eq('id', userData.user.id).maybeSingle();
  if (!profile?.is_admin) return json({ error: 'Admin only.' }, 403);

  const trialEndIso = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
  const reminder = buildTrialReminderEmail(trialEndIso);

  const result = await sendEmail({
    from: FROM_MEMBER,
    to: OWNER_EMAIL,
    subject: `[TRIAL REMINDER TEST] ${reminder.subject}`,
    html: reminder.html,
    reply_to: MEMBER_REPLY_TO,
  });

  if (!result.ok) return json({ error: result.error ?? 'Resend send failed.' }, 502);
  return json({ sent: true });
});

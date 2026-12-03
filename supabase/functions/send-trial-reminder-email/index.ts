import { corsHeaders } from '../_shared/cors.ts';
import { verifyWebhookSecret } from '../_shared/webhookAuth.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';
import { dispatchToMembers } from '../_shared/memberEmailDispatch.ts';
import { buildTrialReminderEmail } from '../_shared/trialReminderEmail.ts';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

// Called by migration_046.sql's send_trial_ending_reminders_if_due() daily
// pg_cron sweep over pg_net -- the backstop for the preferred, real-time
// trigger (stripe-webhook's own customer.subscription.trial_will_end
// case; see that file's own top comment and this app's README for why a
// backstop exists at all). The real atomic claim already happened
// atomically inside that SQL function, per candidate, before this call
// was ever made, so this function has no idempotency logic of its own --
// it only ever receives a request for a trial the database has ALREADY
// determined, exactly once.
//
// Takes only {user_id} and re-derives everything else live -- the
// identical "pass an id, re-query everything" shape every other
// trigger-fired email in this app already uses (send-booking-email's own
// {booking_id}, send-weekly-release-email's own {week_id}). verify_jwt is
// false (config.toml), same as every other pg_net-called function; the
// real gate is verifyWebhookSecret().
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (!verifyWebhookSecret(req)) return json({ error: 'Unauthorized' }, 401);

  const body = await req.json().catch(() => ({}));
  const userId: string | undefined = body.user_id;
  if (!userId) return json({ error: 'user_id is required' }, 400);

  const admin = getSupabaseAdmin();

  const { data: subscription } = await admin.from('subscriptions').select('trial_end').eq('user_id', userId).maybeSingle();
  if (!subscription?.trial_end) {
    console.error('send-trial-reminder-email: no live trial_end found for', userId);
    return json({ received: true, skipped: 'no_trial_end' });
  }

  const { data: authUser } = await admin.auth.admin.getUserById(userId);
  const email = authUser?.user?.email;
  if (!email) {
    console.error('send-trial-reminder-email: no email found for', userId);
    return json({ received: true, skipped: 'no_email' });
  }
  const { data: profile } = await admin.from('profiles').select('display_name').eq('id', userId).maybeSingle();

  try {
    const reminder = buildTrialReminderEmail(subscription.trial_end);
    const dispatchResult = await dispatchToMembers(reminder.subject, reminder.html, [
      { email, display_name: profile?.display_name ?? 'Member' },
    ]);
    if (!dispatchResult.ok) {
      console.error('send-trial-reminder-email: dispatch failed', dispatchResult.errors);
    }
    return json({ sent: dispatchResult.ok, errors: dispatchResult.errors });
  } catch (err) {
    console.error('send-trial-reminder-email: send failed', err);
    return json({ error: 'send failed' }, 500);
  }
});

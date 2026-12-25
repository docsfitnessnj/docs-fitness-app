import { corsHeaders } from '../_shared/cors.ts';
import { verifyWebhookSecret } from '../_shared/webhookAuth.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';
import { dispatchToMembers, Recipient } from '../_shared/memberEmailDispatch.ts';
import { buildClassCanceledEmail, buildClassRestoredEmail, BookingPaymentMethod, RenderedEmail } from '../_shared/bookingEmails.ts';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

// Called once by admin_cancel_class_session() and once by
// admin_restore_class_session() (migration_069), with the shared secret. Mails
// everyone whose booking that one cancellation took, in as few sends as there
// are different emails, so a full class never runs into Resend's rate limit.
// EMAIL TEST MODE is dispatchToMembers' job, as for every member email.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (!verifyWebhookSecret(req)) return json({ error: 'Unauthorized' }, 401);

  const { session_id: sessionId, cancel_number: cancelNumber, change } = await req.json().catch(() => ({}));
  if (!sessionId || !cancelNumber || (change !== 'canceled' && change !== 'restored')) {
    return json({ error: 'session_id, cancel_number and change are required' }, 400);
  }

  const admin = getSupabaseAdmin();
  const { data: session, error: sessionError } = await admin.from('class_sessions').select('class_name, start_at').eq('id', sessionId).maybeSingle();
  const { data: bookings, error: bookingsError } = await admin
    .from('class_bookings')
    .select('user_id, payment_method, profiles(display_name)')
    .eq('session_id', sessionId)
    .eq('class_cancel_number', cancelNumber);
  if (sessionError || bookingsError || !session) {
    console.error('send-class-change-email: could not read the class', sessionId, sessionError ?? bookingsError);
    return json({ error: 'Could not read the class' }, 500);
  }

  const groups = new Map<string, { email: RenderedEmail; recipients: Recipient[] }>();
  for (const booking of bookings ?? []) {
    const { data: authUser } = await admin.auth.admin.getUserById(booking.user_id);
    const address = authUser?.user?.email;
    if (!address) {
      console.error('send-class-change-email: no email for', booking.user_id);
      continue;
    }
    const email =
      change === 'canceled'
        ? buildClassCanceledEmail(session.class_name, session.start_at, booking.payment_method as BookingPaymentMethod)
        : buildClassRestoredEmail(session.class_name, session.start_at);
    const profile = (Array.isArray(booking.profiles) ? booking.profiles[0] : booking.profiles) as { display_name: string | null } | null;
    const group = groups.get(email.html) ?? { email, recipients: [] };
    group.recipients.push({ email: address, display_name: profile?.display_name?.trim() || 'Member' });
    groups.set(email.html, group);
  }

  for (const { email, recipients } of groups.values()) {
    const result = await dispatchToMembers(email.subject, email.html, recipients);
    if (!result.ok) console.error('send-class-change-email: dispatch failed', result.errors);
  }
  return json({ received: true });
});

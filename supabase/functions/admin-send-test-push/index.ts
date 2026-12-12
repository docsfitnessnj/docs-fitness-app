import { corsHeaders } from '../_shared/cors.ts';
import { getSupabaseAdmin, getSupabaseForUser } from '../_shared/supabaseAdmin.ts';
import { sendWebPush } from '../_shared/webPush.ts';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

// CHECKPOINT 3, item 2c: PUSH SETUP's own SEND TEST TO MY DEVICES button —
// a permanent, repeatable admin feature, not a one-time launch step, the
// identical shape admin-send-test-email/admin-send-test-welcome-emails
// already established. Admin only (verify_jwt = true, config.toml, plus
// the explicit is_admin check below). Deliberately bypasses PUSH TEST MODE
// entirely (never reads push_settings.mode at all) — this always sends
// directly to the CALLER'S OWN devices, regardless of whatever the switch
// currently is, so Doc can confirm her own phone actually receives a real
// push before trusting the rest of the system.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const supabaseForUser = getSupabaseForUser(req.headers.get('Authorization'));
  const { data: userData, error: userError } = await supabaseForUser.auth.getUser();
  if (userError || !userData.user) return json({ error: 'Not signed in.' }, 401);

  const admin = getSupabaseAdmin();
  const { data: profile } = await admin.from('profiles').select('is_admin').eq('id', userData.user.id).maybeSingle();
  if (!profile?.is_admin) return json({ error: 'Admin only.' }, 403);

  const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY');
  const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY');
  const vapidSubject = Deno.env.get('VAPID_SUBJECT');
  if (!vapidPublicKey || !vapidPrivateKey || !vapidSubject) {
    return json({ error: 'Push keys are not saved yet. Follow the steps above first.' }, 400);
  }

  const { data: subscriptions } = await admin
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .eq('user_id', userData.user.id);

  if (!subscriptions || subscriptions.length === 0) {
    return json({ error: 'This device is not registered for notifications yet. Turn on notifications in Settings first.' }, 404);
  }

  const payload = {
    title: 'Test Notification',
    body: 'If you can see this, push notifications are working.',
    url: 'community',
  };

  let sent = 0;
  const errors: string[] = [];
  for (const sub of subscriptions) {
    const result = await sendWebPush(sub, vapidSubject, vapidPublicKey, vapidPrivateKey, payload);
    if (result.ok) {
      sent++;
    } else if (result.gone) {
      await admin.from('push_subscriptions').delete().eq('id', sub.id);
    } else {
      errors.push(result.error ?? `push failed (status ${result.status})`);
    }
  }

  if (sent === 0) {
    return json({ error: errors[0] ?? 'Every device failed to receive the test push.' }, 502);
  }
  return json({ sent, devices: subscriptions.length });
});

import { corsHeaders } from '../_shared/cors.ts';
import { verifyWebhookSecret } from '../_shared/webhookAuth.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';
import { sendWebPush, PushSubscriptionRow } from '../_shared/webPush.ts';
import { buildPushDeepLinkUrl } from '../_shared/pushDeepLink.ts';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

// CHECKPOINT 3, item 1d/3: the ONE real push sender. Called only by
// migration_054.sql's process_push_outbox_if_due() (the 5-minute pg_cron
// tick) over pg_net, with a request this app's own database has already
// decided, exactly once, by atomically claiming the real push_outbox
// row(s) before this was ever dispatched -- this function has no
// idempotency logic of its own, same shape as send-trial-reminder-email's
// own top comment already explains for the identical reason. verify_jwt
// is false (config.toml); the real gate is verifyWebhookSecret().
//
// Takes {user_id, title, body, url, urgent, announcement_id} and does
// everything else live: looks up the real VAPID keys, the real target's
// admin/device rows, and -- item 3's own PUSH TEST MODE -- reroutes a
// non-admin's notification to every admin's own devices instead of
// sending it for real, whenever push_settings.mode is still 'test'. This
// mirrors the EXACT reroute shape memberEmailDispatchCore.ts's own TEST
// branch already established for email (never silently drop it, always
// show SOMEONE what it would have looked like, every admin device sees
// it, never the real member) -- "notifications only go to admin
// accounts" (the brief's own item 3) is true either way: in TEST mode the
// real receiving DEVICE is always an admin's, whether the notification
// was conceptually for an admin or not.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (!verifyWebhookSecret(req)) return json({ error: 'Unauthorized' }, 401);

  const body = await req.json().catch(() => ({}));
  const userId: string | undefined = body.user_id;
  const title: string | undefined = body.title;
  const pushBody: string | undefined = body.body;
  const urlCode: string | undefined = body.url;
  const announcementId: string | null = body.announcement_id ?? null;
  if (!userId || !title || !pushBody) return json({ error: 'user_id, title, and body are required' }, 400);

  const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY');
  const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY');
  const vapidSubject = Deno.env.get('VAPID_SUBJECT');
  if (!vapidPublicKey || !vapidPrivateKey || !vapidSubject) {
    console.error('send-push: VAPID keys are not configured, skipping');
    return json({ received: true, skipped: 'no_vapid_keys' });
  }

  const admin = getSupabaseAdmin();

  const { data: settings } = await admin.from('push_settings').select('mode').eq('id', 1).maybeSingle();
  const mode: 'test' | 'live' = settings?.mode === 'live' ? 'live' : 'test';

  const { data: targetProfile } = await admin.from('profiles').select('is_admin, display_name').eq('id', userId).maybeSingle();
  const targetIsAdmin = !!targetProfile?.is_admin;

  let sendTitle = title;
  let sendBody = pushBody;
  let recipientIds: string[] = [userId];

  if (mode === 'test' && !targetIsAdmin) {
    const { data: admins } = await admin.from('profiles').select('id').eq('is_admin', true);
    recipientIds = (admins ?? []).map((a) => a.id);
    sendTitle = `[TEST] ${title}`;
    sendBody = `${pushBody} (Intended for: ${targetProfile?.display_name ?? 'a member'})`;
  }

  if (recipientIds.length === 0) {
    return json({ received: true, skipped: 'no_recipients' });
  }

  const { data: subscriptions } = await admin
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .in('user_id', recipientIds);

  if (!subscriptions || subscriptions.length === 0) {
    return json({ received: true, skipped: 'no_devices' });
  }

  const deepLinkUrl = buildPushDeepLinkUrl(urlCode);
  const payload = { title: sendTitle, body: sendBody, url: deepLinkUrl };

  let sentCount = 0;
  for (const sub of subscriptions as (PushSubscriptionRow & { id: string })[]) {
    const result = await sendWebPush(sub, vapidSubject, vapidPublicKey, vapidPrivateKey, payload);
    if (result.ok) {
      sentCount++;
    } else if (result.gone) {
      await admin.from('push_subscriptions').delete().eq('id', sub.id);
    } else {
      console.error('send-push: delivery failed', result.status, result.error);
    }
  }

  if (announcementId && sentCount > 0) {
    await admin.rpc('increment_announcement_reach', { p_announcement_id: announcementId, p_count: sentCount });
  }

  return json({ sent: sentCount, devices: subscriptions.length, rerouted: mode === 'test' && !targetIsAdmin });
});

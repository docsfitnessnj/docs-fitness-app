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
//
// CHECKPOINT 3 TUNE UP 1, item 1/3: the real home screen app icon badge
// number, read live, per FINAL recipient, right here -- never a count
// passed in from the caller and blindly forwarded. This is the one real
// place that already knows exactly which account(s) a push is actually
// about to land on, AFTER any PUSH TEST MODE reroute has already
// happened above -- a borrowed badge computed for the ORIGINAL target
// user_id would be flatly wrong the instant TEST mode reroutes to a
// different admin's own device; reading each recipient's own current
// unread count here, right before encrypting their own payload, means a
// TEST-mode admin device always shows its OWN real badge number, and a
// real LIVE-mode member always sees the exact same thing this
// computation would have produced for them directly either way.
//
// CHECKPOINT 3 TUNE UP 3: the badge itself is now a live count against
// the real notifications table (migration_058), read through the
// dedicated, service-role-only unread_notification_counts_for RPC --
// never profiles.unread_notification_count, which that same migration
// drops outright in favor of this single source of truth.
//
// CHECKPOINT 3 TUNE UP 2, items 1 and 3: an announcement (or a new WOD/
// COW) is one real event with MANY recipients -- process_push_outbox_
// if_due() calls this function once PER RECIPIENT, so in TEST mode,
// where every one of those non-admin recipients independently reroutes
// to the same admin device(s), the old code sent one real push per
// recipient, every one identical apart from its own "(Intended for:
// name)" tail. Doc's own real report: 24 copies of one announcement, on
// one phone.
//
// The fix lives entirely here, never in the SQL grouping/dispatch loop
// (which still calls this function once per row, unchanged, for every
// type -- LIVE mode behavior stays exactly "one per member" by
// construction, since this whole reroute branch below never runs in
// LIVE mode at all). For the three types that genuinely "go to
// everyone" as one administrative broadcast action (announcement,
// new_wod, new_cow -- the three whose own dedupe_key is identical
// across every recipient, confirmed by reading enqueue_push's own real
// call sites: a class_canceled/class_changed dedupe_key is ALSO shared
// across a session's own booked members, but item 3 explicitly says to
// KEEP the Intended For tag for those, so they are deliberately left
// out of this set and never collapsed), a small, race-safe dedup table
// (push_test_broadcast_dedup, migration_056) is consulted right before
// ever rerouting: the first of the 24 calls to reach it inserts
// (type, dedupe_key) and proceeds exactly as before; every later call
// for the SAME real event hits the table's own unique constraint and
// returns immediately, sending nothing at all. This has to be a real
// database constraint, not a check-then-insert in application code --
// net.http_post is fire-and-forget, so the SQL loop fires all 24 calls
// in rapid succession and pg_net's own background workers can process
// several of them concurrently; only a unique index genuinely
// serializes "which one call gets to be first" correctly. Any OTHER
// insert error (never a unique violation) fails OPEN -- still sends --
// rather than silently drop a real notification over an unrelated
// database problem.
//
// The Intended For tag itself is now skipped for exactly these same
// three broadcast types, in TEST mode, admin reroute or not -- "Do not
// add (Intended for: name) to announcements, since they go to
// everyone" (item 3), with every other personal type (reply, mention,
// class_reminder, class_canceled, class_changed, trial_ending)
// completely untouched, still tagged exactly as before.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (!verifyWebhookSecret(req)) return json({ error: 'Unauthorized' }, 401);

  const body = await req.json().catch(() => ({}));
  const userId: string | undefined = body.user_id;
  const title: string | undefined = body.title;
  const pushBody: string | undefined = body.body;
  const urlCode: string | undefined = body.url;
  const announcementId: string | null = body.announcement_id ?? null;
  const notifType: string | undefined = body.type;
  const dedupeKey: string | undefined = body.dedupe_key;
  if (!userId || !title || !pushBody) return json({ error: 'user_id, title, and body are required' }, 400);

  // CHECKPOINT 3 TUNE UP 2, item 1/3: the three types whose own real
  // event genuinely has many recipients at once -- see this file's own
  // top comment for why class_canceled/class_changed, which share the
  // identical structural shape, are deliberately excluded here.
  const BROADCAST_TYPES = new Set(['announcement', 'new_wod', 'new_cow']);
  const isBroadcastType = !!notifType && BROADCAST_TYPES.has(notifType);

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
    if (isBroadcastType && dedupeKey) {
      const { error: dedupeError } = await admin
        .from('push_test_broadcast_dedup')
        .insert({ type: notifType, dedupe_key: dedupeKey });
      if (dedupeError && dedupeError.code === '23505') {
        // Already sent one TEST-mode copy of this exact broadcast event
        // to admin devices -- this is one of the other 23 identical,
        // per-recipient calls for the SAME real event (one
        // announcement, one new WOD, one new COW), never a different
        // event (the table's own key is type + dedupe_key, and every
        // real event has its own distinct dedupe_key). Skip entirely.
        return json({ received: true, skipped: 'broadcast_already_sent_in_test_mode' });
      }
      // Any other insert error (not a unique violation) fails open --
      // fall through and still send below.
    }
    const { data: admins } = await admin.from('profiles').select('id').eq('is_admin', true);
    recipientIds = (admins ?? []).map((a) => a.id);
    sendTitle = `[TEST] ${title}`;
    if (!isBroadcastType) {
      sendBody = `${pushBody} (Intended for: ${targetProfile?.display_name ?? 'a member'})`;
    }
  }

  if (recipientIds.length === 0) {
    return json({ received: true, skipped: 'no_recipients' });
  }

  const { data: subscriptions } = await admin
    .from('push_subscriptions')
    .select('id, user_id, endpoint, p256dh, auth')
    .in('user_id', recipientIds);

  if (!subscriptions || subscriptions.length === 0) {
    return json({ received: true, skipped: 'no_devices' });
  }

  // CHECKPOINT 3 TUNE UP 1/3: each real, final recipient's own live badge
  // number -- see this file's own top comment. `recipientIds` is already
  // the POST-reroute list, so this is always the account whose device is
  // actually about to receive the push, never the one the notification
  // was originally about. Reads the real notifications table itself
  // (migration_058) via the one RPC granted only to service_role.
  const { data: badgeRows } = await admin.rpc('unread_notification_counts_for', { p_user_ids: recipientIds });
  const badgeByUserId = new Map<string, number>(
    ((badgeRows ?? []) as { user_id: string; unread_count: number | null }[]).map((r) => [r.user_id, r.unread_count ?? 0])
  );

  const deepLinkUrl = buildPushDeepLinkUrl(urlCode);

  let sentCount = 0;
  for (const sub of subscriptions as (PushSubscriptionRow & { id: string; user_id: string })[]) {
    const badge = badgeByUserId.get(sub.user_id) ?? 0;
    const payload = { title: sendTitle, body: sendBody, url: deepLinkUrl, badge };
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

import { corsHeaders } from '../_shared/cors.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';
import { verifySvixSignature } from '../_shared/svixVerify.ts';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

type ResendContactEvent = {
  type: string;
  data?: {
    email?: string;
    unsubscribed?: boolean;
  };
};

// FIX ROUND, item 11b: Resend -> app sync. The one thing this function
// ever does is flip profiles.newsletter_opt_in to FALSE when Resend tells
// us a member genuinely unsubscribed -- directly from this email's own
// footer link, or Resend's own hosted preference center. Deliberately
// narrow and one-directional, matching the brief's own exact wording ("If
// a member unsubscribes... their app toggle turns off to match") -- a
// contact.updated event reporting unsubscribed: false (a re-subscribe via
// Resend's own dashboard) is NOT handled here, since turning the app's own
// toggle back ON from outside the app was never asked for; a member who
// wants newsletter emails again flips the real Settings toggle, which
// re-adds/un-unsubscribes them through sync-newsletter-contact the normal
// way. A contact.deleted event is treated the same as unsubscribed: true
// -- a deleted contact can't receive anything either way.
//
// verify_jwt is false (config.toml) -- Resend has no Supabase session at
// all, so Svix's own HMAC signature (see svixVerify.ts) is the real gate
// here, the identical "verify a different way" shape stripe-webhook
// already uses with Stripe's own signature header. The raw body text is
// read and verified BEFORE any JSON.parse touches it -- reserializing a
// parsed object first would silently invalidate every real signature,
// since key order/whitespace can differ from what Resend originally sent.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const secret = Deno.env.get('RESEND_WEBHOOK_SECRET');
  if (!secret) {
    console.error('resend-contact-webhook: RESEND_WEBHOOK_SECRET is not set');
    return json({ error: 'Not configured' }, 500);
  }

  const rawBody = await req.text();
  const verifyResult = await verifySvixSignature({
    secret,
    svixId: req.headers.get('svix-id') ?? '',
    svixTimestamp: req.headers.get('svix-timestamp') ?? '',
    svixSignature: req.headers.get('svix-signature') ?? '',
    body: rawBody,
  });
  if (!verifyResult.valid) {
    console.error('resend-contact-webhook: signature verification failed', verifyResult.reason);
    return json({ error: 'Invalid signature' }, 401);
  }

  let event: ResendContactEvent;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const email = event.data?.email;
  const isUnsubscribeEvent =
    (event.type === 'contact.updated' && event.data?.unsubscribed === true) || event.type === 'contact.deleted';

  if (!email || !isUnsubscribeEvent) {
    // Every other event type (contact.created, a resubscribe, anything
    // else Resend might ever add) is a genuine, expected no-op here --
    // never an error.
    return json({ received: true, acted: false });
  }

  try {
    const admin = getSupabaseAdmin();
    const { data: profileId, error: lookupError } = await admin.rpc('find_profile_id_by_email', { p_email: email });
    if (lookupError) {
      console.error('resend-contact-webhook: profile lookup failed', lookupError);
      return json({ received: true, acted: false });
    }
    if (!profileId) {
      // A real Resend contact that simply isn't a Supabase member -- the
      // owner's own test contacts, or anyone added straight from the
      // Resend dashboard. Not an error.
      return json({ received: true, acted: false });
    }
    const { error: updateError } = await admin.from('profiles').update({ newsletter_opt_in: false }).eq('id', profileId);
    if (updateError) {
      console.error('resend-contact-webhook: profile update failed', updateError);
      return json({ received: true, acted: false });
    }
    return json({ received: true, acted: true });
  } catch (err) {
    console.error('resend-contact-webhook: unexpected error', err);
    return json({ received: true, acted: false });
  }
});

import { corsHeaders } from '../_shared/cors.ts';
import { getSupabaseAdmin, getSupabaseForUser } from '../_shared/supabaseAdmin.ts';
import { findOrCreateAudience, setContactSubscribed, NEWSLETTER_AUDIENCE_NAME } from '../_shared/resend.ts';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

// FIX ROUND, item 11a: the app -> Resend direction of newsletter sync.
// Called from ProfileContext.tsx's setNewsletterOptIn, alongside (not
// instead of) its own existing profiles.newsletter_opt_in write -- that
// write is what the rest of this app reads for "is this member opted in,"
// this call is what actually keeps the real Resend Audience in sync with
// it. Member-authenticated (verify_jwt stays the Supabase default) -- the
// email/display name come from the CALLER's own verified session
// (supabaseForUser.auth.getUser(), which already carries the signed-in
// user's own real email), never a client-supplied value, so there's no
// way for a member to subscribe/unsubscribe anyone but themselves.
//
// A failure here is logged and returned, but setNewsletterOptIn's own
// caller already treats this as best-effort (the Settings toggle reflects
// instantly either way) -- same "never worth failing a UI action over"
// posture as every other best-effort Resend call in this codebase.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    const supabaseForUser = getSupabaseForUser(req.headers.get('Authorization'));
    const { data: userData, error: userError } = await supabaseForUser.auth.getUser();
    if (userError || !userData.user?.email) {
      return json({ error: 'Not signed in.' }, 401);
    }

    const body = await req.json().catch(() => ({}));
    const subscribed = !!body.subscribed;

    const admin = getSupabaseAdmin();
    const { data: profileRow } = await admin
      .from('profiles')
      .select('display_name')
      .eq('id', userData.user.id)
      .maybeSingle();

    const audienceId = await findOrCreateAudience(NEWSLETTER_AUDIENCE_NAME);
    if (!audienceId) {
      return json({ error: "Couldn't reach the newsletter audience right now." }, 500);
    }

    const result = await setContactSubscribed(audienceId, userData.user.email, subscribed, profileRow?.display_name ?? undefined);
    if (!result.ok) {
      console.error('sync-newsletter-contact: Resend sync failed', result.error);
      return json({ error: result.error ?? "Couldn't sync with the newsletter right now." }, 502);
    }

    return json({ ok: true });
  } catch (err) {
    console.error('sync-newsletter-contact error', err);
    return json({ error: "Couldn't sync with the newsletter right now." }, 500);
  }
});

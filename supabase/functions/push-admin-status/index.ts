import { corsHeaders } from '../_shared/cors.ts';
import { getSupabaseAdmin, getSupabaseForUser } from '../_shared/supabaseAdmin.ts';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

// CHECKPOINT 3, item 2c: PUSH SETUP's own status readout. Admin only
// (verify_jwt = true, config.toml, plus the explicit is_admin check below —
// the same double gate every other admin-only Edge Function in this app
// uses). Reports only WHETHER each of the three VAPID secrets is set —
// never their value, and never VAPID_PRIVATE_KEY's value under any
// circumstance, anywhere, per this round's own item 2's hard rule. Also
// reports the current push_settings.mode (test/live) so PUSH SETUP and the
// EMAIL admin screen's own PUSH TEST MODE switch always agree on the real,
// current value.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST' && req.method !== 'GET') return json({ error: 'Method not allowed' }, 405);

  const supabaseForUser = getSupabaseForUser(req.headers.get('Authorization'));
  const { data: userData, error: userError } = await supabaseForUser.auth.getUser();
  if (userError || !userData.user) return json({ error: 'Not signed in.' }, 401);

  const admin = getSupabaseAdmin();
  const { data: profile } = await admin.from('profiles').select('is_admin').eq('id', userData.user.id).maybeSingle();
  if (!profile?.is_admin) return json({ error: 'Admin only.' }, 403);

  const publicKeySet = !!Deno.env.get('VAPID_PUBLIC_KEY');
  const privateKeySet = !!Deno.env.get('VAPID_PRIVATE_KEY');
  const subjectSet = !!Deno.env.get('VAPID_SUBJECT');

  const { data: settings } = await admin.from('push_settings').select('mode').eq('id', 1).maybeSingle();
  const mode: 'test' | 'live' = settings?.mode === 'live' ? 'live' : 'test';

  const { count: subscriptionCount } = await admin
    .from('push_subscriptions')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userData.user.id);

  return json({
    publicKeySet,
    privateKeySet,
    subjectSet,
    ready: publicKeySet && privateKeySet && subjectSet,
    mode,
    myDeviceCount: subscriptionCount ?? 0,
  });
});

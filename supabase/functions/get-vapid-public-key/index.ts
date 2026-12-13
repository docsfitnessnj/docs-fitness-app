import { corsHeaders } from '../_shared/cors.ts';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

// CHECKPOINT 3, item 2b: the app reads the VAPID public key from here at
// runtime, never from a hardcoded value in the client bundle — so the real
// key pair lives only in Supabase (generated once, by hand, in PUSH SETUP)
// and never has to be committed to the repo at all. Public, no login
// required (verify_jwt = false, config.toml): a VAPID public key is, by
// its own cryptographic design, safe for anyone to see — it's the exact
// value every push service already receives on every send — only the
// PRIVATE key is a secret, and this function never reads or returns it.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY');
  if (!publicKey) return json({ error: 'Push notifications are not set up yet.' }, 404);

  return json({ publicKey });
});

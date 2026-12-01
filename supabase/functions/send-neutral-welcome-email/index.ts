import { corsHeaders } from '../_shared/cors.ts';
import { verifyWebhookSecret } from '../_shared/webhookAuth.ts';
import { dispatchToMembers } from '../_shared/memberEmailDispatch.ts';
import { buildWelcomeEmail } from '../_shared/welcomeEmail.ts';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

// Called by migration_044.sql's send_neutral_welcome_emails_if_due() pg_cron
// sweep over pg_net, every 10 minutes -- the real welcome_sent_at CLAIM
// already happened atomically in that same function, inside the same
// SELECT-then-guarded-UPDATE iteration, before this HTTP call was ever
// made. This function has nothing left to decide or guard: it only ever
// receives a request for an account the database has ALREADY determined,
// exactly once, gets the neutral copy -- no second welcome_sent_at check,
// no idempotency logic of its own, by design. verify_jwt is false
// (config.toml), same as every other trigger-fired email function; the
// real gate is verifyWebhookSecret().
//
// Sends through dispatchToMembers (the same enforcement point the Sunday
// Drop and the IN PERSON/CREW welcome sends all use), so EMAIL TEST MODE
// governs this exactly the same way -- in TEST mode the owner gets the
// single [TEST]-prefixed copy, and no real member receives anything until
// the owner flips LIVE.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (!verifyWebhookSecret(req)) return json({ error: 'Unauthorized' }, 401);

  const body = await req.json().catch(() => ({}));
  const email: string | undefined = body.email;
  const displayName: string = body.display_name ?? 'Member';
  if (!email) return json({ error: 'email is required' }, 400);

  try {
    const welcome = buildWelcomeEmail('neutral');
    const dispatchResult = await dispatchToMembers(welcome.subject, welcome.html, [{ email, display_name: displayName }]);
    if (!dispatchResult.ok) {
      console.error('send-neutral-welcome-email: dispatch failed', dispatchResult.errors);
    }
    return json({ sent: dispatchResult.ok, errors: dispatchResult.errors });
  } catch (err) {
    console.error('send-neutral-welcome-email: send failed', err);
    return json({ error: 'send failed' }, 500);
  }
});

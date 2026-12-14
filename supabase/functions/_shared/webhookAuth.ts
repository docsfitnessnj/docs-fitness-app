// Round 56: verifies a request genuinely came from THIS project's own
// pg_net trigger/cron calls, never a real member session — notify-new-
// signup and send-weekly-release-email both have verify_jwt = false (see
// config.toml) since a Postgres trigger/cron call carries no Supabase JWT
// at all. This is the same "verify a different way" shape stripe-webhook
// already uses with Stripe's own signature header — here the shared
// secret is set once by Doc, in two places that must match exactly: via
// `select vault.create_secret(...)` in the SQL editor (so
// migration_033.sql's trigger/cron functions can read it to send as this
// same header) and as the DB_WEBHOOK_SECRET Edge Function secret this
// checks against. See migration_033.sql's own top comment for the exact
// one-time setup steps.
// CHECKPOINT 5: a plain === on a shared secret leaks a timing signal (an
// earlier mismatched byte returns faster than a later one) -- comparing
// every character regardless of an early mismatch, the same defensive
// habit svixVerify.ts's own timingSafeEqual() already established for the
// Resend webhook, costs nothing for a secret this short and closes that
// gap for consistency across the two webhook-verification mechanisms this
// app has.
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function verifyWebhookSecret(req: Request): boolean {
  const secret = Deno.env.get('DB_WEBHOOK_SECRET');
  if (!secret) return false;
  const provided = req.headers.get('x-webhook-secret');
  if (!provided) return false;
  return timingSafeEqual(provided, secret);
}

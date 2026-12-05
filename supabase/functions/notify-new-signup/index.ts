import { corsHeaders } from '../_shared/cors.ts';
import { verifyWebhookSecret } from '../_shared/webhookAuth.ts';
import { sendEmail, findOrCreateSegment, setContactSubscribed, NEWSLETTER_SEGMENT_NAME } from '../_shared/resend.ts';
import { dispatchToMembers } from '../_shared/memberEmailDispatch.ts';
import { buildWelcomeEmail, pickWelcomeVersion } from '../_shared/welcomeEmail.ts';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

const OWNER_EMAIL = 'docsfitnessnj@gmail.com';
const FROM_ALERTS = "Doc's Fitness Alerts <alerts@docsfitnessnj.com>";

function labelForSignupPath(path: string | null): string {
  switch (path) {
    case 'online_trial':
      return 'Online Trial';
    case 'book_class':
      return 'Booking';
    case 'undecided':
      return 'Undecided (left on the About page / How Do You Train screen)';
    default:
      return 'Unknown';
  }
}

// Called by migration_044.sql's handle_new_user() trigger over pg_net —
// verify_jwt is false (config.toml), since a Postgres trigger has no
// Supabase JWT at all; verifyWebhookSecret() is the real gate instead.
// The owner alert below never touches dispatchToMembers/EMAIL TEST MODE at
// all — it's the owner's own alert, exempt from that switch by
// construction, since it only ever reaches the owner's inbox regardless.
//
// EMAIL ROUND: the new member's own welcome email no longer sends
// unconditionally here for every door -- only the IN PERSON door
// (book_class) still gets an immediate send, and only because
// handle_new_user() already atomically claimed welcome_sent_at for it, as
// part of the SAME insert that created the row (no race possible: the row
// cannot have had this flag set by anything else before it existed). The
// trigger tells this function it did so via welcome_claimed -- this
// function trusts that signal rather than re-deriving it, since the
// claim already happened, atomically, before this HTTP call was ever
// made. Every other door (online_trial, undecided, no signup_path) gets
// NOTHING here at all: it waits on stripe-webhook's own CREW send the
// instant real access is granted, or the 30-minute NEUTRAL sweep if it
// never comes -- see welcomeEmail.ts's own top comment for the full
// design.
//
// Three independent jobs, all best-effort: the plain operational ping to
// the owner, the new member's own IN PERSON welcome (when claimed), and —
// only if the signup checkbox was checked — adding the new member to the
// Resend Segment. A failure in any of these is logged, never thrown back
// at the trigger that called this (which already completed the real
// work, the profile row, before this ever ran) -- same try/catch
// isolation convention as every other email side effect in this
// codebase.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (!verifyWebhookSecret(req)) return json({ error: 'Unauthorized' }, 401);

  const body = await req.json().catch(() => ({}));
  const userId: string | undefined = body.user_id;
  const email: string | undefined = body.email;
  const displayName: string = body.display_name ?? 'Member';
  const signupPath: string | null = body.signup_path ?? null;
  const newsletterOptIn: boolean = !!body.newsletter_opt_in;
  const welcomeClaimed: boolean = !!body.welcome_claimed;

  if (!email) return json({ error: 'email is required' }, 400);

  const alertResult = await sendEmail({
    from: FROM_ALERTS,
    to: OWNER_EMAIL,
    subject: `New Signup: ${displayName}`,
    text: `${displayName} just signed up.\n\nEmail: ${email}\nPath: ${labelForSignupPath(signupPath)}`,
  });
  if (!alertResult.ok) {
    console.error('notify-new-signup: owner alert failed', alertResult.error);
  }

  if (newsletterOptIn) {
    try {
      const segmentId = await findOrCreateSegment(NEWSLETTER_SEGMENT_NAME);
      if (segmentId) {
        // Checking the box at signup is an explicit "subscribe me"
        // action, exactly like flipping the Settings toggle ON later --
        // setContactSubscribed(..., true, ...) is the one function that
        // already means that, so this reuses it directly rather than a
        // second, parallel "add" helper that would mean the same thing.
        const result = await setContactSubscribed(segmentId, email, true, displayName);
        if (!result.ok) console.error('notify-new-signup: newsletter segment add failed', result.error);
      } else {
        console.error('notify-new-signup: could not resolve the newsletter segment id');
      }
    } catch (err) {
      console.error('notify-new-signup: newsletter segment add failed', err);
    }
  }

  // EMAIL ROUND: the IN PERSON door's own immediate welcome -- the ONLY
  // door that still sends at account creation. `version` is non-null iff
  // signupPath === 'book_class' (pickWelcomeVersion's own entire rule
  // now), and welcomeClaimed is true iff handle_new_user() genuinely
  // claimed welcome_sent_at for this exact row a moment ago, atomically,
  // as part of the same insert -- both conditions should always agree,
  // and checking both is harmless, deliberate defense-in-depth rather
  // than trusting either signal alone. Every other door sends nothing
  // here at all: version is null, so this block is a complete no-op for
  // online_trial/undecided/no-signup-path, which is the entire point --
  // their welcome comes later, from stripe-webhook's own CREW send or the
  // 30-minute NEUTRAL sweep, once the real outcome is known. Routed
  // through dispatchToMembers with this ONE member as the recipient list,
  // so EMAIL TEST MODE governs it exactly like the Sunday Drop. A failure
  // here must never fail the signup -- wrapped in its own try/catch, same
  // as the newsletter block above, and logged rather than thrown.
  const version = pickWelcomeVersion(signupPath);
  if (version && welcomeClaimed) {
    try {
      const welcome = buildWelcomeEmail(version);
      const dispatchResult = await dispatchToMembers(welcome.subject, welcome.html, [{ email, display_name: displayName }]);
      if (!dispatchResult.ok) {
        console.error('notify-new-signup: welcome email dispatch failed for', userId, dispatchResult.errors);
      }
    } catch (err) {
      console.error('notify-new-signup: welcome email send failed for', userId, err);
    }
  }

  return json({ received: true });
});

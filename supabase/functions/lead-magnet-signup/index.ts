// LEAD MAGNET ROUND: the real signup endpoint behind
// docsfitnessnj.github.io/docs-fitness-app/kb — a standalone static page
// with no Supabase session of any kind (no login, confirmed by the
// brief's own explicit "no login" requirement). config.toml sets
// verify_jwt = false for exactly this reason: a visitor's browser never
// sends a Supabase JWT or even an apikey header, only a plain POST with a
// JSON body — this function is the ONE place that's actually safe and
// correct, since every real protection here (the honeypot, the rate
// limits, email validation) lives in this function's own code, not in
// Supabase's JWT gate.
//
// Two real side effects, each independently tracked now (FIX ROUND --
// migration_052's own contact_synced/email_sent/error columns), after the
// one thing that genuinely has to succeed first (recording the signup, so
// the rate-limit checks below are honest the very next time this same
// visitor submits): add-or-update the lead in The Weekly Kettlebell Resend
// segment (never silently resubscribing someone who already unsubscribed
// — see addOrUpdateLeadContact's own comment), then send the real guide
// delivery email. Neither step can ever block or fail the other — each
// runs in its own try/catch, and the real outcome of each (true/false,
// plus any real error text) is written back onto this same row once both
// have run, so a failure is finally VISIBLE to Doc (Member Manager's own
// LEAD MAGNET card) instead of silently swallowed the way it was before
// this round -- the real root cause of the original bug report: Resend's
// own November 2025 Audiences-to-Segments API change meant every call
// this function made to a contact was 404ing, with nothing anywhere
// recording that it had. The guide email is sent directly via sendEmail()
// — Resend's own transactional /emails endpoint, an endpoint this round's
// Segments switch never touched at all — completely independent of
// dispatchToMembers()/EMAIL TEST MODE: that switch exists to protect real
// APP MEMBERS during development, and a lead-magnet visitor is never a
// member at all (no profiles row, no membership tier) — there is nothing
// for that switch to protect here, and this flow needs to be live the
// moment it ships for ManyChat's own real Instagram traffic to get any
// value from it at all.
import { corsHeaders } from '../_shared/cors.ts';
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts';
import { sendEmail, findOrCreateSegment, addOrUpdateLeadContact, NEWSLETTER_SEGMENT_NAME } from '../_shared/resend.ts';
import { buildKbGuideEmail } from '../_shared/kbGuideEmail.ts';
import { FROM_MEMBER, MEMBER_REPLY_TO } from '../_shared/memberEmailDispatchCore.ts';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// "Basic" rate limiting, per the brief's own word — generous enough that a
// real household on shared wifi, or someone double-tapping submit, never
// gets caught by accident; tight enough to blunt an actual script hammering
// this endpoint. Every one of these limits fails OPEN to the appearance of
// success (the exact same {ok:true} response a genuine first-time signup
// gets), never a visible error — revealing "you've been rate limited" to
// whatever's hammering this endpoint would only help it adapt, and a
// legitimately-limited real visitor was either already sent the guide
// moments ago (the cooldown case) or is behaving like a bot (the IP/daily
// cases), neither of which benefits from an honest error message either.
const IP_RATE_LIMIT_MAX = 8;
const IP_RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour
// The brief's own explicit rule: never send the guide to the same email
// more than once per 10 minutes.
const EMAIL_COOLDOWN_MS = 10 * 60 * 1000;
// A second, longer-period per-email guard beyond the 10-minute cooldown —
// catches a slower, deliberate hammer on one real inbox (one submission
// every 11 minutes, forever) that the cooldown alone would never stop.
const EMAIL_DAILY_CAP = 3;

function getClientIp(req: Request): string {
  // Supabase's own edge gateway sits in front of every function — the
  // real client IP is the first entry of x-forwarded-for, the standard
  // reverse-proxy convention.
  const xff = req.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim();
  return req.headers.get('x-real-ip') ?? 'unknown';
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ ok: false, error: 'Method not allowed' }, 405);

  const body = await req.json().catch(() => ({}));

  // Honeypot — a hidden field (named "website" on the real page's own
  // form; "company" is accepted too, in case a future version of the page
  // names it differently) that no real visitor ever sees or fills, since
  // it's visually removed from the page and skipped in the keyboard tab
  // order. Anything in it at all means a simple scripted bot that doesn't
  // render CSS filled every field it could find — it gets the identical
  // success response a real signup would, with absolutely nothing else
  // happening, so it never learns it was caught.
  const honeypot = String(body.website ?? body.company ?? '');
  if (honeypot.trim().length > 0) {
    return json({ ok: true });
  }

  const email = String(body.email ?? '').trim().toLowerCase();
  const firstName = String(body.first_name ?? '').trim().slice(0, 100);

  if (!email || !EMAIL_RE.test(email)) {
    return json({ ok: false, error: 'Enter a valid email address.' }, 400);
  }

  const ip = getClientIp(req);
  const admin = getSupabaseAdmin();

  const ipSince = new Date(Date.now() - IP_RATE_LIMIT_WINDOW_MS).toISOString();
  const { count: ipCount } = await admin
    .from('lead_magnet_signups')
    .select('id', { count: 'exact', head: true })
    .eq('ip_address', ip)
    .gte('created_at', ipSince);
  if ((ipCount ?? 0) >= IP_RATE_LIMIT_MAX) {
    return json({ ok: true });
  }

  const { data: recentForEmail } = await admin
    .from('lead_magnet_signups')
    .select('created_at')
    .eq('email', email)
    .order('created_at', { ascending: false })
    .limit(1);
  const lastSignupAtMs = recentForEmail?.[0]?.created_at ? new Date(recentForEmail[0].created_at as string).getTime() : null;
  if (lastSignupAtMs !== null && Date.now() - lastSignupAtMs < EMAIL_COOLDOWN_MS) {
    // Already sent the guide to this address within the last 10 minutes —
    // nothing further to do, it's already on its way.
    return json({ ok: true });
  }

  const daySince = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count: emailDayCount } = await admin
    .from('lead_magnet_signups')
    .select('id', { count: 'exact', head: true })
    .eq('email', email)
    .gte('created_at', daySince);
  if ((emailDayCount ?? 0) >= EMAIL_DAILY_CAP) {
    return json({ ok: true });
  }

  // Record the signup first — so even if the Resend calls below fail, the
  // rate-limit checks above stay honest for this address/IP on the very
  // next attempt, and a real admin count (lead_magnet_signup_counts())
  // reflects every real attempt that got this far. .select('id').single()
  // hands back the real row id so its own contact_synced/email_sent/error
  // columns can be updated in place below, once the real outcome of both
  // steps is known — never a second row.
  const { data: insertedRow, error: insertError } = await admin
    .from('lead_magnet_signups')
    .insert({ email, first_name: firstName || null, ip_address: ip })
    .select('id')
    .single();
  if (insertError) {
    console.error('lead-magnet-signup: failed to record signup', insertError);
    // Still try to deliver the guide — a logging failure here should never
    // cost a real visitor their own free guide. There's no row id to
    // track an outcome against in this case, so the two steps below still
    // run, just with nothing recorded afterward.
  }

  let contactSynced = false;
  let emailSent = false;
  const errors: string[] = [];

  try {
    const segmentId = await findOrCreateSegment(NEWSLETTER_SEGMENT_NAME);
    if (segmentId) {
      const result = await addOrUpdateLeadContact(segmentId, email, firstName || undefined);
      contactSynced = result.ok;
      if (!result.ok && result.error) {
        console.error('lead-magnet-signup: segment sync failed', result.error);
        errors.push(`contact: ${result.error}`);
      }
    } else {
      console.error('lead-magnet-signup: could not resolve the newsletter segment id');
      errors.push('contact: could not resolve the newsletter segment id');
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error syncing the contact.';
    console.error('lead-magnet-signup: segment sync threw', err);
    errors.push(`contact: ${message}`);
  }

  try {
    const guideEmail = buildKbGuideEmail(firstName || null);
    const sendResult = await sendEmail({
      from: FROM_MEMBER,
      to: email,
      subject: guideEmail.subject,
      html: guideEmail.html,
      reply_to: MEMBER_REPLY_TO,
    });
    emailSent = sendResult.ok;
    if (!sendResult.ok) {
      console.error('lead-magnet-signup: guide email send failed', sendResult.error);
      if (sendResult.error) errors.push(`email: ${sendResult.error}`);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error sending the guide email.';
    console.error('lead-magnet-signup: guide email send threw', err);
    errors.push(`email: ${message}`);
  }

  // The real outcome, visible to Doc from here on (Member Manager's own
  // LEAD MAGNET card reads this through lead_magnet_signup_counts()'s own
  // "failed" count) — never shown to the visitor, who still always gets
  // the same generic {ok:true} success response below regardless of what
  // actually happened server-side.
  if (insertedRow?.id) {
    const { error: updateError } = await admin
      .from('lead_magnet_signups')
      .update({ contact_synced: contactSynced, email_sent: emailSent, error: errors.length > 0 ? errors.join(' | ') : null })
      .eq('id', insertedRow.id);
    if (updateError) {
      console.error('lead-magnet-signup: failed to record the real outcome', updateError);
    }
  }

  return json({ ok: true });
});

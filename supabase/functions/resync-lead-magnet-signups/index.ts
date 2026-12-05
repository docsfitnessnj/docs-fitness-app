import { corsHeaders } from '../_shared/cors.ts';
import { getSupabaseAdmin, getSupabaseForUser } from '../_shared/supabaseAdmin.ts';
import { sendEmail, findOrCreateSegment, addOrUpdateLeadContact, NEWSLETTER_SEGMENT_NAME } from '../_shared/resend.ts';
import { buildKbGuideEmail } from '../_shared/kbGuideEmail.ts';
import { FROM_MEMBER, MEMBER_REPLY_TO } from '../_shared/memberEmailDispatchCore.ts';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

// A PERMANENT admin feature (not a one-time migration script) — the
// RESYNC FAILED SIGNUPS button in Member Manager's own LEAD MAGNET card.
// Re-attempts whichever half (or both) of the real two-step delivery
// (segment sync, guide email) a given lead_magnet_signups row hasn't yet
// confirmed succeeded at, exactly the same way lead-magnet-signup/index.ts
// itself does for a brand-new signup — this is the one real code path
// that actually fixes a failed signup, reused rather than duplicated.
// This same button, invoked once right after this round's own fix
// deploys, is also this round's own one-time backfill mechanism for every
// lead_magnet_signups row that failed under the old, broken
// audience-scoped Resend calls (at the time this was written, that was
// exactly one row — Doc's own real test signup) — there's nothing
// special-cased about a "first run" here; it's the same ongoing tool
// either way.
//
// Admin-only (verify_jwt = true in config.toml, plus an explicit is_admin
// check inside the function itself) — the identical gate every other
// admin-only Edge Function in this app already uses (see
// admin-send-test-welcome-emails/index.ts).
//
// Deliberately skips the per-email cooldown/rate-limit checks
// lead-magnet-signup itself enforces — those exist to blunt a bot or a
// double-tapping visitor hammering the PUBLIC form; this is an explicit,
// admin-triggered retry of rows ALREADY confirmed to have failed, so
// there's no abuse surface here to guard against, and re-sending the
// guide to a row that genuinely never got it is exactly the point.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const supabaseForUser = getSupabaseForUser(req.headers.get('Authorization'));
  const { data: userData, error: userError } = await supabaseForUser.auth.getUser();
  if (userError || !userData.user) return json({ error: 'Not signed in.' }, 401);

  const admin = getSupabaseAdmin();
  const { data: profile } = await admin.from('profiles').select('is_admin').eq('id', userData.user.id).maybeSingle();
  if (!profile?.is_admin) return json({ error: 'Admin only.' }, 403);

  const { data: rows, error: fetchError } = await admin
    .from('lead_magnet_signups')
    .select('id, email, first_name, contact_synced, email_sent')
    .or('contact_synced.eq.false,email_sent.eq.false')
    .order('created_at', { ascending: true })
    .limit(200);
  if (fetchError) return json({ error: fetchError.message }, 500);

  let attempted = 0;
  let fixed = 0;

  for (const row of rows ?? []) {
    attempted += 1;
    let contactSynced = !!row.contact_synced;
    let emailSent = !!row.email_sent;
    const errors: string[] = [];

    if (!contactSynced) {
      try {
        const segmentId = await findOrCreateSegment(NEWSLETTER_SEGMENT_NAME);
        if (segmentId) {
          const result = await addOrUpdateLeadContact(segmentId, row.email, row.first_name || undefined);
          contactSynced = result.ok;
          if (!result.ok && result.error) errors.push(`contact: ${result.error}`);
        } else {
          errors.push('contact: could not resolve the newsletter segment id');
        }
      } catch (err) {
        errors.push(`contact: ${err instanceof Error ? err.message : 'Unknown error syncing the contact.'}`);
      }
    }

    if (!emailSent) {
      try {
        const guideEmail = buildKbGuideEmail(row.first_name || null);
        const sendResult = await sendEmail({
          from: FROM_MEMBER,
          to: row.email,
          subject: guideEmail.subject,
          html: guideEmail.html,
          reply_to: MEMBER_REPLY_TO,
        });
        emailSent = sendResult.ok;
        if (!sendResult.ok && sendResult.error) errors.push(`email: ${sendResult.error}`);
      } catch (err) {
        errors.push(`email: ${err instanceof Error ? err.message : 'Unknown error sending the guide email.'}`);
      }
    }

    await admin
      .from('lead_magnet_signups')
      .update({ contact_synced: contactSynced, email_sent: emailSent, error: errors.length > 0 ? errors.join(' | ') : null })
      .eq('id', row.id);

    if (contactSynced && emailSent) fixed += 1;
  }

  return json({ sent: true, attempted, fixed, stillFailing: attempted - fixed });
});

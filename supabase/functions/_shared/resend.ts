// A thin wrapper over Resend's own REST API — no SDK dependency, just
// fetch(). RESEND_API_KEY is a Supabase project secret Doc sets himself
// (Project Settings -> Edge Functions -> Secrets), read from the
// environment exactly like STRIPE_SECRET_KEY — never hardcoded, never
// logged.
const RESEND_API = 'https://api.resend.com';

// The one real Resend Segment (Resend's own November 2025 rename of what
// used to be called an Audience — see findOrCreateSegment's own comment
// below for the full story) this app ever syncs a member into — shared
// here so notify-new-signup (the signup-time add), sync-newsletter-contact
// (the Settings toggle, both directions), and lead-magnet-signup (the KB
// Size Guide form) can never drift onto two different segment names.
export const NEWSLETTER_SEGMENT_NAME = 'The Weekly Kettlebell';

function getResendKey(): string {
  const key = Deno.env.get('RESEND_API_KEY');
  if (!key) {
    throw new Error('RESEND_API_KEY is not set — add it as a Supabase Edge Function secret.');
  }
  return key;
}

export type SendEmailInput = {
  from: string;
  to: string;
  subject: string;
  html?: string;
  text?: string;
  // Round 57: Resend's own field name, passed straight through in the
  // request body below — set on the Sunday Drop so a member who hits
  // reply reaches a real inbox (docsfitnessnj@gmail.com), never an address
  // nobody reads. Owner alerts (New Member Alert, Payment Alert) don't set
  // this at all — a reply to those is already going to the owner's own
  // inbox, there's nothing to redirect.
  reply_to?: string;
};

export async function sendEmail(input: SendEmailInput): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`${RESEND_API}/emails`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getResendKey()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      return { ok: false, error: `Resend ${res.status}: ${body}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Unknown error calling Resend.' };
  }
}

// Resend's own documented batch endpoint accepts up to 100 messages per
// call — this environment has no live network path to Resend to reconfirm
// that limit, so it's a named constant here, trivial to adjust if Resend's
// own published cap ever changes.
export const RESEND_BATCH_LIMIT = 100;

async function sendBatch(messages: SendEmailInput[]): Promise<{ ok: boolean; error?: string }> {
  if (messages.length === 0) return { ok: true };
  try {
    const res = await fetch(`${RESEND_API}/emails/batch`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getResendKey()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(messages),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      return { ok: false, error: `Resend batch ${res.status}: ${body}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Unknown error calling Resend batch.' };
  }
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

// Chunks an arbitrarily large recipient list (hundreds of members) into
// groups of RESEND_BATCH_LIMIT and issues one batch call per chunk,
// sequentially — simple and correct over clever; this app's real member
// count is nowhere near the volume where sequential chunking would be a
// real bottleneck.
export async function sendBatchChunked(messages: SendEmailInput[]): Promise<{ ok: boolean; errors: string[] }> {
  const errors: string[] = [];
  for (const group of chunk(messages, RESEND_BATCH_LIMIT)) {
    const result = await sendBatch(group);
    if (!result.ok && result.error) errors.push(result.error);
  }
  return { ok: errors.length === 0, errors };
}

// FIX ROUND: Resend's own real, current API. Confirmed directly against
// Resend's live-fetched OpenAPI spec and their own published migration
// guide (docs/dashboard/contacts/migrating-from-audiences-to-segments) —
// in November 2025 Resend moved from per-Audience-scoped Contact objects
// to a single GLOBAL Contact per email address, with the former Audiences
// renamed Segments (an internal organizing tag a Contact can belong to
// zero, one, or many of). The old /audiences/{id}/contacts and
// /audiences/{id}/contacts/{email} endpoints this file used to call do
// not exist in the current API at all — every call to either one 404s,
// silently, which is the real root cause behind the lead-magnet signup
// that saved to this app's own database but never reached Resend at all.
// /audiences and /audiences/{id} themselves (list/create/get/delete an
// Audience, never its contacts) are still present but marked deprecated
// in the spec; this file no longer calls them either, moving to the
// equivalent /segments endpoints instead.
//
// Resolves the Resend Segment id for "The Weekly Kettlebell": an explicit
// RESEND_AUDIENCE_ID secret wins if Doc sets one — the secret NAME is kept
// exactly as it already was (renaming it would mean a new dashboard step,
// and the brief is explicit: keep the name unless renaming is clearly
// better) even though its value is now a Segment id, not an Audience id.
// Otherwise looks the segment up by name, creating it on first use if it
// doesn't exist yet. Stateless by design — this only ever runs once per
// signup, so re-resolving by name each time costs nothing and needs no
// cache.
export async function findOrCreateSegment(name: string): Promise<string | null> {
  const envId = Deno.env.get('RESEND_AUDIENCE_ID');
  if (envId) return envId;

  try {
    const listRes = await fetch(`${RESEND_API}/segments`, {
      headers: { Authorization: `Bearer ${getResendKey()}` },
    });
    if (listRes.ok) {
      const data = await listRes.json().catch(() => null);
      const existing = (data?.data ?? []).find(
        (s: { id: string; name: string }) => s.name.toLowerCase() === name.toLowerCase()
      );
      if (existing) return existing.id;
    }

    const createRes = await fetch(`${RESEND_API}/segments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getResendKey()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    if (!createRes.ok) return null;
    const created = await createRes.json().catch(() => null);
    return created?.id ?? null;
  } catch {
    return null;
  }
}

type ResendApiResult = { ok: boolean; error?: string; status?: number };

// GET /contacts/{id} accepts a Contact ID *or* an email address directly
// — confirmed in Resend's own current spec ("The Contact ID or email
// address") — so every helper below operates purely by email, with no
// need to ever store or look up a Resend-assigned contact id anywhere in
// this app. Returns {exists:false} on a genuine 404 (never seen this
// email before); {exists:false, error} on any OTHER failure (a real
// outage, a bad key), which callers treat as "couldn't tell" rather than
// quietly assuming "safe to create."
async function fetchGlobalContact(email: string): Promise<{ exists: true; unsubscribed: boolean } | { exists: false; error?: string }> {
  try {
    const res = await fetch(`${RESEND_API}/contacts/${encodeURIComponent(email)}`, {
      headers: { Authorization: `Bearer ${getResendKey()}` },
    });
    if (res.status === 404) return { exists: false };
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      return { exists: false, error: `Resend ${res.status}: ${body}` };
    }
    const data = await res.json().catch(() => null);
    return { exists: true, unsubscribed: !!data?.unsubscribed };
  } catch (err) {
    return { exists: false, error: err instanceof Error ? err.message : 'Unknown error calling Resend.' };
  }
}

// POST /contacts — creates a brand-new GLOBAL contact. CreateContactOptions
// directly accepts a `segments` array, so a fresh contact can be created
// and added to the segment in the one call.
//
// FIX ROUND follow-up: each entry in that array has to be an OBJECT
// carrying the segment's own id — `[{ id: segmentId }]`, never a bare
// string. Resend's machine-readable openapi.json spec says
// `segments.items.type === "string"`, which is simply wrong for this one
// field — confirmed directly against Resend's own live, human-rendered
// docs page for this exact endpoint (resend.com/docs/api-reference/
// contacts/create-contact), whose own embedded example payload reads
// `"segments":[{"id":"<string>"}]` and whose own field description reads
// "Array of objects. Each object must contain the ID of the segment that
// you'd like to add the contact to." This is the real root cause of the
// two production 422s a bare string array produced
// (`{"statusCode":422,"message":"Invalid input: expected object, received
// string"}`) for every genuinely NEW contact this app ever tried to
// create — an existing contact never hit this path at all, since it goes
// through patchGlobalContact + addContactToSegment instead, which is
// exactly why Doc's own (already-existing) contact synced fine while two
// brand-new lead-magnet signups did not.
async function createGlobalContact(
  email: string,
  firstName: string | undefined,
  unsubscribed: boolean,
  segmentId: string
): Promise<ResendApiResult> {
  try {
    const res = await fetch(`${RESEND_API}/contacts`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getResendKey()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, first_name: firstName, unsubscribed, segments: [{ id: segmentId }] }),
    });
    if (res.ok) return { ok: true };
    const body = await res.text().catch(() => '');
    return { ok: false, error: `Resend ${res.status}: ${body}` };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Unknown error calling Resend.' };
  }
}

// PATCH /contacts/{email} — UpdateContactOptions has no `segments` field
// at all (confirmed in the current schema), so updating an EXISTING
// contact's own fields and ensuring segment membership are two separate
// calls; see addContactToSegment below for the second one.
async function patchGlobalContact(email: string, fields: Record<string, unknown>): Promise<ResendApiResult> {
  try {
    const res = await fetch(`${RESEND_API}/contacts/${encodeURIComponent(email)}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${getResendKey()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(fields),
    });
    if (res.ok) return { ok: true };
    const body = await res.text().catch(() => '');
    return { ok: false, status: res.status, error: `Resend ${res.status}: ${body}` };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Unknown error calling Resend.' };
  }
}

// POST /contacts/{contact_id}/segments/{segment_id} — "Add a contact to a
// segment," per Resend's own current spec; contact_id also accepts an
// email directly. Idempotent in practice (adding an already-member
// contact to the same segment again is harmless), so this is called
// unconditionally rather than first checking membership.
async function addContactToSegment(email: string, segmentId: string): Promise<ResendApiResult> {
  try {
    const res = await fetch(`${RESEND_API}/contacts/${encodeURIComponent(email)}/segments/${segmentId}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getResendKey()}` },
    });
    if (res.ok) return { ok: true };
    const body = await res.text().catch(() => '');
    return { ok: false, error: `Resend ${res.status}: ${body}` };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Unknown error calling Resend.' };
  }
}

// LEAD MAGNET ROUND's own explicit rule, unchanged by the Segments switch:
// a lead who fills out the KB Size Guide form is never silently
// resubscribed if they previously unsubscribed from The Weekly Kettlebell.
// For a genuinely NEW contact (never seen this email before), creates them
// unsubscribed:false and in the segment, in one call. For an EXISTING
// contact, this never touches their own `unsubscribed` flag at all — only
// their first_name is updated, and segment membership is (re)confirmed
// separately, since grabbing a free guide is not an explicit "subscribe
// me" action the way checking a signup checkbox or flipping the Settings
// toggle is (see setContactSubscribed below for that explicit-action
// case). FIX ROUND: now returns a real {ok, error?} result instead of a
// best-effort void — a lead-magnet signup's real outcome is tracked in
// lead_magnet_signups (migration_052) and surfaced to Doc in Member
// Manager, never swallowed silently again.
export async function addOrUpdateLeadContact(segmentId: string, email: string, firstName?: string): Promise<ResendApiResult> {
  const lookup = await fetchGlobalContact(email);
  if (!lookup.exists && lookup.error) {
    // A genuine lookup failure (not a plain 404) — can't tell whether this
    // contact already exists, so this reports the failure rather than
    // risking either clobbering an existing unsubscribe or creating a
    // duplicate.
    return { ok: false, error: lookup.error };
  }
  if (lookup.exists) {
    const patchResult = await patchGlobalContact(email, { first_name: firstName });
    if (!patchResult.ok) return patchResult;
    return await addContactToSegment(email, segmentId);
  }
  return await createGlobalContact(email, firstName, false, segmentId);
}

// FIX ROUND, item 11: the one place this round's Settings toggle actually
// goes both ways, and (since this round) the same function notify-new-
// signup's own checkbox uses too — both are genuinely explicit "please
// (un)subscribe me" actions, unlike the lead-magnet form above, so both
// are free to set `unsubscribed` directly either way, and both should
// land the contact in the real segment when subscribing. Mirrors the old
// audience-scoped control flow exactly, just against the global Contact
// endpoint: PATCH first (this PATCH only ever flips unsubscribed, never
// first_name, on an already-existing contact — first_name is only ever
// set at creation time); a 404 (no such contact yet) falls back to
// creating one fresh ONLY when subscribing (there's nothing to unsubscribe
// if the contact never existed at all). Segment membership is (re)confirmed
// whenever subscribing, and left alone when unsubscribing — Resend's own
// documented, idempotent way to mark a contact unsubscribed without
// deleting them outright, so a later re-subscribe still finds the same
// contact.
export async function setContactSubscribed(
  segmentId: string,
  email: string,
  subscribed: boolean,
  firstName?: string
): Promise<ResendApiResult> {
  const patchResult = await patchGlobalContact(email, { unsubscribed: !subscribed });
  if (patchResult.ok) {
    if (!subscribed) return { ok: true };
    return await addContactToSegment(email, segmentId);
  }
  if (patchResult.status === 404 && subscribed) {
    return await createGlobalContact(email, firstName, false, segmentId);
  }
  return patchResult;
}

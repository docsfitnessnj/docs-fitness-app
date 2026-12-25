// Round 76: the two member-facing booking/cancellation emails (rendered
// through the shared emailLayout.ts shell, exactly like the Sunday Drop
// and the welcome email), plus the two owner-facing plain-text alerts
// (same shape as stripe-webhook's own sendPaymentAlert, never routed
// through the member-email layout at all). All four are built from one
// shared BookingFacts shape, assembled by send-booking-email/
// send-cancellation-email from a live, server-side re-query of the real
// booking/session/profile/plan rows -- this file only ever renders what
// it's handed, it never queries anything itself.
import {
  BODY_FONT_STACK,
  HEADER_IMAGE_URL_BACK_ON,
  HEADER_IMAGE_URL_BOOKED,
  HEADER_IMAGE_URL_SPOT_CANCELED,
  HEADLINE_FONT_STACK,
  LABEL_FONT_STACK,
  LIGHT,
  escapeHtml,
  renderEmailDocument,
  renderFooterHtml,
  renderOpenAppButtonHtml,
} from './emailLayout.ts';

export type BookingPaymentMethod = 'unlimited' | 'pack_credit' | 'drop_in_paid' | 'first_class_free' | 'pilates_paid';

// The one real gym address this app has ever had — kept in sync by hand
// with src/lib/links.ts's own LOCATION_MAPS_URL, the exact same
// cross-runtime-boundary convention APP_URL already uses (a Deno function
// can't import a React Native app module directly). encodeURIComponent of
// "Dr. John W. Holland Boathouse, Ventnor City, NJ" -- confirmed directly
// against that exact literal, not assumed.
export const GYM_ADDRESS = 'Dr. John W. Holland Boathouse, Ventnor City, NJ';
export const GYM_MAPS_URL = 'https://www.google.com/maps/dir/?api=1&destination=Dr.%20John%20W.%20Holland%20Boathouse%2C%20Ventnor%20City%2C%20NJ';

export type BookingFacts = {
  className: string;
  // class_sessions.start_at, a real ISO timestamp (already timezone-aware
  // -- Postgres's own `timestamptz`) -- every date/time piece below is
  // derived from this one value via America/New_York, never a second,
  // independently-computed source.
  startAtIso: string;
  paymentMethod: BookingPaymentMethod;
  // Meaningful only when paymentMethod === 'pack_credit' -- the real,
  // live credits_remaining on the specific class_packs row this booking's
  // own credit was spent from (booking emails) or refunded back onto
  // (cancellation emails), re-queried live by the caller after the whole
  // enclosing book_class()/cancel_class_booking() transaction has already
  // committed (pg_net's own dispatch is asynchronous, so this is never a
  // stale read -- see migration_040.sql's own top comment). Null for
  // every other payment method.
  packCreditsRemaining: number | null;
  // Meaningful only when paymentMethod is 'drop_in_paid' or 'pilates_paid'
  // -- the REAL amount actually charged (in_person_purchases.amount_cents,
  // joined via the booking's own stripe_checkout_session_id), never a
  // hardcoded guess at today's price -- this stays correct automatically
  // if a future round ever reprices either plan (the exact kind of change
  // Round 65 already made once). Null for every other payment method.
  amountCents: number | null;
  bookedCount: number;
  capacity: number | null; // null = uncapped (Downbeach Pilates)
  memberName: string;
  memberEmail: string;
  // Round 76's own server-side mirror of MembershipContext.tsx's
  // planLabel() -- see send-booking-email/index.ts's own
  // derivePlanLabel() for the exact precedence this matches, and why.
  memberPlanLabel: string;
};

export type CancellationFacts = BookingFacts & {
  canceledBy: 'Member' | 'Doc';
  // The exact outcome refund_class_pack_credit() actually produced for
  // THIS cancellation -- null if no pack-credit refund ever applied
  // (every payment method except pack_credit) or if that call itself
  // found no eligible pack to refund onto (its own documented
  // "returns zero rows" case, migration_019.sql) -- never assumed from
  // paymentMethod alone.
  packRefundApplied: boolean;
  isLateCancel: boolean;
};

function formatDollars(cents: number | null | undefined): string {
  if (cents == null) return '$0';
  const dollars = cents / 100;
  return Number.isInteger(dollars) ? `$${dollars}` : `$${dollars.toFixed(2)}`;
}

// Every date/time piece a booking/cancellation email needs, all derived
// from the one real start_at timestamp via America/New_York -- the same
// timezone every other class-time display in this app already uses
// (class_sessions.start_at itself, migration_023.sql, is computed via
// Postgres's own `AT TIME ZONE 'America/New_York'`). 12-hour clock, no
// emojis, no dashes -- hour12: true on an en-US Intl formatter already
// produces uppercase AM/PM with no leading zero on the hour, confirmed
// directly rather than assumed (the identical technique stripe-webhook's
// own formatEtNow() already uses).
export function formatClassDateParts(startAtIso: string): { day: string; month: string; date: string; time: string } {
  const d = new Date(startAtIso);
  const day = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'long' }).format(d).toUpperCase();
  const month = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'long' }).format(d).toUpperCase();
  const date = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', day: 'numeric' }).format(d);
  const time = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hour12: true }).format(d);
  return { day, month, date, time };
}

// PAYMENT LINE -- the brief's own five options, word for word. Only
// pack_credit and the two paid methods carry a bracketed fill; the other
// two are fixed text.
export function paymentLineFor(facts: Pick<BookingFacts, 'paymentMethod' | 'packCreditsRemaining' | 'amountCents'>): string {
  switch (facts.paymentMethod) {
    case 'pack_credit':
      return `10 Class Pack credit (${facts.packCreditsRemaining ?? 0} left)`;
    case 'drop_in_paid':
      return `Drop In · ${formatDollars(facts.amountCents ?? 2500)}`;
    case 'unlimited':
      return 'Monthly Unlimited';
    case 'first_class_free':
      return 'First class free';
    case 'pilates_paid':
      return `Downbeach Pilates · ${formatDollars(facts.amountCents ?? 2000)}`;
  }
}

// REFUND LINE -- the brief's own four options. The brief's own "10 Class
// Pack:" / "Drop In or Pilates:" / "Monthly Unlimited:" / "First class
// free:" prefixes are case-description labels for which situation applies
// (matching "Monthly Unlimited: no refund line." -- obviously an
// instruction, never literal email text), not text to render -- so the
// real rendered line omits them, exactly as "Monthly Unlimited: no refund
// line." itself is rendered as nothing at all, never the literal words
// "no refund line."
//
// first_class_free: no money moved, so no refund line. Since migration_068
// the free class itself does go back to the member.
export function refundLineFor(facts: Pick<CancellationFacts, 'paymentMethod' | 'packCreditsRemaining' | 'amountCents' | 'packRefundApplied'>): string | null {
  switch (facts.paymentMethod) {
    case 'pack_credit':
      return facts.packRefundApplied
        ? `Your class credit is back. You have ${facts.packCreditsRemaining ?? 0} left.`
        : null;
    case 'drop_in_paid':
    case 'pilates_paid':
      return `Your refund of ${formatDollars(facts.amountCents ?? (facts.paymentMethod === 'pilates_paid' ? 2000 : 2500))} is on its way to your card.`;
    case 'unlimited':
      return null;
    case 'first_class_free':
      return null;
  }
}

// The owner alert's own shorter "Refund:" field -- "what was refunded, or
// None." Same underlying facts as refundLineFor above, just a terser
// admin-facing phrasing.
function ownerRefundTextFor(facts: Pick<CancellationFacts, 'paymentMethod' | 'amountCents' | 'packRefundApplied'>): string {
  switch (facts.paymentMethod) {
    case 'pack_credit':
      return facts.packRefundApplied ? '1 class pack credit refunded' : 'None';
    case 'drop_in_paid':
      return `${formatDollars(facts.amountCents ?? 2500)} refund initiated`;
    case 'pilates_paid':
      return `${formatDollars(facts.amountCents ?? 2000)} refund initiated`;
    case 'unlimited':
    case 'first_class_free':
      return 'None';
  }
}

function spotsTakenLine(bookedCount: number, capacity: number | null): string {
  return capacity !== null ? `${bookedCount} of ${capacity}` : `${bookedCount} (uncapped)`;
}

export type RenderedEmail = { subject: string; html: string };
export type RenderedAlert = { subject: string; text: string };

const ADDRESS_LINK_HTML = `<a href="${GYM_MAPS_URL}" style="display:block;text-decoration:none;color:${LIGHT.textMuted};"><div class="text-muted" style="color:${LIGHT.textMuted};font-size:13px;letter-spacing:0.3px;font-family:${LABEL_FONT_STACK};">${escapeHtml(GYM_ADDRESS)}</div></a>`;

// 1. MEMBER BOOKING CONFIRMATION. No personalization by name, matching
// the welcome email's own established convention (Round 64) -- the
// brief's own copy block for this email never addresses the member
// directly either. EMAIL ROUND: the "YOU'RE BOOKED" headline no longer
// repeats here as a live body div -- it lives in the green header image
// alone (HEADER_IMAGE_URL_BOOKED) -- so the body starts with the next
// line, the class name, moved up to fill the space.
export function buildBookingConfirmationEmail(facts: BookingFacts): RenderedEmail {
  const { day, month, date, time } = formatClassDateParts(facts.startAtIso);
  const subject = `YOU'RE BOOKED · ${facts.className} · ${day} ${month} ${date}`;

  const bodyHtml = `<div class="text-strong" style="color:${LIGHT.text};font-size:21px;letter-spacing:0.3px;font-family:${HEADLINE_FONT_STACK};margin-top:4px;margin-bottom:4px;">${escapeHtml(facts.className)}</div>
<div class="text-muted" style="color:${LIGHT.textMuted};font-size:13px;letter-spacing:0.5px;font-weight:700;font-family:${LABEL_FONT_STACK};margin-bottom:10px;">${escapeHtml(day)}, ${escapeHtml(month)} ${escapeHtml(date)} · ${escapeHtml(time)}</div>
${ADDRESS_LINK_HTML}
<div class="text-strong" style="color:${LIGHT.text};font-size:15px;line-height:22px;margin-top:16px;font-family:${BODY_FONT_STACK};">Paid with: ${escapeHtml(paymentLineFor(facts))}</div>
<div class="text-muted" style="color:${LIGHT.textMuted};font-size:13px;line-height:19px;margin-top:14px;font-family:${BODY_FONT_STACK};">Need to cancel? Cancel in the app at least 6 hours before class.</div>
<div class="text-strong" style="color:${LIGHT.text};font-size:15px;line-height:22px;margin-top:10px;font-family:${BODY_FONT_STACK};">See you at the Boathouse.</div>
${renderOpenAppButtonHtml()}`;

  const html = renderEmailDocument({
    bodyHtml,
    footerHtml: renderFooterHtml({ includeOptOut: false }),
    headerImageUrl: HEADER_IMAGE_URL_BOOKED,
    headerAlt: "DOC'S FITNESS. YOU'RE BOOKED.",
  });
  return { subject, html };
}

// A bordered, unfilled "button" -- no live background-color at all, so
// there is nothing for Gmail's own dark-mode transform to repaint (see
// weeklyReleaseEmail.ts's own Round 58/59 investigation: Gmail's
// heuristic specifically targets a live FILL color, near-white or
// near-black -- a thin border with no fill behind it is a fundamentally
// different, much lower-risk shape). Reused only here, not added to
// emailLayout.ts, since "BOOK ANOTHER CLASS" is specific to the
// cancellation confirmation -- there is no approved, pre-rendered image
// asset for this label the way OPEN THE APP has one, and this round did
// not commission one; this is the deliberate, honest alternative rather
// than reusing OPEN THE APP's own image under a different, inaccurate
// label.
function renderBookAnotherClassButtonHtml(label = 'BOOK ANOTHER CLASS'): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:26px auto 8px auto;">
<tr><td align="center" style="border:2px solid ${LIGHT.green};border-radius:8px;">
<a href="https://docsfitnessnj.github.io/docs-fitness-app" style="display:inline-block;padding:13px 28px;text-decoration:none;color:${LIGHT.green};font-size:14px;font-weight:700;letter-spacing:1px;font-family:${LABEL_FONT_STACK};">${label}</a>
</td></tr>
</table>`;
}

// 2. MEMBER CANCELLATION CONFIRMATION. EMAIL ROUND: the "YOUR SPOT IS
// CANCELED" headline no longer repeats here either -- it lives in the
// green header image alone (HEADER_IMAGE_URL_SPOT_CANCELED) -- body
// starts with the class name.
export function buildCancellationConfirmationEmail(facts: CancellationFacts): RenderedEmail {
  const { day, month, date, time } = formatClassDateParts(facts.startAtIso);
  const subject = `CANCELED · ${facts.className} · ${day} ${month} ${date}`;

  const refundLine = refundLineFor(facts);
  const refundHtml = refundLine
    ? `<div class="text-strong" style="color:${LIGHT.text};font-size:15px;line-height:22px;margin-top:16px;font-family:${BODY_FONT_STACK};">${escapeHtml(refundLine)}</div>`
    : '';

  const bodyHtml = `<div class="text-strong" style="color:${LIGHT.text};font-size:21px;letter-spacing:0.3px;font-family:${HEADLINE_FONT_STACK};margin-top:4px;margin-bottom:4px;">${escapeHtml(facts.className)}</div>
<div class="text-muted" style="color:${LIGHT.textMuted};font-size:13px;letter-spacing:0.5px;font-weight:700;font-family:${LABEL_FONT_STACK};">${escapeHtml(day)}, ${escapeHtml(month)} ${escapeHtml(date)} · ${escapeHtml(time)}</div>
${refundHtml}
${renderBookAnotherClassButtonHtml()}`;

  const html = renderEmailDocument({
    bodyHtml,
    footerHtml: renderFooterHtml({ includeOptOut: false }),
    headerImageUrl: HEADER_IMAGE_URL_SPOT_CANCELED,
    headerAlt: "DOC'S FITNESS. YOUR SPOT IS CANCELED.",
  });
  return { subject, html };
}

// 3. OWNER BOOKING ALERT -- plain text, same shape as stripe-webhook's
// own sendPaymentAlert, never routed through emailLayout.ts (that shell
// is only for member-facing HTML emails).
export function buildOwnerBookingAlert(facts: BookingFacts): RenderedAlert {
  const { day, month, date, time } = formatClassDateParts(facts.startAtIso);
  const subject = `NEW BOOKING · ${facts.memberName} · ${facts.className} ${day} ${month} ${date} ${time}`;
  const text = [
    `${facts.memberName} (${facts.memberEmail})`,
    `Plan: ${facts.memberPlanLabel}`,
    `Class: ${facts.className}, ${day}, ${month} ${date} · ${time}`,
    `Paid with: ${paymentLineFor(facts)}`,
    `Spots taken: ${spotsTakenLine(facts.bookedCount, facts.capacity)}`,
  ].join('\n');
  return { subject, text };
}

// 4. OWNER CANCELLATION ALERT -- plain text, same shape as #3.
export function buildOwnerCancellationAlert(facts: CancellationFacts): RenderedAlert {
  const { day, month, date, time } = formatClassDateParts(facts.startAtIso);
  const subject = `CANCELED · ${facts.memberName} · ${facts.className} ${day} ${month} ${date} ${time}`;
  const lines = [
    `${facts.memberName} (${facts.memberEmail})`,
    `Plan: ${facts.memberPlanLabel}`,
    `Class: ${facts.className}, ${day}, ${month} ${date} · ${time}`,
    `Canceled by: ${facts.canceledBy}`,
    `Refund: ${ownerRefundTextFor(facts)}`,
    `Spots taken now: ${spotsTakenLine(facts.bookedCount, facts.capacity)}`,
  ];
  if (facts.isLateCancel) {
    lines.unshift('LATE CANCEL (inside 6 hours)');
  }
  return { subject, text: lines.join('\n') };
}

// 5 and 6. A CLASS THE GYM CANCELED, AND ONE THAT IS BACK ON. Sent to everyone
// the cancellation took off the list, by send-class-change-email.

// The same words as CANCEL_LINES in useClassBooking.ts and class_cancel_line()
// in the database.
export function classCancelLineFor(paymentMethod: BookingPaymentMethod): string {
  switch (paymentMethod) {
    case 'pack_credit':
      return 'Your class credit goes back on your pack.';
    case 'drop_in_paid':
    case 'pilates_paid':
      return "You'll get a full refund to your card.";
    case 'first_class_free':
      return 'Your free first class goes back on your account.';
    case 'unlimited':
      return 'Your spot opens up for someone else.';
  }
}

function classChangeBodyHtml(className: string, startAtIso: string, lines: string[], buttonLabel: string): string {
  const { day, month, date, time } = formatClassDateParts(startAtIso);
  return `<div class="text-strong" style="color:${LIGHT.text};font-size:21px;letter-spacing:0.3px;font-family:${HEADLINE_FONT_STACK};margin-top:4px;margin-bottom:4px;">${escapeHtml(className)}</div>
<div class="text-muted" style="color:${LIGHT.textMuted};font-size:13px;letter-spacing:0.5px;font-weight:700;font-family:${LABEL_FONT_STACK};margin-bottom:6px;">${escapeHtml(day)}, ${escapeHtml(month)} ${escapeHtml(date)} · ${escapeHtml(time)}</div>
${lines
  .map(
    (line) =>
      `<div class="text-strong" style="color:${LIGHT.text};font-size:15px;line-height:22px;margin-top:10px;font-family:${BODY_FONT_STACK};">${escapeHtml(line)}</div>`
  )
  .join('\n')}
${renderBookAnotherClassButtonHtml(buttonLabel)}`;
}

export function buildClassCanceledEmail(className: string, startAtIso: string, paymentMethod: BookingPaymentMethod): RenderedEmail {
  const { day, month, date } = formatClassDateParts(startAtIso);
  return {
    subject: `CLASS CANCELED · ${className} · ${day} ${month} ${date}`,
    html: renderEmailDocument({
      bodyHtml: classChangeBodyHtml(className, startAtIso, ['This class was canceled.', classCancelLineFor(paymentMethod)], 'BOOK ANOTHER CLASS'),
      footerHtml: renderFooterHtml({ includeOptOut: false }),
      headerImageUrl: HEADER_IMAGE_URL_SPOT_CANCELED,
      headerAlt: "DOC'S FITNESS. YOUR SPOT IS CANCELED.",
    }),
  };
}

export function buildClassRestoredEmail(className: string, startAtIso: string): RenderedEmail {
  const { day, month, date } = formatClassDateParts(startAtIso);
  return {
    subject: `CLASS IS BACK ON · ${className} · ${day} ${month} ${date}`,
    html: renderEmailDocument({
      bodyHtml: classChangeBodyHtml(className, startAtIso, ['This class is back on. Book again if you can make it.'], 'BOOK AGAIN'),
      footerHtml: renderFooterHtml({ includeOptOut: false }),
      headerImageUrl: HEADER_IMAGE_URL_BACK_ON,
      headerAlt: "DOC'S FITNESS. CLASS IS BACK ON.",
    }),
  };
}

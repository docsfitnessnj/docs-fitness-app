// EMAIL ROUND: TRIAL ENDING REMINDER (3 DAYS BEFORE). A pure renderer,
// zero network imports, same convention as weeklyReleaseEmail.ts /
// welcomeEmail.ts / bookingEmails.ts — the caller (stripe-webhook's own
// customer.subscription.trial_will_end case, send-trial-reminder-email's
// daily-backstop path, and admin-send-test-trial-reminder-email) hands
// this the real trial end date; this file only ever renders what it's
// given, never queries anything itself.
import {
  BODY_FONT_STACK,
  HEADER_IMAGE_URL_3_DAYS_LEFT,
  LIGHT,
  escapeHtml,
  renderEmailDocument,
  renderFooterHtml,
  renderOpenAppButtonHtml,
} from './emailLayout.ts';

export type RenderedEmail = { subject: string; html: string };

// Exact, final — per the brief, in sentence case, not the house's usual
// ALL CAPS subject style. Deliberately never re-derived from the header
// image's own alt text the way the Sunday Drop's subject now matches its
// header 1:1 (Round 59) — this subject and "3 DAYS LEFT" are two
// genuinely different phrases by design, so [email/brand/subject-line]'s
// own cross-check convention does not apply here.
const SUBJECT = 'Your free trial ends in 3 days';

// The real cancel path, confirmed directly by reading MembershipsScreen.tsx
// (not invented): the "MANAGE MEMBERSHIP" row, shown under MEMBERSHIPS the
// instant a member has a stripe_customer_id, opens Stripe's own hosted
// billing portal (openBillingPortal(), src/lib/stripeCheckout.ts) — the
// one and only place a member can actually cancel. See this round's own
// PR description for the exact wording and where it really happens.
const HOW_TO_CANCEL = 'in the app, under MEMBERSHIPS, tap MANAGE MEMBERSHIP,';

const CLOSING_LINE = 'Questions? Just reply to this email. A real person reads it.';

// "Tuesday, January 14" — title case, no year, America/New_York, per the
// brief's own exact worked example. Deliberately a different shape than
// bookingEmails.ts's own formatClassDateParts() (which returns uppercase
// pieces for a DAY, MONTH DATE · TIME layout) — this email needs the
// plain, title-case sentence form instead, so it gets its own small
// formatter rather than reusing or awkwardly re-casing that one.
export function formatTrialEndDateLabel(trialEndIso: string): string {
  const d = new Date(trialEndIso);
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'long' }).format(d);
  const month = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'long' }).format(d);
  const date = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', day: 'numeric' }).format(d);
  return `${weekday}, ${month} ${date}`;
}

// The one renderer, reused byte-for-byte by stripe-webhook's own real-time
// customer.subscription.trial_will_end case, send-trial-reminder-email
// (the daily backstop's own dispatch), and admin-send-test-trial-reminder-
// email (the on-demand proof, straight to the owner's inbox, never through
// the dispatch wrapper). Takes the real trial_end as an ISO string — every
// date piece in the body is derived from this one value, never a second,
// independently-computed source.
export function buildTrialReminderEmail(trialEndIso: string): RenderedEmail {
  const dateLabel = formatTrialEndDateLabel(trialEndIso);

  const bodyHtml = `<div class="text-strong" style="color:${LIGHT.text};font-size:15px;line-height:22px;margin-top:4px;margin-bottom:14px;font-family:${BODY_FONT_STACK};">Heads up. Your 2 weeks free ends on ${escapeHtml(dateLabel)}. After that, your Online Monthly plan starts at $27 a month on the card you added.</div>
<div class="text-strong" style="color:${LIGHT.text};font-size:15px;line-height:22px;margin-bottom:10px;font-family:${BODY_FONT_STACK};">Staying? There's nothing you need to do. Want to cancel? Do it anytime before ${escapeHtml(dateLabel)} ${escapeHtml(HOW_TO_CANCEL)} and you won't be charged.</div>
${renderOpenAppButtonHtml()}
<div class="text-muted" style="color:${LIGHT.textMuted};font-size:13px;line-height:19px;margin-top:20px;text-align:center;font-family:${BODY_FONT_STACK};">${CLOSING_LINE}</div>`;

  const html = renderEmailDocument({
    bodyHtml,
    footerHtml: renderFooterHtml({ includeOptOut: false }),
    headerImageUrl: HEADER_IMAGE_URL_3_DAYS_LEFT,
    headerAlt: "DOC'S FITNESS. 3 DAYS LEFT.",
  });
  return { subject: SUBJECT, html };
}

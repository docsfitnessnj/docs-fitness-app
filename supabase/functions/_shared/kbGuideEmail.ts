// LEAD MAGNET ROUND: the KB Size Guide delivery email, the one real
// transactional send this round's whole landing page exists to trigger. A
// pure renderer, zero network imports, the same convention as every other
// *Email.ts file in this folder — the caller (lead-magnet-signup/index.ts)
// hands this the real first name it already has on hand; this file only
// ever renders what it's given.
import {
  APP_URL,
  BODY_FONT_STACK,
  HEADER_IMAGE_URL_GUIDE,
  LABEL_FONT_STACK,
  LIGHT,
  escapeHtml,
  renderEmailDocument,
  renderFooterHtml,
} from './emailLayout.ts';

export type RenderedEmail = { subject: string; html: string };

const SUBJECT = 'Your Kettlebell Size Guide is here';

// The real, fixed PDF URL — kept in sync by hand with the identical
// literal in public/kb/index.html (a different runtime boundary entirely:
// a Deno function can't import a static HTML page's own inline script, the
// same reason emailLayout.ts's own APP_URL is a hand-kept literal rather
// than a shared import). Doc uploads the real PDF to this exact bucket/
// path himself after merging — see the PR's own one-step instruction — so
// this URL is correct and live the instant that upload happens, no code
// change needed on either side.
export const GUIDE_PDF_URL =
  'https://qooezwnskaqvmquydijg.supabase.co/storage/v1/object/public/public-files/kb-size-guide.pdf';

const SKOOL_URL = 'https://www.skool.com/docsfitnessnj/about';

// The DOWNLOAD YOUR KETTLEBELL SIZE GUIDE button — a hosted bitmap (not
// live HTML color), the exact same Gmail-dark-mode-safe technique every
// other button in this app's emails already uses (see weeklyReleaseEmail.ts
// for the full real-device investigation this is built on — Gmail's own
// dark-mode transform never touches pixel content inside an <img>).
// Declared width/height plus inversion-safe alt-fallback styling, the
// Round 61 fix: no live background-color on the image itself, so a
// blocked-image client still shows legible fallback text rather than a
// stray colored block.
const CTA_IMAGE_URL = `${APP_URL}/email-cta-download-guide.png`;

function renderDownloadGuideButtonHtml(): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:28px auto 8px auto;">
<tr><td align="center">
<a href="${GUIDE_PDF_URL}" style="display:inline-block;">
<img src="${CTA_IMAGE_URL}" width="320" height="60" alt="DOWNLOAD YOUR KETTLEBELL SIZE GUIDE" style="display:block;border:0;outline:none;border-radius:8px;color:${LIGHT.text};font-size:14px;font-weight:700;letter-spacing:0.5px;font-family:${LABEL_FONT_STACK};" />
</a>
</td></tr>
</table>`;
}

// "Hey {first name}," — "Hey there," when the form was left blank, per the
// brief's own explicit fallback rule.
function renderGreeting(firstName: string | null): string {
  const name = firstName && firstName.trim().length > 0 ? firstName.trim() : null;
  return name ? `Hey ${escapeHtml(name)},` : 'Hey there,';
}

// Copy, exact, word for word, per the brief — including the P.S.'s own
// inline link, rendered as a real <a> inside the paragraph rather than the
// markdown-style [text](url) it's written as in the brief.
function renderBody(firstName: string | null): string {
  return `<div class="text-strong" style="color:${LIGHT.text};font-size:15px;line-height:22px;margin-top:4px;margin-bottom:14px;font-family:${BODY_FONT_STACK};">${renderGreeting(firstName)}</div>
<div class="text-strong" style="color:${LIGHT.text};font-size:15px;line-height:22px;margin-bottom:4px;font-family:${BODY_FONT_STACK};">Thanks for grabbing your FREE Doc's Kettlebell Size Guide! This guide will help you choose the right kettlebell for your level, so you can train smarter, get stronger, and see real progress.</div>
${renderDownloadGuideButtonHtml()}
<div class="text-strong" style="color:${LIGHT.text};font-size:15px;line-height:22px;margin-top:20px;margin-bottom:14px;font-family:${BODY_FONT_STACK};">If you have any questions or need help with workouts, feel free to reach out. Just reply to this email. I'm happy to help!</div>
<div class="text-strong" style="color:${LIGHT.text};font-size:15px;line-height:22px;margin-bottom:2px;font-family:${BODY_FONT_STACK};">Stay strong,</div>
<div class="text-strong" style="color:${LIGHT.text};font-size:15px;line-height:22px;margin-bottom:2px;font-family:${BODY_FONT_STACK};">AJ Holland</div>
<div class="text-strong" style="color:${LIGHT.text};font-size:15px;line-height:22px;margin-bottom:18px;font-family:${BODY_FONT_STACK};">Doc's Fitness</div>
<div class="text-muted" style="color:${LIGHT.textMuted};font-size:13px;line-height:19px;font-family:${BODY_FONT_STACK};">P.S. Looking for follow along workouts? Check out Doc's Online Boathouse for at home kettlebell training sent to you every Sunday. <a href="${SKOOL_URL}" style="color:${LIGHT.green};">Click here to learn more.</a> And something big is coming: if you're on this email list or in Doc's Online Boathouse, you'll get first dibs on the Doc's Fitness app.</div>`;
}

// The one renderer for this email, reused byte-for-byte by
// lead-magnet-signup (the real send, straight from a brand-new visitor's
// form submission — never a member, never gated by EMAIL TEST MODE, see
// that function's own top comment for why).
export function buildKbGuideEmail(firstName: string | null): RenderedEmail {
  const html = renderEmailDocument({
    bodyHtml: renderBody(firstName),
    footerHtml: renderFooterHtml({ includeOptOut: false }),
    headerImageUrl: HEADER_IMAGE_URL_GUIDE,
    headerAlt: "DOC'S FITNESS. YOUR GUIDE IS HERE.",
  });
  return { subject: SUBJECT, html };
}

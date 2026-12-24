import {
  APP_URL,
  BODY_FONT_STACK,
  HEADER_IMAGE_URL_IN,
  LABEL_FONT_STACK,
  LIGHT,
  renderEmailDocument,
  renderFooterHtml,
  renderOpenAppButtonHtml,
} from './emailLayout.ts';

// EMAIL ROUND: a third version, 'crew' -- see this file's own top comment
// for the full timing story. 'online' (the Round 79 neutral copy) is
// renamed 'neutral' to make the three-way split honest in its own name,
// not because its content changed at all.
export type WelcomeEmailVersion = 'crew' | 'neutral' | 'in_person';

export type WelcomeEmail = {
  subject: string;
  html: string;
};

// EMAIL ROUND: this app no longer decides a signup's own welcome version
// purely from signup_path -- the IN PERSON door (book_class) is still the
// one and only door that gets an IMMEDIATE welcome at account creation
// (see notify-new-signup/index.ts, and handle_new_user()'s own
// welcome_sent_at claim in migration_044.sql), so this function's real job
// shrinks to exactly that one decision: does THIS signup get a welcome
// email right now, and if so which version. Every other door
// (online_trial, undecided, or no signup_path at all) returns null here
// deliberately -- "nothing at account creation" -- and gets its own
// welcome later, from one of two different places entirely outside this
// function's reach: stripe-webhook's own upsertSubscription() (the 'crew'
// version, the instant a trial or paid online plan is actually granted),
// or send_neutral_welcome_emails_if_due()'s 30-minute pg_cron sweep (the
// 'neutral' version, if access never comes) -- both gated on the same
// permanent profiles.welcome_sent_at flag this function's own book_class
// branch also claims, so "exactly one welcome per account, ever" holds
// regardless of which of the three paths actually fires.
export function pickWelcomeVersion(signupPath: string | null | undefined): WelcomeEmailVersion | null {
  return signupPath === 'book_class' ? 'in_person' : null;
}

const SUBJECT = "WELCOME TO DOC'S FITNESS";

// TUNE UP 11: a link in an email always opens the system browser (Safari
// on iPhone), never an already-installed home-screen app -- there is no
// way for an <a href> to target an installed PWA instead of a browser tab,
// on any platform. Step 1 now says this plainly, and names exactly where
// tapping OPEN THE APP actually lands (Safari), so a member who has
// already added the app to their home screen isn't confused when the
// button opens a browser tab instead of their icon -- that member's own
// way out is the new icon+text row right below the button (see
// renderHomeScreenIconRow() further down), not this step.
//
// Step 1 is byte-identical across all three versions — the "put the app
// on your home screen" instruction doesn't depend on which door a member
// came through, so it's written once here and shared by every body rather
// than typed out three times. The step NUMBER is no longer baked into this
// string at all -- renderStepRow() now renders it as its own small gold
// label line, matching the in-app ADD DOC'S TO YOUR HOME SCREEN guide's
// own step styling (see AddToHomeScreenGuide.tsx), so the title text below
// never repeats it.
const STEP_1_TITLE = 'PUT THE APP ON YOUR HOME SCREEN.';
const STEP_1_REST =
  "Tap the button below to open Doc's in Safari, then follow the steps on screen. It takes 30 seconds. (On Android: Chrome menu, then Add to Home screen.)";

// Shared closing line, also byte-identical between all three versions.
const CLOSING_LINE = 'Questions? Just reply to this email. A real person reads it.';

// EMAIL ROUND: the real fix for the FIX ROUND's own finding above isn't
// softer copy, it's correct TIMING -- CREW now only ever sends once this
// account genuinely has full access (see this file's own top comment),
// so there's no longer anything false to protect against, and the CREW
// copy below is free to say "the workouts" again and point straight at
// today's one. NEUTRAL (below) is the FIX ROUND's own tier-neutral copy,
// completely unchanged, still exactly what a member gets if access never
// comes within 30 minutes.
//
// THE CREW version copy, final, word for word, per the brief. TUNE UP 11
// adds "inside the app" to step 2's own rest line, the one copy change
// this round's brief asked for here -- step 3 stays byte-identical.
const CREW = {
  intro:
    "Welcome to the crew. Your training lives in the app now: the workouts, the Challenge of the Week, the leaderboard, and the community board cheering you on.",
  step2Title: "CHECK TODAY'S WORKOUT.",
  step2Rest: "It's waiting in the YOUR WORKOUTS tab inside the app.",
  step3Title: 'DO IT, THEN POST IT.',
  step3Rest: 'Your first logged workout earns your first badge. Everybody has a Day One.',
};

// NEUTRAL -- byte-identical to the FIX ROUND's own 'online' copy, the one
// real promise this version makes being nothing more than "post on the
// board" and "visit the Challenge/leaderboard," both genuinely true for a
// real Dockside account with no workouts at all. TUNE UP 11 touches only
// the LAYOUT this copy renders inside, never this copy itself.
const NEUTRAL = {
  intro:
    "Welcome to the crew. Your training lives in the app now: the Challenge of the Week, the leaderboard, and the community board cheering you on.",
  step2Title: 'OPEN THE APP.',
  step2Rest: 'Everything that comes with your plan is waiting there.',
  step3Title: 'JUMP IN.',
  step3Rest: 'Say hey in the group chat, or post something on the board. Everybody has a Day One.',
};

// TUNE UP 11 touches only the LAYOUT this copy renders inside, never this
// copy itself.
const IN_PERSON = {
  intro:
    "Welcome to Doc's Fitness. The app is your front door to the gym now: book your classes, see the schedule, and hang with the crew on the community board.",
  step2Title: 'BOOK YOUR CLASS.',
  step2Rest: "Today's classes are right at the top of the Community screen. Tap SEE FULL WEEKLY SCHEDULE to book any day.",
  step3Title: 'SHOW UP.',
  step3Rest: "The crew is upstairs at the boathouse. We'll see you there.",
};

// TUNE UP 11: a small gold "STEP N" label on its own line, above the
// existing bold-title-plus-plain-rest paragraph -- matching the style of
// the in-app ADD DOC'S TO YOUR HOME SCREEN guide's own Step component
// (AddToHomeScreenGuide.tsx), per the brief's own explicit instruction.
// Live inline text color, not a hosted image -- this is small TEXT, never
// a filled background, which is the one shape of live color this house's
// own Gmail dark-mode investigation (see weeklyReleaseEmail.ts's own top
// comment, Rounds 58/59/61) found genuinely unsafe on a real device; a
// small inline text color carries meaningfully lower, though not zero,
// risk than the live filled button background that history is actually
// about. Gold reads clearly against both the light-mode white card
// (LIGHT.cardBg) and the dark-mode near-black card (DARK.cardBg), so no
// @media override is needed here -- the same fixed-regardless-of-mode
// treatment the OPEN THE APP button's own hosted bitmap already gets.
function renderStepRow(opts: { number: number; title: string; rest: string; borderBottom: boolean }): string {
  const border = opts.borderBottom ? `border-bottom:1px solid ${LIGHT.hairline};` : '';
  return `<tr><td style="padding:10px 0;${border}" class="hairline-border">
<div style="color:${LIGHT.gold};font-family:${LABEL_FONT_STACK};font-size:12px;letter-spacing:1px;font-weight:700;margin-bottom:2px;">STEP ${opts.number}</div>
<div class="text-strong" style="color:${LIGHT.text};font-size:15px;line-height:22px;font-family:${BODY_FONT_STACK};"><strong>${opts.title}</strong> ${opts.rest}</div>
</td></tr>`;
}

// TUNE UP 11: directly under the OPEN THE APP button, for a member who
// has already put the app on their home screen -- the button itself still
// only ever opens Safari (see STEP_1_REST's own comment above), so this
// row names the one real way back to the installed app: the icon on their
// own phone. The icon is the exact real file iOS/Android use for the
// installed app's own icon (public/apple-touch-icon.png, the same asset
// public/index.html's own <link rel="apple-touch-icon"> already points
// at), hosted at the live site root the identical way every other image
// in this shell already is -- never an attachment, never a data URL. The
// ~22% corner-radius approximation matches the exact ratio this app's own
// hero mockup (AddToHomeScreenGuide.tsx, CHECKPOINT 2 TUNE UP 2) already
// uses for this same real, flat, square-cornered file -- iOS/Android apply
// their own rounded mask at real display time; this CSS radius is purely
// a preview approximation of that, the same convention already
// established for this exact asset. Text color is .text-strong (white in
// dark mode, the app's own near-black in light mode) per the brief's own
// explicit "white or the email's main text color, not gray" instruction.
function renderHomeScreenIconRow(): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px 0;">
<tr>
<td width="46" valign="top" style="padding-right:12px;">
<img src="${APP_URL}/apple-touch-icon.png" width="46" height="46" alt="Doc's Fitness app icon" style="display:block;border:0;outline:none;border-radius:10px;" />
</td>
<td valign="middle">
<div class="text-strong" style="color:${LIGHT.text};font-size:14px;line-height:19px;font-family:${BODY_FONT_STACK};"><strong>Already on your home screen?</strong></div>
<div class="text-strong" style="color:${LIGHT.text};font-size:14px;line-height:19px;font-family:${BODY_FONT_STACK};">Skip the button and tap this icon on your phone.</div>
</td>
</tr>
</table>`;
}

// EMAIL ROUND: the "YOU'RE IN." headline no longer repeats here -- it now
// lives in the green header image alone (HEADER_IMAGE_URL_IN), so the
// body starts with the next line, the intro paragraph, filling the space
// the headline div used to take.
function renderBody(copy: { intro: string; step2Title: string; step2Rest: string; step3Title: string; step3Rest: string }): string {
  const stepsHtml =
    renderStepRow({ number: 1, title: STEP_1_TITLE, rest: STEP_1_REST, borderBottom: true }) +
    renderStepRow({ number: 2, title: copy.step2Title, rest: copy.step2Rest, borderBottom: true }) +
    renderStepRow({ number: 3, title: copy.step3Title, rest: copy.step3Rest, borderBottom: false });

  return `<div class="text-strong" style="color:${LIGHT.text};font-size:15px;line-height:22px;margin-top:4px;margin-bottom:18px;font-family:${BODY_FONT_STACK};">${copy.intro}</div>
<div class="text-strong" style="color:${LIGHT.text};font-size:15px;line-height:22px;margin-bottom:10px;font-family:${BODY_FONT_STACK};">Here's how to start:</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${stepsHtml}</table>
${renderOpenAppButtonHtml()}
${renderHomeScreenIconRow()}
<div class="text-muted" style="color:${LIGHT.textMuted};font-size:13px;line-height:19px;margin-top:4px;text-align:center;font-family:${BODY_FONT_STACK};">${CLOSING_LINE}</div>`;
}

const COPY_BY_VERSION: Record<WelcomeEmailVersion, { intro: string; step2Title: string; step2Rest: string; step3Title: string; step3Rest: string }> = {
  crew: CREW,
  neutral: NEUTRAL,
  in_person: IN_PERSON,
};

// The ONE renderer for all three welcome-email versions — reused
// byte-for-byte by notify-new-signup (the IN PERSON door's own immediate
// send), stripe-webhook (the CREW send, the instant real access is
// granted), send-neutral-welcome-email (the 30-minute sweep's own send),
// and admin-send-test-welcome-emails (the on-demand proof, which sends
// all three straight to the owner's own inbox, never through the dispatch
// wrapper). Same shared layout (emailLayout.ts) the Sunday Drop uses — the
// 600px card, the gold OPEN THE APP image button, the @font-face block,
// and the dark-mode progressive-enhancement media query — reused as-is,
// no second copy, no new asset; only the header image/alt differs from
// every other email this shell renders (HEADER_IMAGE_URL_IN, the exact
// same for every one of the three versions, since all three share the
// identical "YOU'RE IN." headline).
export function buildWelcomeEmail(version: WelcomeEmailVersion): WelcomeEmail {
  const copy = COPY_BY_VERSION[version];
  const html = renderEmailDocument({
    bodyHtml: renderBody(copy),
    footerHtml: renderFooterHtml({ includeOptOut: false }),
    headerImageUrl: HEADER_IMAGE_URL_IN,
    headerAlt: "DOC'S FITNESS. YOU'RE IN.",
  });
  return { subject: SUBJECT, html };
}

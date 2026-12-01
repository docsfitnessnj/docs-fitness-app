import {
  BODY_FONT_STACK,
  HEADER_IMAGE_URL_IN,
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

// Step 1 is byte-identical between both versions — the "put the app on
// your home screen" instruction doesn't depend on which door a member
// came through, so it's written once here and shared by both bodies
// rather than typed out twice.
const STEP_1_LEAD = '1. PUT THE APP ON YOUR HOME SCREEN.';
const STEP_1_REST =
  "Open the app in Safari, tap the Share button, then Add to Home Screen. (On Android: Chrome menu, then Add to Home screen.) Now it's one tap away, every day.";

// Shared closing line, also byte-identical between both versions.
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
// THE CREW version copy, final, word for word, per the brief.
const CREW = {
  intro:
    "Welcome to the crew. Your training lives in the app now: the workouts, the Challenge of the Week, the leaderboard, and the community board cheering you on.",
  step2Lead: "2. CHECK TODAY'S WORKOUT.",
  step2Rest: "It's waiting on the Community screen.",
  step3Lead: '3. DO IT, THEN POST IT.',
  step3Rest: 'Your first logged workout earns your first badge. Everybody has a Day One.',
};

// NEUTRAL -- byte-identical to the FIX ROUND's own 'online' copy, the one
// real promise this version makes being nothing more than "post on the
// board" and "visit the Challenge/leaderboard," both genuinely true for a
// real Dockside account with no workouts at all.
const NEUTRAL = {
  intro:
    "Welcome to the crew. Your training lives in the app now: the Challenge of the Week, the leaderboard, and the community board cheering you on.",
  step2Lead: '2. OPEN THE COMMUNITY TAB.',
  step2Rest: 'Everything that comes with your plan is waiting there.',
  step3Lead: '3. JUMP IN.',
  step3Rest: 'Say hey in the group chat, or post something on the board. Everybody has a Day One.',
};

const IN_PERSON = {
  intro:
    "Welcome to Doc's Fitness. The app is your front door to the gym now: book your classes, see the schedule, and hang with the crew on the community board.",
  step2Lead: '2. BOOK YOUR CLASS.',
  step2Rest: 'The schedule is right on the Community screen. Tap a day, tap SIGN UP.',
  step3Lead: '3. SHOW UP.',
  step3Rest: "The crew is upstairs at the boathouse. We'll see you there.",
};

function renderStepRow(opts: { lead: string; rest: string; borderBottom: boolean }): string {
  const border = opts.borderBottom ? `border-bottom:1px solid ${LIGHT.hairline};` : '';
  return `<tr><td style="padding:10px 0;${border}" class="hairline-border">
<div class="text-strong" style="color:${LIGHT.text};font-size:15px;line-height:22px;font-family:${BODY_FONT_STACK};"><strong>${opts.lead}</strong> ${opts.rest}</div>
</td></tr>`;
}

// EMAIL ROUND: the "YOU'RE IN." headline no longer repeats here -- it now
// lives in the green header image alone (HEADER_IMAGE_URL_IN), so the
// body starts with the next line, the intro paragraph, filling the space
// the headline div used to take.
function renderBody(copy: { intro: string; step2Lead: string; step2Rest: string; step3Lead: string; step3Rest: string }): string {
  const stepsHtml =
    renderStepRow({ lead: STEP_1_LEAD, rest: STEP_1_REST, borderBottom: true }) +
    renderStepRow({ lead: copy.step2Lead, rest: copy.step2Rest, borderBottom: true }) +
    renderStepRow({ lead: copy.step3Lead, rest: copy.step3Rest, borderBottom: false });

  return `<div class="text-strong" style="color:${LIGHT.text};font-size:15px;line-height:22px;margin-top:4px;margin-bottom:18px;font-family:${BODY_FONT_STACK};">${copy.intro}</div>
<div class="text-strong" style="color:${LIGHT.text};font-size:15px;line-height:22px;margin-bottom:10px;font-family:${BODY_FONT_STACK};">Here's how to start:</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${stepsHtml}</table>
${renderOpenAppButtonHtml()}
<div class="text-muted" style="color:${LIGHT.textMuted};font-size:13px;line-height:19px;margin-top:20px;text-align:center;font-family:${BODY_FONT_STACK};">${CLOSING_LINE}</div>`;
}

const COPY_BY_VERSION: Record<WelcomeEmailVersion, { intro: string; step2Lead: string; step2Rest: string; step3Lead: string; step3Rest: string }> = {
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

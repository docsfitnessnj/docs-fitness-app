import { getEasternParts } from '../lib/challengeSchedule';
import { FOUNDING_FIFTY_PRICE } from '../context/FoundingFiftyContext';
import { InPersonPlan } from '../context/MembershipContext';

// The one Founding 50 banner copy, shared by every surface that shows it
// (Memberships screen's Monthly card, the About page's TRAIN ONLINE door)
// so they can never drift out of sync with each other. Final, word-for-word
// copy — never say "lifetime" or "forever" here.
export const FOUNDING_FIFTY_BANNER = {
  title: 'FOUNDING 50 RATE',
  subtitle: `$${FOUNDING_FIFTY_PRICE} a month, locked in for as long as your membership stays active.`,
};

// Business decision: the Founding 50 rate has no trial — it charges
// immediately and the rate is locked in for as long as the membership stays
// active. Every surface on the founding path uses this exact sentence in
// place of any "first two weeks are free" / "you won't be charged until"
// trial language. Final, word-for-word — never say "lifetime" or "forever".
export const FOUNDING_NO_TRIAL_SENTENCE = `$${FOUNDING_FIFTY_PRICE} today. Your rate is locked in for as long as your membership stays active.`;

// One value line under the founding rate sentence. Final, word-for-word —
// every founding surface (About door, Memberships, Pricing) shows exactly
// this sentence, never a paraphrase.
export const FOUNDING_VALUE_LINE =
  'All 4 weekly workouts, the full Deck of WODs, the Weekly Challenge and leaderboard, the community, and a direct line to Doc.';

const WEEKDAY_NAMES = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
const MONTH_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

// "X SPOTS LEFT" counts DOWN (not up) — the loudest supporting element on
// the founding door while the window is live. "ONLY" prefixes it once 10 or
// fewer spots remain, for real urgency without inventing a fake one.
export function foundingSpotsLeftLabel(spotsRemaining: number): string {
  return spotsRemaining <= 10 ? `ONLY ${spotsRemaining} SPOTS LEFT` : `${spotsRemaining} SPOTS LEFT`;
}

// "OFFER ENDS <WEEKDAY>, <MON> <DAY>, <H:MM AM/PM> ET" — the exact weekday,
// month, day, and time are all read live from the real launch-window end
// datetime (in Eastern time, matching how Doc sets the window from the
// admin screen), never hardcoded, so this updates automatically whenever
// the saved window changes. e.g. "OFFER ENDS SUNDAY, JAN 3, 11:59 PM ET".
// Month is always the short word (JAN, FEB, ...), never a numeric month,
// so nobody has to translate a number into a date. Null while no window end
// is set.
export function foundingDeadlineLabel(endsAtMs: number | null): string | null {
  if (endsAtMs === null) return null;
  const p = getEasternParts(new Date(endsAtMs));
  const hour12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  const ampm = p.hour < 12 ? 'AM' : 'PM';
  const minute = String(p.minute).padStart(2, '0');
  return `OFFER ENDS ${WEEKDAY_NAMES[p.weekday]}, ${MONTH_NAMES[p.month - 1]} ${p.day}, ${hour12}:${minute} ${ampm} ET`;
}

// Single source of truth for plan pricing/copy — pricing has changed several
// rounds running, and duplicating it across the onboarding screens and the
// Memberships screen kept drifting out of sync.

// The two tracks are shown either as separate onboarding screens or side by
// side on the Memberships screen — this copy is the one header each leads
// with (or, on Memberships, each section leads with) so the tracks are never
// confused for one another.
export const ONLINE_SECTION_HEADER = {
  title: 'ONLINE TRAINING',
  subtitle: 'Train anywhere. The full app.',
};

export const IN_PERSON_SECTION_HEADER = {
  title: "IN PERSON AT DOC'S FITNESS",
  subtitle: 'Classes at the Boathouse, Ventnor City NJ.',
};

export type OnlinePlanKey = 'monthly' | 'annual';

export type OnlinePlan = {
  key: OnlinePlanKey;
  name: string;
  price: string;
  cadence: string;
  banner?: { title: string; subtitle: string };
};

export const ONLINE_PLAN_BULLETS = [
  'All 4 kettlebell workouts a week',
  'The full Deck of WODs (54 workouts)',
  'Weekly Challenge + leaderboard',
  'Full community access',
  'Message Doc directly',
];

// Names carry the "(ONLINE)" tag so the track reads even out of context —
// card, confirmation popup, receipt, anywhere the plan is named.
// Round 65: repriced, final and authoritative. $27 x 12 = $324; paying $243
// saves $81, exactly 3 months at $27 -- "Pay for 9 months. Get 12." stays
// true since $243 = 9 x $27.
export const ONLINE_PLANS: OnlinePlan[] = [
  { key: 'monthly', name: 'MONTHLY (ONLINE)', price: '$27', cadence: '/ month' },
  {
    key: 'annual',
    name: 'ANNUAL (ONLINE)',
    price: '$243',
    cadence: '/ year',
    banner: { title: '3 MONTHS FREE', subtitle: 'Pay for 9 months. Get 12.' },
  },
];

// TUNE UP ROUND: the real, final guarantee against a member ending up on
// two live recurring plans at once lives server side, in create-checkout
// (a direct Stripe lookup before any second Checkout Session is ever
// created) -- these two pop ups exist purely to explain why, BEFORE
// checkout is ever attempted, for the one screen (MembershipsScreen) a
// real member with an existing plan can actually reach a different plan's
// own CHOOSE button from. Both go through showAlert, so both already get
// this app's own standing X-and-backdrop escape hatch for free.

// Shown to an in-person Monthly Unlimited member who taps any ONLINE plan
// -- their own plan already includes everything an online plan would add,
// so there's nothing to actually switch to. One-directional: an online
// member tapping Monthly Unlimited gets ALREADY_HAVE_MEMBERSHIP_POPUP
// below instead, since the reverse isn't true (an online plan does not
// already include in-person classes).
export const ALREADY_COVERED_POPUP = {
  title: "You're already covered.",
  body: 'Your In Person membership includes everything in the online plan: every workout, the community, and the app.',
  secondLine:
    "Buying for someone else? They'll need their own account. Send them an invite and they can sign up on their phone.",
};

// Whether Stripe's own hosted billing portal is configured, in the live
// Dashboard, to let a member switch between plans (Stripe's own name for
// this feature is "subscription_update" -- in the Dashboard UI it's
// Settings -> Billing -> Customer portal -> the Subscriptions section ->
// "Allow customers to switch plans," which also needs the specific
// products/prices members may switch between added to that same section,
// up to Stripe's own 10-product cap on the list). This sandbox has no
// credentials to check the live Dashboard directly, so this stays `false`
// -- the safer default, since showing the "tap Manage Membership to switch"
// copy when the portal might not actually offer a switch option would be a
// real dead end, while the fallback copy below is only ever overly
// cautious, never wrong. Flip to `true` once Doc confirms that setting is
// turned on in the live Stripe Dashboard -- see the pull request
// description for the exact steps.
export const BILLING_PORTAL_SUPPORTS_PLAN_SWITCH = false;

// Shown to a member on any live recurring plan who taps a DIFFERENT
// recurring plan -- online monthly tapping annual, founding tapping
// annual, or an online member tapping in-person Monthly Unlimited.
export const ALREADY_HAVE_MEMBERSHIP_POPUP = {
  title: 'You already have a membership.',
  body: BILLING_PORTAL_SUPPORTS_PLAN_SWITCH
    ? 'To switch plans, tap Manage Membership.'
    : 'To switch plans, cancel your current one in Manage Membership first, or message Doc.',
};

export type InPersonPlanCard = {
  key: InPersonPlan;
  name: string;
  price: string;
  cadence: string;
  bullets: string[];
  // Full-width gold strip across the top of the card, and the trigger for
  // the gold card-border highlight — only Monthly Unlimited has one, so the
  // full-app-access tier is unmissable next to the booking-only tiers.
  topBanner?: string;
  // Exact bullet text to render bold + gold instead of the normal bullet
  // style — used to call out full app access on Monthly Unlimited.
  emphasizedBullet?: string;
  // A quiet note (not a checkmark bullet) making clear this tier does NOT
  // include app/workout access, so the contrast with Monthly Unlimited is
  // obvious at a glance.
  clarifyingNote?: string;
  // Small label above the bullet list ("WHAT YOU GET") — only the tiers
  // that need the positive-framing treatment (10 Class Pack, Drop In) set
  // this; Monthly Unlimited's bullets read fine without it.
  bulletsHeading?: string;
};

// The short, quiet clarifying line for the two in-person tiers that don't
// include full app access — makes the contrast with Monthly Unlimited
// (which does) obvious at a glance without repeating the whole bullet list.
const IN_PERSON_EXCLUSION_NOTE = 'Class booking + community access. Workouts not included.';

export const IN_PERSON_PLANS: InPersonPlanCard[] = [
  {
    key: 'monthly_unlimited',
    name: 'MONTHLY UNLIMITED (IN-PERSON)',
    price: '$120',
    cadence: '/ month',
    bullets: ["Unlimited Doc's Fitness classes", 'Book any class, any day', 'Full access to everything in this app'],
    topBanner: 'EVERYTHING INCLUDED',
    emphasizedBullet: 'Full access to everything in this app',
  },
  {
    key: 'ten_pack',
    name: '10 CLASS PACK (IN-PERSON)',
    price: '$200',
    cadence: ' · expires 1 year from purchase',
    bulletsHeading: 'WHAT YOU GET',
    bullets: ["Book Doc's Fitness for in person classes", 'Full community access', 'The Movement Vault'],
    clarifyingNote: IN_PERSON_EXCLUSION_NOTE,
  },
  {
    key: 'drop_in',
    name: 'DROP IN (IN-PERSON)',
    price: '$25',
    cadence: '/ class',
    bulletsHeading: 'WHAT YOU GET',
    bullets: ["Book Doc's Fitness for in person classes", 'Full community access', 'The Movement Vault'],
    clarifyingNote: IN_PERSON_EXCLUSION_NOTE,
  },
];

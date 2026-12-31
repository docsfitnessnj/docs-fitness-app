// Single source of truth for the 6 Trophy Case badges — names, copy, and
// which bucket (permanent vs. weekly) each belongs to, so the feed, the
// profile badge case, and the Trophy Case screen never drift apart.

export type BadgeId =
  | 'crew'
  | 'founding_50'
  | 'og'
  | 'horizon'
  | 'joker'
  | 'cow_champ'
  | 'on_fire'
  | 'cow_killer'
  | 'the_regular'
  | 'day_one_doug'
  | 'hundred_down'
  | 'legacy'
  | 'upstairs';

// 'membership' is distinct from 'permanent': it reflects CURRENT membership
// status (live-computed, not a one-time grant) — earned the moment access
// starts, removed the moment it lapses, back the moment it resumes. Only
// THE CREW badge uses this kind today.
export type BadgeKind = 'permanent' | 'weekly' | 'membership';

export type BadgeDef = {
  id: BadgeId;
  name: string;
  description: string;
  // On the share card only, under the name. [N] is the LEGACY milestone.
  shareLine: string;
  kind: BadgeKind;
  // Display order everywhere badges are listed together: THE JOKER first,
  // then weeklies, then permanent milestones.
  order: number;
};

export const BADGE_DEFS: BadgeDef[] = [
  {
    id: 'crew',
    name: 'CREW',
    description:
      "You're on the boat. Full access to everything Doc's Fitness has. Yours for as long as your membership is active.",
    shareLine: 'Part of the crew. On the boat and all in.',
    kind: 'membership',
    // Sorts ahead of everything, including THE FOUNDING 50 — wherever a
    // member's badges are listed together (the status banner, the
    // Community feed), CREW is the first thing anyone sees.
    order: -2,
  },
  {
    id: 'founding_50',
    name: 'THE FOUNDING 50',
    description: 'One of the first 50. This badge can never be earned again.',
    shareLine: 'One of the first 50 through the door. This badge can never be earned again.',
    kind: 'permanent',
    order: -1,
  },
  {
    id: 'og',
    name: 'THE OG',
    description:
      "For Doc's in person Monthly Unlimited crew who joined the app during launch weekend. A thank you for showing up through scorching summers and freezing winters. This badge can never be earned again.",
    shareLine: 'Showed up upstairs at the boathouse through scorching summers and freezing winters. The real day ones.',
    kind: 'permanent',
    order: -0.5,
  },
  {
    id: 'horizon',
    name: 'THE HORIZON',
    description:
      "Earned by committing to a full year with Online Annual. Eyes on the horizon, committed to excellence, playing the long game. Once it's yours, it's yours for good.",
    shareLine: 'Eyes on the horizon, committed to excellence, playing the long game.',
    kind: 'permanent',
    order: -0.25,
  },
  {
    id: 'joker',
    name: 'THE JOKER',
    description:
      'You own the real thing. Physical Deck of WODs verified by Doc himself. The only badge money can buy.',
    shareLine: 'Owns the physical Deck of WODs. The only badge money can buy.',
    kind: 'permanent',
    order: 0,
  },
  {
    id: 'cow_champ',
    name: 'COW CHAMP',
    description:
      "Finished rank 1 on the Weekly Challenge leaderboard when the week closed. Permanent, and it stacks every time you take the top spot again.",
    shareLine: "Number one on Doc's Challenge of the Week. Bow down.",
    kind: 'permanent',
    order: 6,
  },
  {
    id: 'on_fire',
    name: 'ON FIRE',
    description: 'All 4 WODs completed in one week. No days off, no excuses.',
    shareLine: 'All 4 workouts in one week. No days off, no excuses.',
    kind: 'weekly',
    order: 1,
  },
  {
    id: 'cow_killer',
    name: 'COW KILLER',
    description: "Posted your score on this week's Challenge of the Week. You showed up on the board.",
    shareLine: "Took on Doc's Challenge of the Week and put a score on the board.",
    kind: 'weekly',
    order: 2,
  },
  {
    id: 'the_regular',
    name: 'THE REGULAR',
    description: 'Posted 3 or more results to the community this week. The board runs on people like you.',
    shareLine: 'Posted 3 results this week. The crew runs on people like this.',
    kind: 'weekly',
    order: 3,
  },
  {
    id: 'day_one_doug',
    name: 'DAY ONE DOUG',
    description: 'Your first workout logged. Everybody has a Day One. Doug knows.',
    shareLine: 'Logged their very first workout. Everybody has a Day One. Doug knows.',
    kind: 'permanent',
    order: 4,
  },
  {
    id: 'hundred_down',
    name: 'HUNDRED DOWN',
    description: '100 workouts down. That is not a habit anymore. That is who you are.',
    shareLine: "100 workouts down. Not a habit anymore. It's who they are.",
    kind: 'permanent',
    order: 5,
  },
  {
    id: 'upstairs',
    name: 'UPSTAIRS',
    description:
      "Booked 3 or more Doc's Fitness classes in one week. The gym lives up the boathouse stairs, and you made that climb at least 3 times. Resets every Monday.",
    shareLine: 'Climbed the boathouse stairs for 3 classes this week.',
    kind: 'weekly',
    order: 3.5,
  },
  {
    id: 'legacy',
    name: 'LEGACY',
    description:
      "Lifetime classes taken at Doc's Fitness. The anchor marks 50 to 249 lifetime classes. From 250 on, the badge shows your milestone instead: 250, 500, 750, 1000. Every class you have ever booked counts, including the years before this app existed.",
    shareLine: "[N] classes and counting at Doc's Fitness. A boathouse legend.",
    kind: 'permanent',
    order: 6.5,
  },
];

export const BADGE_MAP: Record<BadgeId, BadgeDef> = BADGE_DEFS.reduce(
  (acc, b) => ({ ...acc, [b.id]: b }),
  {} as Record<BadgeId, BadgeDef>
);

// Sorts a set of held badge ids into the app-wide display order (Crew,
// Founding 50, Joker, then weeklies, then permanent milestones) and caps how
// many are shown inline, with the remainder collapsed into a count.
export function sortBadgeIds(ids: BadgeId[]): BadgeId[] {
  return [...ids].sort((a, b) => BADGE_MAP[a].order - BADGE_MAP[b].order);
}

// What the celebration says the badge was for.
export function badgeEarnedLine(id: BadgeId, legacyMilestone = 0): string {
  switch (id) {
    case 'crew':
      return 'You have full access to the whole app.';
    case 'founding_50':
      return 'You are one of the first 50 online members.';
    case 'og':
      return "You are one of Doc's in person OG crew.";
    case 'horizon':
      return 'Eyes on the horizon, committed to excellence, playing the long game.';
    case 'joker':
      return 'Doc verified your physical Deck of WODs.';
    case 'cow_champ':
      return 'You finished first on the Challenge of the Week.';
    case 'on_fire':
      return 'You finished every WOD in one week.';
    case 'cow_killer':
      return 'You posted a score on the Challenge of the Week.';
    case 'the_regular':
      return 'You posted 3 results to the community in one week.';
    case 'day_one_doug':
      return 'You logged your first workout.';
    case 'hundred_down':
      return 'You have 100 workouts down.';
    case 'upstairs':
      return "You booked 3 Doc's Fitness classes in one week.";
    case 'legacy':
      return `You reached ${legacyMilestone} classes at Doc's Fitness.`;
  }
}

export function badgeShareLine(id: BadgeId, legacyMilestone = 0): string {
  return BADGE_MAP[id].shareLine.replace('[N]', String(legacyMilestone));
}

export const INLINE_BADGE_CAP = 4;

// Display order for the Trophy Case screen and profile badge grid — Founding
// 50 first (while it's live/held), then the grouped permanents (Doug,
// Hundred Down, Joker), then weeklies. Distinct from `order`/sortBadgeIds
// above, which stays Joker-first for inline feed badges.
export const PERMANENT_DISPLAY_ORDER: BadgeId[] = [
  'founding_50',
  'og',
  'horizon',
  'day_one_doug',
  'hundred_down',
  'joker',
  'cow_champ',
  'legacy',
];
export const WEEKLY_DISPLAY_ORDER: BadgeId[] = ['on_fire', 'cow_killer', 'the_regular', 'upstairs'];
// THE CREW is the one 'membership'-kind badge — its own section on the
// Trophy Case, above PERMANENT (see PERMANENT_DISPLAY_ORDER).
export const MEMBERSHIP_DISPLAY_ORDER: BadgeId[] = ['crew'];

// THE FOUNDING 50 is gated behind its own launch flag — everywhere a full
// badge catalog is listed (not just "badges someone actually holds"), drop
// it from the list unless the flag is on or the viewer already holds it, so
// a flag that's off truly shows nothing about the tier to anyone who hasn't
// earned it (and never hides it from someone who has, even after the flag
// is later switched off).
//
// THE OG works the same way on a clock: everyone sees it until launch weekend
// ends, then only the members who hold it. The database grants it
// (migration_075) and has the same cutoff, so change both together.
const OG_ENDS_AT = Date.parse('2027-01-03T17:00:00-05:00');
export const isOgOpen = () => Date.now() < OG_ENDS_AT;

function isListed(id: BadgeId, founding50Visible: boolean, ogHeld: boolean): boolean {
  if (id === 'founding_50') return founding50Visible;
  if (id === 'og') return ogHeld || isOgOpen();
  return true;
}

export function permanentDisplayOrder(founding50Visible: boolean, ogHeld: boolean): BadgeId[] {
  return PERMANENT_DISPLAY_ORDER.filter((id) => isListed(id, founding50Visible, ogHeld));
}

export function visibleBadgeDefs(founding50Visible: boolean, ogHeld: boolean): BadgeDef[] {
  return BADGE_DEFS.filter((def) => isListed(def.id, founding50Visible, ogHeld));
}

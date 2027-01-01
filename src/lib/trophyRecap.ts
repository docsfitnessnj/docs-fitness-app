import { BADGE_DEFS, BadgeId } from '../data/badges';
import { supabase } from './supabaseClient';

// The monthly THE TROPHY CASE post. Its body stays plain text, one badge per
// line ("New DAY ONE DOUGs: a, b"), and is drawn as sections by
// TrophyRecapBody. CREW is left out: it is a current plan, not something won.
const RECAP_TITLE = 'THE TROPHY CASE';
const LINES: [BadgeId, string][] = [
  ['on_fire', 'ON FIRE'],
  ['cow_killer', 'COW KILLERs'],
  ['the_regular', 'THE REGULARs'],
  ['upstairs', 'UPSTAIRS'],
  ['cow_champ', 'COW CHAMPs'],
  ['joker', 'New JOKERs'],
  ['day_one_doug', 'New DAY ONE DOUGs'],
  ['hundred_down', 'New HUNDRED DOWNs'],
  ['legacy', 'New LEGACYs'],
  ['horizon', 'New HORIZONs'],
  ['founding_50', 'New FOUNDING 50s'],
  ['og', 'New OGs'],
];
const MONTH_NAMES = [
  'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY',
  'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER',
];
const PAGE = 1000;

type ProfileRef = { display_name: string } | { display_name: string }[] | null;
type Earned = { user_id: string; badge_id: BadgeId; profiles: ProfileRef };

// The recap of the month that ended before `now`. It reads the grants itself,
// by date, so it never depends on what the app has loaded so far. Null when
// they could not be read.
export async function buildRecap(now: Date): Promise<{ title: string; body: string } | null> {
  const from = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const to = new Date(now.getFullYear(), now.getMonth(), 1);

  const earned: Earned[] = [];
  for (let start = 0; ; start += PAGE) {
    const { data, error } = await supabase
      .from('badge_grants')
      .select('user_id, badge_id, profiles!user_id(display_name)')
      .gte('granted_at', from.toISOString())
      .lt('granted_at', to.toISOString())
      .order('id')
      .range(start, start + PAGE - 1);
    if (error || !data) return null;
    earned.push(...(data as unknown as Earned[]));
    if (data.length < PAGE) break;
  }
  // A Founding 50 spot comes from a plan, not from badge_grants.
  const { data: founders, error } = await supabase
    .from('founding_fifty_members')
    .select('id, profiles(display_name)')
    .gte('joined_at', from.toISOString())
    .lt('joined_at', to.toISOString());
  if (error || !founders) return null;
  for (const f of founders as unknown as { id: string; profiles: ProfileRef }[]) {
    earned.push({ user_id: f.id, badge_id: 'founding_50', profiles: f.profiles });
  }

  const lines = LINES.flatMap(([id, label]) => {
    const names = new Map<string, string>();
    for (const e of earned) {
      const profile = Array.isArray(e.profiles) ? e.profiles[0] : e.profiles;
      if (e.badge_id === id) names.set(e.user_id, profile?.display_name?.trim() || 'Member');
    }
    if (names.size === 0) return [];
    return [`${label}: ${[...names.values()].sort((a, b) => a.localeCompare(b)).join(', ')}`];
  });
  return {
    title: `${RECAP_TITLE} · ${MONTH_NAMES[from.getMonth()]} RECAP`,
    body: lines.length ? lines.join('\n') : 'No standouts to report yet this month. Go earn one.',
  };
}

export type RecapSection = { badgeId: BadgeId; heading: string; names: string[] } | { text: string };

const plainLabel = (label: string) =>
  label.trim().replace(/^New /, '').replace(/ all 4 weeks$/, '').replace(/s$/, '').replace(/^THE /, '');
const BADGE_BY_LABEL = new Map(BADGE_DEFS.map((b) => [plainLabel(b.name), b]));

// Null for anything that is not a recap with at least one badge line, which
// is then drawn like any other post. A line Doc added himself stays as text.
export function parseRecap(post: { title: string; text: string; category: string; authorIsAdmin: boolean }): RecapSection[] | null {
  if (!post.authorIsAdmin || post.category !== 'Announcement' || !post.title.startsWith(RECAP_TITLE)) return null;
  const sections = post.text
    .split('\n')
    .filter((line) => line.trim())
    .map((line): RecapSection => {
      const colon = line.indexOf(':');
      const badge = colon > 0 ? BADGE_BY_LABEL.get(plainLabel(line.slice(0, colon))) : undefined;
      const names = line.slice(colon + 1).split(', ').map((n) => n.trim()).filter(Boolean);
      return badge && names.length ? { badgeId: badge.id, heading: badge.name, names } : { text: line };
    });
  return sections.some((s) => 'badgeId' in s) ? sections : null;
}

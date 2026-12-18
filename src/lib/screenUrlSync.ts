import { useEffect, useRef } from 'react';
import { WeekdayKey, WEEKDAY_KEYS } from '../data/content';
import { navigateToTab } from './navigationRef';
import { APP_SHARE_URL } from './links';
import { primeActiveRoute } from './docsCowsBackOrigin';

// CHECKPOINT 6, item 6: every tab and every full screen the hamburger menu
// or a notification can open gets its own real web address, kept in sync
// with MainApp's own already-existing screen state. Refreshing the page or
// reopening the installed app restores that same screen instead of always
// landing back on Community; the phone's own back gesture and the browser's
// own back button step backward through whatever screens were actually
// visited, the same way any other real website already works.
//
// This does NOT replace react-navigation's own Tab.Navigator state, or any
// of the ~20 plain useState(false) overlay booleans MainApp already
// manages -- those stay exactly as they are, the single source of truth for
// what's actually on screen. This is a one-way MIRROR sitting on top: one
// effect watches that same state and writes a matching path to the real
// address bar with pushState (so the phone/browser's own back button
// genuinely traverses the sequence of screens a member visited), and a
// second effect reads the address bar back on a cold load and on every
// popstate (the bar's own back/forward buttons, or a phone's own system
// back gesture) and restores matching state the same way a notification's
// own deep link already does.
//
// A handful of overlays are deliberately left out of this tracking, each
// for its own reason, not an oversight:
//   - inviteOpen: a true AppModal (a popup), not a ScreenOverlay "screen".
//   - debugOverlayOpen: the hidden 5 tap diagnostic tool -- no UI anywhere
//     hints this exists, and it must never get a real, bookmarkable URL.
//   - homeScreenGuideManualOpen / homeScreenGuideFullVisible: a transient
//     guide overlay shown once per account state, not a destination anyone
//     should ever be able to link back into directly.
// A cold URL restore also deliberately restores only the SCREEN itself, not
// every one of its own sub-parameters -- reopening Movement Vault from a
// bare refresh lands on its own list, never a specific movement's detail
// view; reopening Memberships lands in its default 'all' mode, never
// 'unlock'; reopening Search clears whatever was typed. All of these still
// work correctly through their own existing module-ref functions
// (openMovementVault(id, label), openMemberships('unlock'), etc.) for
// every in-app navigation that isn't a cold URL load.
//
// The real notification/inbox deep link mechanism (notificationDeepLink.ts,
// a ?notif=<kind>&id=<id> query-string param read once at module load,
// stripped immediately) lives on a completely different part of the URL
// (the query string, never the path) and already runs and clears itself
// before this module's own restore effect ever gets to read the path --
// nothing here has to special case it at all. Once it lands somewhere
// (openPushIntentDestination's own state changes), this module's own sync
// effect picks that up on the very next render and pushes the matching
// path, exactly like any other navigation.

export type ScreenUrlState = {
  activeTab: string;
  sidebarOpen: boolean;
  searchOpen: boolean;
  notificationsOpen: boolean;
  searchMemberId: string | null;
  messagesOpen: boolean;
  groupChatOpen: boolean;
  profileOpen: boolean;
  membershipsOpen: boolean;
  myWorkoutsOpen: boolean;
  closeFriendsOpen: boolean;
  adminRosterOpen: boolean;
  settingsOpen: boolean;
  trophyCaseOpen: boolean;
  memberManagerOpen: boolean;
  foundingFiftyAdminOpen: boolean;
  emailAdminOpen: boolean;
  switchoverAdminOpen: boolean;
  pushSetupOpen: boolean;
  announcementsOpen: boolean;
  contentLibraryOpen: boolean;
  docsInboxOpen: boolean;
  scheduleOpen: boolean;
  movementVaultOpen: boolean;
  // CHECKPOINT 6 TUNE UP 2, item 1: a WOD/COW day opened from THIS WEEK's
  // own list (Community or Your Workouts) gets a real address too, right
  // under its own tab -- /community/wed, /your-workouts/mon -- so the
  // phone's own back gesture and the browser's own back button close it
  // the same way the back arrow does. Nothing else about either tab's own
  // path changes -- the plain /community or /your-workouts path still
  // means "the list, nothing open."
  communityOpenDay: WeekdayKey | null;
  docsWodsOpenDay: WeekdayKey | null;
};

export type ScreenUrlSetters = {
  setSidebarOpen: (v: boolean) => void;
  setSearchOpen: (v: boolean) => void;
  setNotificationsOpen: (v: boolean) => void;
  setSearchMemberId: (v: string | null) => void;
  onOpenMessages: () => void;
  onCloseMessages: () => void;
  onOpenGroupChat: () => void;
  onCloseGroupChat: () => void;
  setProfileOpen: (v: boolean) => void;
  setMembershipsOpen: (v: boolean) => void;
  setMyWorkoutsOpen: (v: boolean) => void;
  setCloseFriendsOpen: (v: boolean) => void;
  setAdminRosterOpen: (v: boolean) => void;
  setSettingsOpen: (v: boolean) => void;
  setTrophyCaseOpen: (v: boolean) => void;
  setMemberManagerOpen: (v: boolean) => void;
  setFoundingFiftyAdminOpen: (v: boolean) => void;
  setEmailAdminOpen: (v: boolean) => void;
  setSwitchoverAdminOpen: (v: boolean) => void;
  setPushSetupOpen: (v: boolean) => void;
  setAnnouncementsOpen: (v: boolean) => void;
  setContentLibraryOpen: (v: boolean) => void;
  setDocsInboxOpen: (v: boolean) => void;
  setScheduleOpen: (v: boolean) => void;
  setMovementVaultOpen: (v: boolean) => void;
  setCommunityOpenDay: (v: WeekdayKey | null) => void;
  setDocsWodsOpenDay: (v: WeekdayKey | null) => void;
};

// Standalone screens are never prefixed with /menu, regardless of whether
// sidebarOpen happens to also be true -- none of these are rendered nested
// under the drawer (fullBleed isn't tied to sidebarOpen for any of them).
const STANDALONE_ORDER: Array<keyof ScreenUrlState> = ['groupChatOpen', 'searchOpen', 'notificationsOpen'];
const STANDALONE_PATH: Record<string, string> = {
  groupChatOpen: 'group-chat',
  searchOpen: 'search',
  notificationsOpen: 'notifications',
};

// Nested screens are the drawer's own rows (every one opened via
// SidebarDrawer's openNested, and every one rendered with
// fullBleed={sidebarOpen}) -- closing one correctly reveals the drawer's
// own menu list again, and the URL has to carry the same /menu prefix for
// a refresh to restore that exact state.
const NESTED_ORDER: Array<keyof ScreenUrlState> = [
  'messagesOpen',
  'movementVaultOpen',
  'scheduleOpen',
  'docsInboxOpen',
  'contentLibraryOpen',
  'announcementsOpen',
  'pushSetupOpen',
  'switchoverAdminOpen',
  'emailAdminOpen',
  'foundingFiftyAdminOpen',
  'memberManagerOpen',
  'adminRosterOpen',
  'settingsOpen',
  'closeFriendsOpen',
  'myWorkoutsOpen',
  'membershipsOpen',
  'trophyCaseOpen',
  'profileOpen',
];
const NESTED_PATH: Record<string, string> = {
  messagesOpen: 'messages',
  movementVaultOpen: 'movement-vault',
  scheduleOpen: 'schedule',
  docsInboxOpen: 'inbox',
  contentLibraryOpen: 'admin/content-library',
  announcementsOpen: 'admin/announcements',
  pushSetupOpen: 'admin/push-setup',
  switchoverAdminOpen: 'admin/switchover',
  emailAdminOpen: 'admin/email',
  foundingFiftyAdminOpen: 'admin/founding-fifty',
  memberManagerOpen: 'admin/members',
  adminRosterOpen: 'admin/roster',
  settingsOpen: 'settings',
  closeFriendsOpen: 'close-friends',
  myWorkoutsOpen: 'my-workouts',
  membershipsOpen: 'memberships',
  trophyCaseOpen: 'trophy-case',
  profileOpen: 'profile',
};

const TAB_PATH: Record<string, string> = {
  Community: 'community',
  DocsWods: 'your-workouts',
  DocsCows: 'docs-cows',
  Deck: 'deck',
};
const PATH_TO_TAB: Record<string, string> = Object.fromEntries(
  Object.entries(TAB_PATH).map(([tab, path]) => [path, tab])
);

// A WOD/COW day opened from THIS WEEK's own list (item 1 above) is the one
// path shape that's keyed on a TAB rather than a flat segment name --
// /community/wed, /your-workouts/mon -- since the exact same day key means
// something different on each of the two tabs that can ever open one.
// Matches only Community/DocsWods's own tab path followed by a real
// WeekdayKey; anything else (a stray /community/foo, or a day key under a
// tab that never opens one) correctly falls through to "not a day detail."
const DAY_DETAIL_TABS: Array<'Community' | 'DocsWods'> = ['Community', 'DocsWods'];
function parseDayDetailSegment(segment: string): { tab: 'Community' | 'DocsWods'; day: WeekdayKey } | null {
  for (const tab of DAY_DETAIL_TABS) {
    const prefix = `${TAB_PATH[tab]}/`;
    if (segment.startsWith(prefix)) {
      const day = segment.slice(prefix.length);
      if ((WEEKDAY_KEYS as string[]).includes(day)) {
        return { tab, day: day as WeekdayKey };
      }
    }
  }
  return null;
}

// Item 5's own back-button mechanism (docsCowsBackOrigin.ts) needs to know
// what the Tab.Navigator's route genuinely was right before a member first
// taps into DocsCows -- but react-navigation's own onStateChange callback
// never fires for the very first/initial route on mount, only for a real
// change away from it, so that tracker would otherwise never learn what a
// cold load actually landed on. This mirrors applyScreenPath's own
// precedence just enough to answer "which tab, if any, is this URL
// actually asking to land on" -- every standalone/member/nested path below
// never matches TAB_PATH (or a day-detail path under it) at all, so it
// falls through to 'Community', react-navigation's own real
// initialRouteName, exactly right since none of those ever touch the
// Tab.Navigator's own active route either.
function impliedActiveTabForPath(path: string): string {
  let rest = path;
  if (rest === '/menu' || rest.startsWith('/menu/')) {
    rest = rest.slice('/menu'.length) || '/';
  }
  if (rest === '/' || rest === '') return 'Community';
  const segment = rest.slice(1);
  const dayDetail = parseDayDetailSegment(segment);
  if (dayDetail) return dayDetail.tab;
  return PATH_TO_TAB[segment] ?? 'Community';
}

export function computeScreenPath(state: ScreenUrlState): string {
  for (const key of STANDALONE_ORDER) {
    if (state[key]) return `/${STANDALONE_PATH[key]}`;
  }
  if (state.searchMemberId) return `/member/${state.searchMemberId}`;
  for (const key of NESTED_ORDER) {
    if (state[key]) {
      const base = NESTED_PATH[key];
      return state.sidebarOpen ? `/menu/${base}` : `/${base}`;
    }
  }
  if (!state.sidebarOpen) {
    if (state.activeTab === 'Community' && state.communityOpenDay) {
      return `/${TAB_PATH.Community}/${state.communityOpenDay}`;
    }
    if (state.activeTab === 'DocsWods' && state.docsWodsOpenDay) {
      return `/${TAB_PATH.DocsWods}/${state.docsWodsOpenDay}`;
    }
  }
  if (state.sidebarOpen) return '/menu';
  return `/${TAB_PATH[state.activeTab] ?? 'community'}`;
}

export function applyScreenPath(path: string, setters: ScreenUrlSetters): void {
  // Seed the back-button tracker with exactly the tab this path implies
  // BEFORE anything below can trigger a real onStateChange -- see
  // impliedActiveTabForPath's own comment. primeActiveRoute only ever
  // takes effect once, so this is always safe to call unconditionally.
  primeActiveRoute(impliedActiveTabForPath(path));

  // Always start from a clean slate -- every overlay closed -- then open
  // back up only what the path itself says, the identical reset-then-apply
  // shape closeAllOverlays() already uses for a real tab press.
  setters.setSidebarOpen(false);
  setters.setSearchOpen(false);
  setters.setNotificationsOpen(false);
  setters.setSearchMemberId(null);
  setters.onCloseMessages();
  setters.onCloseGroupChat();
  setters.setProfileOpen(false);
  setters.setMembershipsOpen(false);
  setters.setMyWorkoutsOpen(false);
  setters.setCloseFriendsOpen(false);
  setters.setAdminRosterOpen(false);
  setters.setSettingsOpen(false);
  setters.setTrophyCaseOpen(false);
  setters.setMemberManagerOpen(false);
  setters.setFoundingFiftyAdminOpen(false);
  setters.setEmailAdminOpen(false);
  setters.setSwitchoverAdminOpen(false);
  setters.setPushSetupOpen(false);
  setters.setAnnouncementsOpen(false);
  setters.setContentLibraryOpen(false);
  setters.setDocsInboxOpen(false);
  setters.setScheduleOpen(false);
  setters.setMovementVaultOpen(false);
  setters.setCommunityOpenDay(null);
  setters.setDocsWodsOpenDay(null);

  let rest = path;
  let menu = false;
  if (rest === '/menu' || rest.startsWith('/menu/')) {
    menu = true;
    rest = rest.slice('/menu'.length) || '/';
  }
  setters.setSidebarOpen(menu);

  if (rest === '/' || rest === '') return;
  const segment = rest.slice(1); // drop the leading '/'

  if (segment === STANDALONE_PATH.groupChatOpen) {
    setters.onOpenGroupChat();
    return;
  }
  if (segment === STANDALONE_PATH.searchOpen) {
    setters.setSearchOpen(true);
    return;
  }
  if (segment === STANDALONE_PATH.notificationsOpen) {
    setters.setNotificationsOpen(true);
    return;
  }
  const memberMatch = segment.match(/^member\/(.+)$/);
  if (memberMatch) {
    setters.setSearchMemberId(memberMatch[1]);
    return;
  }

  const nestedKey = (Object.entries(NESTED_PATH).find(([, p]) => p === segment)?.[0] ?? null) as
    | keyof ScreenUrlState
    | null;
  if (nestedKey) {
    switch (nestedKey) {
      case 'messagesOpen':
        setters.onOpenMessages();
        break;
      case 'movementVaultOpen':
        setters.setMovementVaultOpen(true);
        break;
      case 'scheduleOpen':
        setters.setScheduleOpen(true);
        break;
      case 'docsInboxOpen':
        setters.setDocsInboxOpen(true);
        break;
      case 'contentLibraryOpen':
        setters.setContentLibraryOpen(true);
        break;
      case 'announcementsOpen':
        setters.setAnnouncementsOpen(true);
        break;
      case 'pushSetupOpen':
        setters.setPushSetupOpen(true);
        break;
      case 'switchoverAdminOpen':
        setters.setSwitchoverAdminOpen(true);
        break;
      case 'emailAdminOpen':
        setters.setEmailAdminOpen(true);
        break;
      case 'foundingFiftyAdminOpen':
        setters.setFoundingFiftyAdminOpen(true);
        break;
      case 'memberManagerOpen':
        setters.setMemberManagerOpen(true);
        break;
      case 'adminRosterOpen':
        setters.setAdminRosterOpen(true);
        break;
      case 'settingsOpen':
        setters.setSettingsOpen(true);
        break;
      case 'closeFriendsOpen':
        setters.setCloseFriendsOpen(true);
        break;
      case 'myWorkoutsOpen':
        setters.setMyWorkoutsOpen(true);
        break;
      case 'membershipsOpen':
        setters.setMembershipsOpen(true);
        break;
      case 'trophyCaseOpen':
        setters.setTrophyCaseOpen(true);
        break;
      case 'profileOpen':
        setters.setProfileOpen(true);
        break;
      default:
        break;
    }
    return;
  }

  const dayDetail = parseDayDetailSegment(segment);
  if (dayDetail) {
    navigateToTab(dayDetail.tab);
    if (dayDetail.tab === 'Community') setters.setCommunityOpenDay(dayDetail.day);
    else setters.setDocsWodsOpenDay(dayDetail.day);
    return;
  }

  const tab = PATH_TO_TAB[segment];
  if (tab) navigateToTab(tab);
}

// app.json's own "baseUrl" (the real GitHub Pages deployment path,
// "/docs-fitness-app") has no dedicated constant of its own anywhere in
// this codebase -- links.ts's APP_SHARE_URL is the one already-established,
// already-kept-in-sync-by-hand constant that carries it, so the path is
// derived straight from that instead of a second copy of the same string.
function basePath(): string {
  try {
    return new URL(APP_SHARE_URL).pathname.replace(/\/$/, '');
  } catch {
    return '';
  }
}

function currentAppPath(): string {
  if (typeof window === 'undefined') return '/';
  const base = basePath();
  const pathname = window.location.pathname;
  if (base && pathname.startsWith(base)) {
    const rest = pathname.slice(base.length);
    return rest.startsWith('/') ? rest : `/${rest}`;
  }
  return pathname.startsWith('/') ? pathname : `/${pathname}`;
}

function pushAppPath(path: string): void {
  if (typeof window === 'undefined' || typeof window.history?.pushState !== 'function') return;
  const full = `${basePath()}${path}${window.location.search}${window.location.hash}`;
  window.history.pushState({ screenUrlSync: true }, '', full);
}

// CHECKPOINT 8 TUNE UP 4, item 1: signing out never clears whatever path
// the address bar happened to be on (the whole point of this file is
// that it's a one-way MIRROR of state -- it never resets anything on its
// own), so the next sign in's own restore effect, which only runs once
// MainApp (re)mounts, would otherwise read back a stale nested path (e.g.
// /menu/settings) and reopen that exact screen instead of landing on
// Community. AuthContext's own signOut/signUp/signInWithPassword call
// this, synchronously, on their own success path, to correct what the
// CURRENT history entry means -- replaceState, never pushState, since
// there is nothing meaningful to step back INTO once a member has signed
// out; a plain refresh or a Stripe checkout return never call any of
// those three functions at all (the session is already established from
// getSession() on load), so the restore effect still correctly reads and
// restores whatever path was already there, exactly the "refresh keeps
// you on the same screen" behavior this fix must never disturb.
export function resetScreenUrlToHome(): void {
  if (typeof window === 'undefined' || typeof window.history?.replaceState !== 'function') return;
  const full = `${basePath()}/`;
  window.history.replaceState({ screenUrlSync: true }, '', full);
}

// The one hook MainApp calls. Two directions, kept deliberately separate
// so neither can ever fight the other into a push loop: the restore effect
// only ever READS the address bar and calls state setters, never writes to
// it; the sync effect only ever READS state and writes to the address bar,
// and only when the freshly computed path genuinely differs from what's
// already there -- which is never true right after either a cold load or a
// popstate-driven restore, since both of those read from the exact same
// place this writes to.
export function useScreenUrlSync(state: ScreenUrlState, setters: ScreenUrlSetters): void {
  const settersRef = useRef(setters);
  settersRef.current = setters;

  useEffect(() => {
    applyScreenPath(currentAppPath(), settersRef.current);
    const onPopState = () => applyScreenPath(currentAppPath(), settersRef.current);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
    // Deliberately mount-once -- settersRef.current always reads the
    // latest setters, so this never needs to re-subscribe.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const path = computeScreenPath(state);
    if (path !== currentAppPath()) {
      pushAppPath(path);
    }
  });
}

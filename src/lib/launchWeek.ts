import { etWallTimeToUTC } from './challengeSchedule';

// Launch week, Monday December 28, 2026. To change what members can reach,
// change only these dates. Nothing here touches saved data or the admin
// Content Library.

// The oldest week a member can browse, open or search, by its Monday. Weeks
// before it were test and beta weeks.
export const FIRST_MEMBER_WEEK = new Date(2026, 11, 28).getTime();

// The Monday of the first week whose COW is shown, and when it drops. Launch
// week's own COW was a test, so its week has none.
const FIRST_COW_WEEK = new Date(2027, 0, 4).getTime();
const FIRST_COW_DROPS_AT = etWallTimeToUTC(2027, 1, 3, 18, 0).getTime();
// How the weekly release post writes launch week's Wednesday.
export const LAUNCH_WEEK_COW_DATE_LABEL = '12/30/26';

export const isMemberWeek = (weekStartDate: number) => weekStartDate >= FIRST_MEMBER_WEEK;
export const isCowShown = (weekStartDate: number) => weekStartDate >= FIRST_COW_WEEK;
export const isBeforeFirstCow = (now: number = Date.now()) => now < FIRST_COW_DROPS_AT;

export const FIRST_COW_HEADING = 'YOUR FIRST COW OF 2027 DROPS NEXT WEEK';
export const FIRST_COW_BODY =
  'A new Challenge of the Week every week, with a live leaderboard. The first one drops Sunday 1/3 at 6 PM ET.';

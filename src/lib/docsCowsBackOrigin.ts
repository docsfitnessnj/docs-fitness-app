import { useEffect, useState } from 'react';
import { navigationRef } from './navigationRef';

// CHECKPOINT 6, item 5: DOC'S COWS shows a back button at the top left only
// when it was reached from somewhere other than its own tab -- the
// calendar's own COW day cell, a notification, Community's THIS WEEK card,
// a shared post's own COW link, or any other code path that calls
// navigateToTab('DocsCows'). A direct tap on the DOC'S COWS tab button
// itself never shows one, per the brief's own explicit rule.
//
// DocsCowsScreen is a Tab.Screen rendered by React Navigation itself, with
// no way for App.tsx to hand it a prop directly -- this mirrors the
// module-ref pattern already used by scheduleModal.ts/movementVaultModal.ts/
// deckCardModal.ts for exactly that reason.
//
// Two inputs feed this, both already firing in App.tsx for an unrelated
// reason: RootNavigator's own `tabPress` listener (every real tap on a tab
// bar button, focused tab included -- see Round 30's own closeAllOverlays)
// records which tab was just tapped, and NavigationContainer's own
// onStateChange (already tracked into `activeTab`) records every actual
// route change, tap or code alike. A route change INTO DocsCows that was
// NOT itself the just-recorded tap keeps whatever tab was active right
// before it as the back target; a direct tap on DocsCows, or a route
// change into anything else, clears it. The pending-tap value is always
// consumed (and cleared) by the very next real route change either way, so
// a stale value can never linger past one genuine navigation.
let pendingTappedRouteName: string | null = null;
let previousActiveRouteName: string | null = null;
let backTarget: string | null = null;
const subscribers = new Set<() => void>();

function notify() {
  subscribers.forEach((fn) => fn());
}

export function recordDirectTabPress(routeName: string) {
  pendingTappedRouteName = routeName;
}

// react-navigation's own NavigationContainer never calls onStateChange for
// the very FIRST/initial route -- only for a genuine change away from it --
// so previousActiveRouteName would otherwise stay null forever until a
// SECOND real navigation happened, meaning the very first tap on the COW
// day cell (or any other code-driven navigateToTab('DocsCows') call) after
// a fresh page load would never show a back button at all. MainApp calls
// this once, right after mount, with whatever activeTab's own known
// initial value already is -- a plain, defensive seed, not a real "route
// change" of any kind, so it never fires the notify() subscribers or
// touches pendingTappedRouteName/backTarget. Guarded so it can never
// clobber a real value a genuine onStateChange call already set.
export function primeActiveRoute(routeName: string) {
  if (previousActiveRouteName === null) previousActiveRouteName = routeName;
}

export function recordActiveRouteChange(routeName: string) {
  const wasDirectTap = pendingTappedRouteName === routeName;
  pendingTappedRouteName = null;
  const nextTarget =
    routeName === 'DocsCows' && !wasDirectTap && previousActiveRouteName && previousActiveRouteName !== 'DocsCows'
      ? previousActiveRouteName
      : null;
  if (nextTarget !== backTarget) {
    backTarget = nextTarget;
    notify();
  }
  previousActiveRouteName = routeName;
}

export function goBackFromDocsCows() {
  const target = backTarget;
  if (target && navigationRef.isReady()) {
    (navigationRef.navigate as (name: string) => void)(target);
  }
}

export function useDocsCowsBackTarget(): string | null {
  const [value, setValue] = useState<string | null>(backTarget);
  useEffect(() => {
    const fn = () => setValue(backTarget);
    subscribers.add(fn);
    fn();
    return () => {
      subscribers.delete(fn);
    };
  }, []);
  return value;
}

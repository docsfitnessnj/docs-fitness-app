import { Platform } from 'react-native';
import { recentPushUrl } from './notificationDeepLink';

// Moves an open app onto the newest version.
//
// An iPhone keeps a home screen app frozen in memory and simply thaws it, so
// it can go on running an old version for days after a new one is live. This
// looks for a newer version when the app opens and every time it comes back to
// the front, and reloads onto it. Never while something would be lost: a box
// with text in it, a photo waiting to be sent, or the photo picker open.
const BUNDLE = /\/_expo\/static\/js\/web\/index-[0-9a-f]+\.js/;
const TRIED_KEY = 'docsfitness.updateTried.v1';

function runningBundle(): string | null {
  for (const script of Array.from(document.scripts)) {
    const match = script.src.match(BUNDLE);
    if (match) return match[0];
  }
  return null;
}

function somethingWouldBeLost(): boolean {
  if (document.querySelector('[data-testid="file-input"], img[src^="blob:"], video[src^="blob:"]')) return true;
  return Array.from(document.querySelectorAll('input, textarea')).some(
    (el) => el === document.activeElement || !!(el as HTMLInputElement).value
  );
}

let checking = false;

async function moveToNewestVersion(): Promise<void> {
  const running = runningBundle();
  if (!running || checking || document.visibilityState !== 'visible') return;
  checking = true;
  try {
    const base = `${location.origin}${new URL(document.querySelector<HTMLScriptElement>(`script[src*="${running}"]`)!.src).pathname.replace(BUNDLE, '')}/`;
    const latest = (await (await fetch(base, { cache: 'no-store' })).text()).match(BUNDLE)?.[0];
    // Tried once already and still old: the new page has not reached this
    // phone yet. Leave it for the next time the app opens.
    if (!latest || latest === running || sessionStorage.getItem(TRIED_KEY) === latest) return;
    // The same address form public/404.html uses to come back to a screen, or
    // the notification that was just tapped.
    const target =
      recentPushUrl() ?? `${base}?/${location.pathname.slice(new URL(base).pathname.length).replace(/&/g, '~and~')}`;
    // Refreshes the phone's own saved copy, so the reload cannot reuse it.
    await fetch(target, { cache: 'reload' });
    if (document.visibilityState !== 'visible' || somethingWouldBeLost()) return;
    sessionStorage.setItem(TRIED_KEY, latest);
    location.replace(target);
  } catch {
    // Offline, or storage is off. The app keeps running as it is.
  } finally {
    checking = false;
  }
}

export function startAppUpdates(): void {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  const check = () => void moveToNewestVersion();
  document.addEventListener('visibilitychange', check);
  window.addEventListener('pageshow', (event) => event.persisted && check());
  // Coming back from paying is the one start that must not be interrupted.
  if (!location.search.includes('checkout')) setTimeout(check, 1500);
}

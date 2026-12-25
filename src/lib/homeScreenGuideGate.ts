import { useSyncExternalStore } from 'react';
import { claimInterruption, releaseInterruption } from './interruptionGate';

// CHECKPOINT 2: ADD TO HOME SCREEN GUIDE -- everything this app needs to
// decide, exactly once per page load, whether a signed in member should
// see the full screen "put Doc's on your home screen" guide, the small
// reminder banner, or neither. Mirrors checkoutRedirectGate.ts's own
// shape deliberately: a plain module level value (not React state alone),
// computed synchronously the instant this module is first evaluated --
// which happens well before React ever renders anything, since App.tsx
// imports it at the top -- so there is no ordering race to resolve
// between this and CommunityScreen's own "start the tour on mount"
// effect. A real page reload is what "once per session" means
// throughout this file; nothing here is meant to survive one.

// ---------------------------------------------------------------------------
// Detection
// ---------------------------------------------------------------------------

// Rule 1: if the app is already installed, never show anything -- checked
// both ways real devices report it. matchMedia('(display-mode:
// standalone)') is the modern, cross platform signal (Android Chrome,
// desktop Chrome/Edge); navigator.standalone is the older, iOS Safari
// only one that predates it. Either one being true means this exact page
// is already running as the installed app, not a browser tab.
export function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false;
  let matchesMedia = false;
  try {
    matchesMedia = !!window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
  } catch {
    matchesMedia = false;
  }
  const iosLegacyStandalone = (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  return matchesMedia || iosLegacyStandalone;
}

export type HomeScreenGuidePlatform = 'iosSafari' | 'iosOther' | 'androidChrome' | 'androidOther' | 'desktop';

// Plain user agent sniffing -- the one reliable way to tell these apart
// from inside an ordinary web page, with no native bridge of any kind.
// Chrome on iOS carries "CriOS" in its own UA string specifically so a
// page CAN tell it apart from real Safari (Firefox/Edge/Opera on iOS do
// the same with their own "FxiOS"/"EdgiOS"/"OPiOS" markers) -- real
// Safari carries none of those. Chrome on Android carries a plain
// "Chrome/" token that Samsung Internet/Edge/Opera's own Android builds
// also carry (they're all Chromium under the hood), so those three are
// explicitly excluded from the "Chrome" branch -- this matters because
// rule 3c's beforeinstallprompt affordance is Chrome specific, and
// Samsung/Edge/Opera on Android each have their own, different install
// menu wording this app has no way to detect or describe precisely.
export function detectHomeScreenGuidePlatform(): HomeScreenGuidePlatform {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent || '';
  const isIOS = /iPad|iPhone|iPod/.test(ua);
  if (isIOS) {
    const isOtherIOSBrowser = /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
    return isOtherIOSBrowser ? 'iosOther' : 'iosSafari';
  }
  const isAndroid = /Android/.test(ua);
  if (isAndroid) {
    const isChrome = /Chrome\//.test(ua) && !/SamsungBrowser|EdgA|OPR|Firefox/.test(ua);
    return isChrome ? 'androidChrome' : 'androidOther';
  }
  return 'desktop';
}

export function isMobileHomeScreenGuidePlatform(platform: HomeScreenGuidePlatform): boolean {
  return platform !== 'desktop';
}

// ---------------------------------------------------------------------------
// Remind me later -- a plain localStorage timestamp, per device, exactly
// like every other "quiet, per device reminder" this app already keeps
// this way (the Round 60 splash's own brand line sync is the one other
// place this house's code reasons about "safe direction to be wrong in"
// for a blocked/private localStorage read the same way this does).
// ---------------------------------------------------------------------------

const REMIND_LATER_KEY = 'docsfitness.addToHomeScreenRemindAt.v1';
export const REMIND_LATER_MS = 3 * 24 * 60 * 60 * 1000; // 3 days

// The raw stored value, regardless of whether it's still in the future or
// already passed -- its mere presence is what tells rule 4's "then shows
// a small dismissible banner" apart from "first time ever offering this."
function readRemindAtRaw(): number | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(REMIND_LATER_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function setRemindLater(): void {
  if (typeof window === 'undefined') return;
  // So the next account to sign in on this page is not shown it either.
  guideMode = 'none';
  try {
    window.localStorage.setItem(REMIND_LATER_KEY, String(Date.now() + REMIND_LATER_MS));
  } catch {
    // A private window or blocked storage just means this member sees the
    // full guide again next session instead of the 3 day wait -- the safe
    // direction to be wrong in, never the other way around.
  }
}

// ---------------------------------------------------------------------------
// The one decision: full screen guide, a small banner, or nothing at all.
// Computed once, synchronously, the moment this module loads.
// ---------------------------------------------------------------------------

export type HomeScreenGuideMode = 'full' | 'banner' | 'none';

function computeHomeScreenGuideMode(): HomeScreenGuideMode {
  if (isStandaloneDisplay()) return 'none';
  if (!isMobileHomeScreenGuidePlatform(detectHomeScreenGuidePlatform())) return 'none';
  const remindAt = readRemindAtRaw();
  if (remindAt === null) return 'full';
  return Date.now() >= remindAt ? 'banner' : 'none';
}

// Read once per page load. The one thing that changes it afterwards is a new
// account signing up on this page, see restartHomeScreenGuideForNewAccount.
let guideMode: HomeScreenGuideMode = typeof window === 'undefined' ? 'none' : computeHomeScreenGuideMode();

// ---------------------------------------------------------------------------
// Blocking the spotlight tour -- the real reason this file has to run
// before React does. Rule 2 wants the full screen guide "after the
// welcome and before the spotlight tour" -- CommunityScreen's own
// tour.start() effect (see TourContext.tsx) is the one call site that
// ever starts it, so rather than racing it, this exposes one more thing
// for that same effect to wait on, exactly the way it already waits on
// memberStateSettled. Starts true only when the guide is actually about
// to show (mode === 'full'); every other mode resolves immediately, so a
// desktop or already installed session never delays the tour at all.
// ---------------------------------------------------------------------------

let tourBlockedByGuide = guideMode === 'full';
const tourBlockListeners = new Set<() => void>();

function notifyTourBlockListeners(): void {
  tourBlockListeners.forEach((listener) => listener());
}

export function isHomeScreenGuideBlockingTour(): boolean {
  return tourBlockedByGuide;
}

export function subscribeHomeScreenGuideTourBlock(listener: () => void): () => void {
  tourBlockListeners.add(listener);
  return () => {
    tourBlockListeners.delete(listener);
  };
}

// React's own tool for a value that lives outside React and can change
// between renders for reasons React didn't cause.
export function useHomeScreenGuideBlockingTour(): boolean {
  return useSyncExternalStore(subscribeHomeScreenGuideTourBlock, isHomeScreenGuideBlockingTour);
}

export function useHomeScreenGuideMode(): HomeScreenGuideMode {
  return useSyncExternalStore(subscribeHomeScreenGuideTourBlock, () => guideMode);
}

// REMIND ME LATER is remembered on the phone, not on the account. A new
// member signing up on a phone where somebody else tapped it (or in a tab
// where the guide was already closed) still gets the guide, before their tour.
export function restartHomeScreenGuideForNewAccount(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(REMIND_LATER_KEY);
  } catch {
    // Nothing was saved if storage is blocked.
  }
  guideMode = computeHomeScreenGuideMode();
  tourBlockedByGuide = guideMode === 'full';
  if (tourBlockedByGuide) claimInterruption('addToHomeScreen');
  notifyTourBlockListeners();
}

// Also claims the shared "one self launching interruption at a time" slot
// (interruptionGate.ts) the instant the guide is actually going to show,
// at this same module load moment -- before any component's own mount
// effect (the trial expiry warning, the free tier nudge) could otherwise
// win a race to claim it first. The spotlight tour itself never contests
// this: it's independently blocked from even attempting to start for as
// long as this slot is held, so there's no real conflict to resolve
// between the two, only this one guide correctly keeping everything else
// quiet while it's up.
if (tourBlockedByGuide) {
  claimInterruption('addToHomeScreen');
}

// Called once the guide (full screen, auto triggered or reopened from the
// menu) is dismissed by any real path -- I DID IT, REMIND ME LATER, or the
// corner X. Idempotent: safe to call from a manual reopen's own close too,
// where this has already long since resolved.
export function resolveHomeScreenGuideTourBlock(): void {
  releaseInterruption('addToHomeScreen');
  if (!tourBlockedByGuide) return;
  tourBlockedByGuide = false;
  notifyTourBlockListeners();
}

// TUNE UP 9, item 3: a member who taps I DID IT from an ordinary browser
// tab is about to leave it for the real home screen icon, so running the
// tour here would be wasted on a page they're about to abandon -- it
// instead runs the first time this same, not-yet-completed account opens
// the app from the real home screen icon. That needs no new state of its
// own to persist: a fresh standalone page load never blocks the tour to
// begin with (isStandaloneDisplay() -> mode 'none' -> tourBlockedByGuide
// starts false there), and TourContext's own start() gate already checks
// the account's real tour_completed_at before anything else -- so simply
// never calling resolveHomeScreenGuideTourBlock() for the rest of THIS
// session is the entire "defer" mechanism. This releases only the shared
// interruption slot (so an unrelated later popup -- the trial expiry
// warning, the free tier nudge -- isn't blocked for the rest of this
// session just because the guide itself is done showing), while
// deliberately leaving tourBlockedByGuide untouched -- the one flag that
// actually keeps the tour from starting here. Exactly one of this or
// resolveHomeScreenGuideTourBlock ever runs for a given dismissal, decided
// by which button was tapped and whether the app is already standalone.
export function keepTourBlockedThisSession(): void {
  releaseInterruption('addToHomeScreen');
}

// ---------------------------------------------------------------------------
// beforeinstallprompt -- Chrome's own real "I can install this" signal
// (desktop and Android). Captured at plain module scope, not inside a
// React effect, so it's in place the instant this module is first
// evaluated, well before the app's first real paint -- the same reasoning
// checkoutRedirectGate.ts's own module level capture already established
// for a different browser timing race. preventDefault() is required the
// moment this fires or Chrome shows its own mini infobar instead of
// leaving the decision to this app.
// ---------------------------------------------------------------------------

export type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

let bipEvent: BeforeInstallPromptEvent | null = null;
const bipListeners = new Set<() => void>();

function notifyBip(): void {
  bipListeners.forEach((listener) => listener());
}

export function getBeforeInstallPromptEvent(): BeforeInstallPromptEvent | null {
  return bipEvent;
}

export function subscribeBeforeInstallPrompt(listener: () => void): () => void {
  bipListeners.add(listener);
  return () => {
    bipListeners.delete(listener);
  };
}

export function useBeforeInstallPromptEvent(): BeforeInstallPromptEvent | null {
  return useSyncExternalStore(subscribeBeforeInstallPrompt, getBeforeInstallPromptEvent);
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    bipEvent = event as BeforeInstallPromptEvent;
    notifyBip();
  });
  // Fires the instant a real install actually completes -- clears the
  // captured prompt so a stale, already consumed one can never be offered
  // again. isStandaloneDisplay() already suppresses the whole guide at
  // that point regardless; this just keeps the captured event itself
  // honest in the rare case this page somehow keeps running afterward.
  window.addEventListener('appinstalled', () => {
    bipEvent = null;
    notifyBip();
  });
}

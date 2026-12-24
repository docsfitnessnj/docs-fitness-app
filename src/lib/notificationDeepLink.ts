// CHECKPOINT 3, item 1a: "tapping a notification opens the app straight to
// the right screen." The real URL a tapped push opens is built server
// side (supabase/functions/_shared/pushDeepLink.ts, the one place that
// decides the shape below) and always looks like
// ?notif=<kind>[&id=<id>] -- this file is this app's own client-side
// mirror of that shape, the one place that reads it back.
//
// Two separate delivery paths land here, and both have to work:
// (1) a brand new tab/window (the device had no app tab open, or the
//     member tapped while backgrounded enough that the OS opened a fresh
//     one) -- the URL param itself carries the intent, read exactly once
//     at module load time, same convention as pilatesDeepLink.ts /
//     checkoutRedirectGate.ts (before any component has rendered, so
//     there's no race between "did we see the URL yet" and the first
//     paint). Stripped immediately and persisted to sessionStorage so the
//     intent survives a sign-in redirect, mirroring pilatesDeepLink.ts's
//     own reasoning exactly.
// (2) an ALREADY OPEN tab -- public/sw.js's own notificationclick handler
//     focuses the existing window instead of opening a new one, and posts
//     the real URL to it via postMessage rather than reloading the page
//     (reloading a single-page app just to pick up a query param would be
//     needlessly disruptive) -- handled below by a real
//     navigator.serviceWorker.onmessage listener that re-parses that same
//     URL string through the identical parser the module-load path uses.
export type PushNotificationIntent = {
  kind:
    | 'class'
    | 'post'
    | 'cow'
    | 'announcement'
    | 'memberships'
    | 'community'
    // CHECKPOINT 8 TUNE UP 14, item 4 -- 'message' id present means "open
    // the member whose id this is, in Doc's own inbox"; id absent means
    // "open my own one real Message Doc thread" (the member side). Which
    // of those two a given tap means is decided by who's signed in when
    // it's read, not by anything in the URL itself.
    | 'message'
    // CHECKPOINT 8 TUNE UP 14, item 6 -- a group chat @mention. No id:
    // there's only one group chat.
    | 'groupchat';
  id?: string;
  // CHECKPOINT 8 TUNE UP 8, item 8 -- set only for a 'post' intent that
  // started life as a comment/reply/mention notification, so the opened
  // post can scroll straight to that exact comment.
  commentId?: string;
};

const SESSION_KEY = 'docsfitness.pushNotificationIntent.v1';

function parseIntentFromSearch(search: string): PushNotificationIntent | null {
  const params = new URLSearchParams(search);
  const kind = params.get('notif');
  if (
    kind !== 'class' &&
    kind !== 'post' &&
    kind !== 'cow' &&
    kind !== 'announcement' &&
    kind !== 'memberships' &&
    kind !== 'community' &&
    kind !== 'message' &&
    kind !== 'groupchat'
  ) {
    return null;
  }
  const id = params.get('id');
  const commentId = params.get('commentId');
  if (!id) return { kind };
  return commentId ? { kind, id, commentId } : { kind, id };
}

function writeSessionIntent(intent: PushNotificationIntent | null): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    if (intent) sessionStorage.setItem(SESSION_KEY, JSON.stringify(intent));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Private browsing/storage disabled — the in-memory value below still
    // covers the common case (the member never leaves this tab).
  }
}

function readSessionIntent(): PushNotificationIntent | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as PushNotificationIntent) : null;
  } catch {
    return null;
  }
}

// The full address of a notification tapped in the last few seconds, so an
// app update that reloads right then (appUpdate.ts) still lands on it.
let lastPush: { url: string; at: number } | null = null;
export function recentPushUrl(): string | null {
  return lastPush && Date.now() - lastPush.at < 15000 ? lastPush.url : null;
}

function readFromUrlOnce(): PushNotificationIntent | null {
  if (typeof window === 'undefined' || typeof window.location === 'undefined') return null;
  const intent = parseIntentFromSearch(window.location.search);
  if (!intent) return null;
  lastPush = { url: window.location.href, at: Date.now() };
  // Strip the query string immediately, same as every other query-param
  // entry point in this app (checkoutRedirect.ts, pilatesDeepLink.ts) — a
  // later refresh shouldn't replay this.
  window.history.replaceState({}, '', window.location.pathname + window.location.hash);
  return intent;
}

let currentIntent: PushNotificationIntent | null = readFromUrlOnce();
if (currentIntent) writeSessionIntent(currentIntent);

export function hasPushNotificationIntent(): boolean {
  return currentIntent !== null || readSessionIntent() !== null;
}

// Consumes and clears the intent in one step — once read, it's gone,
// exactly like consumePilatesBookingIntent(), so a later, unrelated visit
// in the same tab never re-fires it.
export function consumePushNotificationIntent(): PushNotificationIntent | null {
  const intent = currentIntent ?? readSessionIntent();
  currentIntent = null;
  writeSessionIntent(null);
  return intent;
}

// CHECKPOINT 3 TUNE UP 3: the NOTIFICATIONS inbox's own row tap already
// has the exact short code every real push was built from sitting right
// there in the row it's displaying (notifications.url, migration_058 --
// the identical column push_outbox.url already carried, read straight
// off the real row rather than round tripped through a URL at all). This
// mirrors buildPushDeepLinkUrl's own switch (supabase/functions/_shared/
// pushDeepLink.ts) by hand, kept in sync the same documented way APP_URL
// itself is across this Deno/React Native boundary -- so tapping an inbox
// row opens the exact same destination a real push tap already would.
export function parsePushUrlCode(code: string | null | undefined): PushNotificationIntent {
  if (!code) return { kind: 'community' };
  const [kind, id] = code.split(':');
  switch (kind) {
    case 'cow':
      return { kind: 'cow' };
    case 'class':
      return { kind: 'class' };
    case 'memberships':
      return { kind: 'memberships' };
    case 'post': {
      // A comment/reply/mention notification's own code is
      // "post:<postId>:<commentId>" -- split(':') above only ever keeps
      // the first two parts, so the real id segment (the part after the
      // first colon) still needs its own split for the commentId.
      if (!id) return { kind: 'community' };
      const rest = code.split(':').slice(1).join(':');
      const [postId, commentId] = rest.split(':');
      return commentId ? { kind: 'post', id: postId, commentId } : { kind: 'post', id: postId };
    }
    case 'announcement':
      return id ? { kind: 'announcement', id } : { kind: 'community' };
    case 'message':
      // CHECKPOINT 8 TUNE UP 14, item 4 -- "message" (no id) is a
      // member's own thread; "message:<memberId>" is Doc's own, scoped to
      // that exact member. App.tsx's own dispatcher decides which real
      // screen either shape opens based on who's actually signed in.
      return id ? { kind: 'message', id } : { kind: 'message' };
    case 'groupchat':
      return { kind: 'groupchat' };
    default:
      return { kind: 'community' };
  }
}

// Path (2) above — an already-open tab, told about a fresh tap via
// public/sw.js's own client.postMessage({type:'docsfitness-notification-
// click', url}). Re-parses that real URL's own query string through the
// identical parser the module-load path uses, then hands it to whichever
// listener (App.tsx's own one-shot consumer effect) is currently
// registered — the exact same shape useGroupChatUnread.ts and friends
// already use for "something outside React happened, tell the one
// component that cares."
type Listener = (intent: PushNotificationIntent) => void;
let liveListener: Listener | null = null;

export function setPushNotificationLiveListener(listener: Listener | null): void {
  liveListener = listener;
}

if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
  navigator.serviceWorker.addEventListener('message', (event) => {
    const data = event.data as { type?: string; url?: string } | undefined;
    if (!data || data.type !== 'docsfitness-notification-click' || !data.url) return;
    let intent: PushNotificationIntent | null = null;
    try {
      intent = parseIntentFromSearch(new URL(data.url).search);
    } catch {
      intent = null;
    }
    if (!intent) return;
    lastPush = { url: data.url, at: Date.now() };
    if (liveListener) {
      liveListener(intent);
    } else {
      // No listener registered yet (a tap landing before the app has
      // fully mounted its own consumer) — fall back to the same
      // sessionStorage path a fresh page load would use, so the intent
      // isn't lost, just deferred to the next consumer-effect run.
      currentIntent = intent;
      writeSessionIntent(intent);
    }
  });
}

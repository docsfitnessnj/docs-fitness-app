// CHECKPOINT 3: REAL PUSH NOTIFICATIONS, item 1a. Standard Web Push --
// this file only ever reacts to a `push` event and a `notificationclick`
// event; it has no other job (no asset caching, no offline mode). It is
// registered at a path relative to this page (see public/index.html's own
// inline registration script, right before </body>), which is exactly
// why every path below (the icon files, and every deep link URL this
// handles) is written relative to THIS file's own location rather than
// hardcoded to a site root -- on GitHub Pages this file is served at
// /docs-fitness-app/sw.js, so a relative 'icon-192.png' here already
// resolves to /docs-fitness-app/icon-192.png, the exact file
// manifest.json's own icons array already points at.

self.addEventListener('install', function (event) {
  // Take over immediately rather than waiting for every open tab to
  // close first -- this worker has no cached assets of its own that an
  // old tab could be relying on, so there's no real migration risk.
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(self.clients.claim());
});

// A push service delivers the exact bytes send-push (the one real sender,
// supabase/functions/send-push/index.ts) encrypted -- already decrypted
// by the browser itself before this handler ever sees it. The payload is
// always {title, body, url, badge} JSON, with `url` already the real,
// absolute deep link to open (built server side by
// supabase/functions/_shared/pushDeepLink.ts), never the short internal
// code that URL started as. `badge` (CHECKPOINT 3 TUNE UP 1, item 1) is
// the member's own real, current unread count, read live by send-push --
// this worker never computes or tracks it itself, only ever displays
// whatever number the server already decided.
self.addEventListener('push', function (event) {
  var payload = { title: "Doc's Fitness", body: '', url: self.registration.scope, badge: null };
  try {
    if (event.data) {
      var parsed = event.data.json();
      payload.title = parsed.title || payload.title;
      payload.body = parsed.body || payload.body;
      payload.url = parsed.url || payload.url;
      if (typeof parsed.badge === 'number') {
        payload.badge = parsed.badge;
      }
    }
  } catch (e) {
    // Not valid JSON -- fall back to the plain defaults above rather than
    // showing nothing at all.
  }

  var showPromise = self.registration.showNotification(payload.title, {
    body: payload.body,
    icon: 'icon-192.png',
    badge: 'icon-192.png',
    data: { url: payload.url },
  });

  // The standard Badging API -- works on iPhone for a home screen web app
  // (iOS 16.4+) and on supported Android/desktop browsers; item 1's own
  // "where it is not supported, do nothing and never throw." The 'in'
  // check alone covers "not supported" (the call is never even attempted
  // there); the try/catch is pure defense in depth for a platform that
  // declares the method but still throws on some unexpected input --
  // either way this can never fail the notification itself, which is why
  // it's a second, independent promise in the same Promise.all below
  // rather than chained onto showPromise.
  var badgePromise = Promise.resolve();
  if (typeof payload.badge === 'number' && typeof navigator !== 'undefined' && 'setAppBadge' in navigator) {
    try {
      badgePromise = navigator.setAppBadge(payload.badge).catch(function () {});
    } catch (e) {
      badgePromise = Promise.resolve();
    }
  }

  event.waitUntil(Promise.all([showPromise, badgePromise]));
});

// Tapping the notification should open the app straight to the right
// screen (item 1a's own exact wording) -- if a tab showing this app is
// already open, focus it and hand the real URL to
// src/lib/notificationDeepLink.ts's own postMessage listener (so a
// single-page app that's already running doesn't have to reload to pick
// up a new deep link); otherwise open a brand new window/tab at that URL,
// where the app's own module-load-time deep link reader (the same
// pattern src/lib/pilatesDeepLink.ts already established) picks it up on
// first load instead.
self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var url = (event.notification.data && event.notification.data.url) || self.registration.scope;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (var i = 0; i < clientList.length; i++) {
        var client = clientList[i];
        if (client.url.indexOf(self.registration.scope) === 0 && 'focus' in client) {
          client.postMessage({ type: 'docsfitness-notification-click', url: url });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(url);
      }
    })
  );
});

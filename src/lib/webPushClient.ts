import { supabase } from './supabaseClient';
import { isPushSupported } from './pushGate';

// CHECKPOINT 3, item 1a/1b: the browser half of standard Web Push --
// subscribing this exact device and saving the subscription in
// push_subscriptions (one row per device, keyed on the subscription's own
// endpoint, see migration_054.sql). The server never generates a
// subscription; it only ever reads the ones the browser itself creates
// here, with PushManager.subscribe()'s applicationServerKey set to the
// real VAPID public key fetched fresh from get-vapid-public-key
// (item 2b -- never hardcoded in this bundle).

function urlBase64ToUint8Array(base64url: string): Uint8Array {
  const padding = '='.repeat((4 - (base64url.length % 4)) % 4);
  const base64 = (base64url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}

export type EnablePushResult = { ok: boolean; error?: string };

// Must be called directly from a real tap handler -- item 8c's own hard
// rule, since Notification.requestPermission() only ever shows the real
// browser prompt when it's invoked synchronously inside a user gesture;
// called from anywhere else (an effect, a timer) it's either silently
// ignored or auto-denied by the browser itself.
export async function enablePushNotifications(userId: string): Promise<EnablePushResult> {
  if (!isPushSupported()) {
    return { ok: false, error: 'Push notifications are not available in this browser.' };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return { ok: false, error: 'denied' };
  }

  const registration = await navigator.serviceWorker.ready;

  const { data: keyData, error: keyError } = await supabase.functions.invoke('get-vapid-public-key');
  if (keyError || !keyData?.publicKey) {
    return { ok: false, error: 'Push notifications are not set up yet. Try again later.' };
  }

  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    try {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        // The DOM lib's own BufferSource type wants a Uint8Array<ArrayBuffer>
        // specifically; a plain `new Uint8Array(n)` is typed more loosely
        // (Uint8Array<ArrayBufferLike>) under TS's own current lib.dom.d.ts
        // generics. Always a real Uint8Array at runtime either way -- this
        // is purely a type-level mismatch between two TS lib versions, not
        // a real bug, so a narrow cast here is correct.
        applicationServerKey: urlBase64ToUint8Array(keyData.publicKey) as BufferSource,
      });
    } catch {
      return { ok: false, error: "Couldn't turn on notifications. Try again." };
    }
  }

  const json = subscription.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    return { ok: false, error: "Couldn't turn on notifications. Try again." };
  }

  const { error: upsertError } = await supabase.from('push_subscriptions').upsert(
    {
      user_id: userId,
      endpoint: json.endpoint,
      p256dh: json.keys.p256dh,
      auth: json.keys.auth,
      user_agent: navigator.userAgent,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'endpoint' }
  );
  if (upsertError) {
    return { ok: false, error: "Couldn't save this device. Try again." };
  }

  return { ok: true };
}

// Unsubscribes THIS device only -- other devices on the same account keep
// their own subscriptions untouched.
export async function disablePushNotifications(): Promise<void> {
  if (!isPushSupported()) return;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    if (!subscription) return;
    const endpoint = subscription.endpoint;
    await subscription.unsubscribe();
    await supabase.from('push_subscriptions').delete().eq('endpoint', endpoint);
  } catch {
    // Best effort -- worst case this device's own now-stale subscription
    // gets cleaned up server side the next time a send to it 404s/410s
    // (see send-push/index.ts's own `gone` handling).
  }
}

// Item 8f's own "notifications ON for this device, or OFF" status line --
// true only when BOTH the OS-level permission is granted AND this
// specific device genuinely has a live subscription recorded.
export async function isThisDeviceSubscribed(): Promise<boolean> {
  if (!isPushSupported()) return false;
  if (Notification.permission !== 'granted') return false;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    return !!subscription;
  } catch {
    return false;
  }
}

// CHECKPOINT 3 TUNE UP 1, item 4: "when the member opens the app (or
// brings it back to the front), reset their count to 0 on the server and
// clear the badge." Called from App.tsx on sign in and on every real
// visibilitychange -> visible. The server write (reset_unread_
// notification_count, migration_055) and the local clearAppBadge() are
// two independent, best-effort steps -- a failure in either one is never
// surfaced to the member (there is nothing useful to show for "couldn't
// clear a badge"), and neither can ever throw out of this function:
// clearAppBadge is guarded by the exact same 'in navigator' + try/catch
// shape sw.js's own setAppBadge call already uses, for the identical
// "do nothing where unsupported, never throw" rule.
export async function resetUnreadNotificationBadge(): Promise<void> {
  try {
    await supabase.rpc('reset_unread_notification_count');
  } catch {
    // Best effort -- the next real open/foreground tries again.
  }

  if (typeof navigator !== 'undefined' && 'clearAppBadge' in navigator) {
    try {
      await (navigator as unknown as { clearAppBadge: () => Promise<void> }).clearAppBadge();
    } catch {
      // Not every platform that declares the method actually honors it
      // cleanly -- never let this bubble up either way.
    }
  }
}

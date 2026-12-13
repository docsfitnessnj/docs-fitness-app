import { showAlert } from './alert';
import { getNotificationPermission, isPushSupported } from './pushGate';
import { enablePushNotifications } from './webPushClient';

// CHECKPOINT 3, item 8: "do not ask on first open" -- this is the ONE
// shared function behind both real asking moments (item 8a, right after a
// member's first class booking; item 8b, right after I DID IT in the Add
// To Home Screen guide), so there is exactly one place deciding whether
// it's even appropriate to ask at all. A no-op whenever push genuinely
// isn't available in the CURRENT context (desktop without push support,
// or an iPhone still sitting in an ordinary Safari tab that hasn't been
// added to the home screen yet -- see pushGate.ts's own isPushSupported)
// or whenever the browser has already recorded an answer either way
// (granted or denied) -- item 8's own "do not ask on first open" is about
// more than timing; asking again after the member already answered once
// would just be annoying, and the real browser permission UI itself
// refuses to re-prompt once denied anyway.
//
// The TURN ON NOTIFICATIONS button's own onPress is itself a direct tap
// handler (AlertHost.tsx renders every button as a real Pressable calling
// button.onPress synchronously) -- item 8c's own hard rule that the real
// permission prompt only ever fires from a tap on this app's own button,
// satisfied here the same way Settings' own TURN ON NOTIFICATIONS button
// already satisfies it.
export function maybeShowPushPermissionPrompt(userId: string): void {
  if (!isPushSupported()) return;
  if (getNotificationPermission() !== 'default') return;

  showAlert('Want A Reminder Before Class?', undefined, [
    { text: 'NOT NOW', style: 'cancel' },
    {
      text: 'TURN ON NOTIFICATIONS',
      onPress: () => {
        enablePushNotifications(userId);
      },
    },
  ]);
}

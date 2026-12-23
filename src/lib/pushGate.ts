// CHECKPOINT 3: real push notifications -- plain, read-anytime capability
// and permission detection. Deliberately holds no React state of its own;
// every function here is a fresh, synchronous read, called whenever a
// component needs the current answer (there is no reliable, standard,
// cross-browser "permission changed" event to subscribe to the way
// homeScreenGuideGate.ts's beforeinstallprompt listener can, so this
// doesn't pretend to offer one).
import { detectHomeScreenGuidePlatform, isStandaloneDisplay } from './homeScreenGuideGate';

// Standard Web Push support -- serviceWorker + PushManager + Notification
// all have to exist. This naturally, correctly reads false on an iPhone
// in an ordinary Safari tab that hasn't been added to the home screen yet
// (iOS deliberately has no PushManager outside standalone mode, even
// though Notification/serviceWorker both already exist there) -- no
// separate iOS-specific capability check is needed for that distinction,
// only needsHomeScreenToEnablePush() below to explain WHY, for the one
// platform where "not supported, yet" has a real, actionable fix.
export function isPushSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export type NotificationPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

export function getNotificationPermission(): NotificationPermissionState {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission;
}

// Item 8d: iPhone, in an ordinary browser tab, not yet added to the home
// screen -- the one case where "push isn't available right now" has a
// real fix this app can point at directly (iOS 16.4+ Safari turns on the
// whole Push API the instant the page is running from the home screen).
export function needsHomeScreenToEnablePush(): boolean {
  if (isPushSupported()) return false;
  if (isStandaloneDisplay()) return false;
  const platform = detectHomeScreenGuidePlatform();
  return platform === 'iosSafari' || platform === 'iosOther';
}

// Item 1c/4: the eight server-backed switches, one real jsonb column
// (profiles.push_prefs, migration_054.sql) rather than eight separate
// boolean columns -- they're always read/written together as one
// settings panel nowhere else, which is the documented, deliberate
// reason this round departs from this codebase's usual one-boolean-
// column-per-toggle convention. Defaults mirror the migration's own
// jsonb_build_object(...) exactly -- every switch on except New WOD
// Posted (item 4's own explicit "OFF by default").
export type PushPrefKey =
  | 'class_reminders'
  | 'class_changes'
  | 'replies'
  | 'mentions'
  | 'messages'
  | 'trial_ending'
  | 'new_cow'
  | 'announcements'
  | 'new_wod';

export type PushPrefs = Record<PushPrefKey, boolean>;

export const DEFAULT_PUSH_PREFS: PushPrefs = {
  class_reminders: true,
  class_changes: true,
  replies: true,
  mentions: true,
  messages: true,
  trial_ending: true,
  new_cow: true,
  announcements: true,
  new_wod: false,
};

// Item 1c's own "carry over any choices already saved on the device" --
// the OLD, local-storage-only NotificationPrefs shape SettingsScreen.tsx
// used before this round, mapped onto the five keys it actually had an
// equivalent for. class_changes/mentions/announcements have no prior
// local equivalent at all and simply keep their server defaults.
type LegacyLocalNotificationPrefs = {
  newWod?: boolean;
  newChallenge?: boolean;
  commentsOnMyPosts?: boolean;
  classReminders?: boolean;
  trialEnding?: boolean;
};

export function mergeLegacyLocalPrefs(serverPrefs: PushPrefs, legacy: LegacyLocalNotificationPrefs | null): PushPrefs {
  if (!legacy) return serverPrefs;
  const merged = { ...serverPrefs };
  if (typeof legacy.newWod === 'boolean') merged.new_wod = legacy.newWod;
  if (typeof legacy.newChallenge === 'boolean') merged.new_cow = legacy.newChallenge;
  if (typeof legacy.commentsOnMyPosts === 'boolean') merged.replies = legacy.commentsOnMyPosts;
  if (typeof legacy.classReminders === 'boolean') merged.class_reminders = legacy.classReminders;
  if (typeof legacy.trialEnding === 'boolean') merged.trial_ending = legacy.trialEnding;
  return merged;
}

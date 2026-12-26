import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ModalHeader } from '../components/ModalHeader';
import { useAuth } from '../context/AuthContext';
import { MembershipTier, planLabel, useMembership } from '../context/MembershipContext';
import { useProfile } from '../context/ProfileContext';
import { requestAppReset } from '../lib/appReset';
import { showAlert } from '../lib/alert';
import { openBillingPortal } from '../lib/stripeCheckout';
import { clearAppStorage } from '../lib/storage';
import { clearGroupChatCache } from '../lib/useGroupChat';
import { clearDocsInboxCache } from '../lib/docsInboxCache';
import { colors, fonts } from '../theme';
import { getNotificationPermission, isPushSupported, needsHomeScreenToEnablePush, PushPrefKey } from '../lib/pushGate';
import { disablePushNotifications, enablePushNotifications, isThisDeviceSubscribed } from '../lib/webPushClient';

type Props = {
  visible: boolean;
  onClose: () => void;
  onOpenMemberships: () => void;
  onOpenProfile: () => void;
  // CHECKPOINT 3, item 8d: the "add to home screen to turn on
  // notifications" line's own button — opens the SAME full screen guide
  // the hamburger menu's own row and the one-time auto-prompts (item 8a/
  // 8b) all share, threaded down from App.tsx exactly like
  // onOpenMemberships above.
  onOpenAddToHomeScreen: () => void;
};

// Item 4/9: the eight real, server-backed switches (profiles.push_prefs —
// see pushGate.ts/ProfileContext.tsx), Doc's own plain-words copy, short
// enough a 10 year old would understand every one. Order follows the
// brief's own list exactly, with New WOD Posted (the one OFF by default)
// kept last.
const NOTIFICATION_ROWS: { key: PushPrefKey; label: string; subtext: string }[] = [
  { key: 'class_reminders', label: 'Class Reminders', subtext: 'A heads up before a class you booked.' },
  { key: 'class_changes', label: 'Class Canceled or Changed', subtext: 'If a class you booked is canceled or moves.' },
  { key: 'replies', label: 'Replies', subtext: 'When someone replies to your post or comment.' },
  { key: 'mentions', label: 'Mentions', subtext: 'When someone tags your name in a post, a comment, or the group chat.' },
  { key: 'messages', label: 'Messages', subtext: 'When you get a direct message with Doc.' },
  { key: 'trial_ending', label: 'Trial Ending', subtext: 'A heads up before your trial runs out.' },
  { key: 'new_cow', label: 'New Challenge Of The Week', subtext: 'Once, when the new COW goes live.' },
  { key: 'announcements', label: 'Announcements From Doc', subtext: 'Closures, snow days, and big news.' },
  { key: 'new_wod', label: 'New WOD Posted', subtext: "Doc's Workout of the Day is up." },
];

// Tiers with an actual paid or trial plan to manage. Expired-free accounts
// see a simple "view plans" prompt instead of the full block.
const MANAGEABLE_TIERS: MembershipTier[] = [
  'trial',
  'online_paid',
  'founding_50',
  'in_person_unlimited',
  'ten_pack',
  'drop_in',
];

function formatDate(d: Date): string {
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

function Toggle({ on }: { on: boolean }) {
  return (
    <View style={[styles.track, on && styles.trackOn]}>
      <View style={[styles.thumb, on && styles.thumbOn]} />
    </View>
  );
}

export function SettingsScreen({ visible, onClose, onOpenMemberships, onOpenProfile, onOpenAddToHomeScreen }: Props) {
  const membership = useMembership();
  const { user, signOut: authSignOut } = useAuth();
  const {
    showTomorrowsWorkout,
    setShowTomorrowsWorkout,
    newsletterOptIn,
    setNewsletterOptIn,
    weeklyEmailOptIn,
    setWeeklyEmailOptIn,
    pushPrefs,
    setPushPref,
  } = useProfile();
  const [cancelStage, setCancelStage] = useState<'none' | 'confirmed'>('none');
  const [openingPortal, setOpeningPortal] = useState(false);
  // Every tier with a REAL Stripe subscription behind it — online
  // monthly/annual/founding, and (Stripe round two) in-person Monthly
  // Unlimited — cancels (and card updates) through the real billing
  // portal, never the old locally-simulated "schedule a cancellation"
  // flow, which would leave a member thinking they'd canceled while
  // Stripe kept billing them. 10 Class Pack and Drop In aren't
  // subscriptions at all (nothing to cancel — a pack just expires, and
  // Drop In never recurs), so they keep the original simulated flow,
  // which here is purely cosmetic bookkeeping, not a real cancellation.
  const hasRealSubscription =
    membership.tier === 'trial' ||
    membership.tier === 'online_paid' ||
    membership.tier === 'founding_50' ||
    membership.tier === 'in_person_unlimited';

  // CHECKPOINT 3, item 8f: a plain, freshly-read snapshot of this ONE
  // device's own real permission/subscription state — refreshed on mount
  // (this screen fully unmounts via ScreenOverlay's own `!visible` early
  // return whenever it's closed, see App.tsx, so "on mount" already means
  // "every time this screen opens") and again right after a real enable
  // attempt. There is no standard, reliable cross-browser event to
  // subscribe to for "permission changed," so this is a read, not a
  // subscription — see pushGate.ts's own top comment.
  const [permission, setPermission] = useState(getNotificationPermission());
  const [deviceSubscribed, setDeviceSubscribed] = useState(false);
  const [enablingPush, setEnablingPush] = useState(false);
  const pushSupported = isPushSupported();
  const needsHomeScreen = needsHomeScreenToEnablePush();

  useEffect(() => {
    let cancelled = false;
    setPermission(getNotificationPermission());
    isThisDeviceSubscribed().then((subscribed) => {
      if (!cancelled) setDeviceSubscribed(subscribed);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Item 8c: this is itself a direct tap handler, so the real browser
  // permission prompt is allowed to fire from it — Settings is a third,
  // always-available way to turn notifications on, alongside the two
  // one-time auto-prompts (item 8a/8b).
  const handleEnablePush = async () => {
    if (!user) return;
    setEnablingPush(true);
    const result = await enablePushNotifications(user.id);
    setEnablingPush(false);
    setPermission(getNotificationPermission());
    setDeviceSubscribed(await isThisDeviceSubscribed());
    if (!result.ok && result.error && result.error !== 'denied') {
      showAlert("Couldn't Turn On Notifications", result.error);
    }
  };

  if (!visible) return null;

  const effectiveDate =
    membership.tier === 'trial' ? membership.trialEndsAt : membership.planRenewsAt;

  // Ends the real Supabase session (so a reload won't sign back in), then
  // wipes every docsfitness.* localStorage key (simulated membership,
  // badges, workout logs, the tour-completed flag, notification prefs —
  // everything local, not just membership) and remounts the whole provider
  // tree (App.tsx's resetKey) so every context re-initializes from its own
  // default state in one move — see clearAppStorage and appReset.ts for why
  // that's more reliable than calling each context's own reset
  // individually. clearGroupChatCache / clearDocsInboxCache are the two
  // exceptions that aren't React state at all (see useGroupChat.ts /
  // docsInboxCache.ts) so a remount alone can't clear either one.
  // Lands back on the pre-signup About page since AuthContext's session is
  // now null (see MembershipContext's signedUp).
  //
  // CHECKPOINT 3: disablePushNotifications() runs FIRST, still fully
  // signed in -- it has to, since the real DELETE against
  // push_subscriptions is RLS-gated on `user_id = auth.uid()` (migration_
  // 054.sql), which authSignOut() would otherwise tear down before that
  // request ever lands. Without this, this one device's own subscription
  // row would keep pointing at the account that just signed out, and a
  // real push meant for them could still land on this device -- a real
  // privacy gap on a shared or reused device, not just stale local state.
  // Best effort either way (same as every other call this function
  // already makes), so a failed unsubscribe can never block signing out.
  const confirmSignOut = () => {
    showAlert("Sign out of Doc's Fitness?", undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: () => {
          disablePushNotifications().finally(() => {
            authSignOut();
            clearAppStorage();
            clearGroupChatCache();
            clearDocsInboxCache();
            requestAppReset();
          });
        },
      },
    ]);
  };

  const openPortal = async () => {
    setOpeningPortal(true);
    const { error } = await openBillingPortal();
    setOpeningPortal(false);
    if (error) showAlert("Couldn't Open Billing", error);
  };

  const handleCancelRequest = () => {
    if (hasRealSubscription) {
      // Stripe's own hosted portal already has its own cancel confirmation
      // — no need for a second one in-app first.
      openPortal();
      return;
    }
    const dateLine = effectiveDate ? `You'll keep access until ${formatDate(effectiveDate)}.` : '';
    showAlert('Are You Sure You Want To Cancel?', dateLine, [
      { text: 'KEEP MY MEMBERSHIP', style: 'cancel' },
      {
        text: 'CONFIRM CANCELLATION',
        style: 'destructive',
        onPress: () => {
          membership.requestCancellation();
          setCancelStage('confirmed');
        },
      },
    ]);
  };

  if (cancelStage === 'confirmed') {
    return (
      <View style={styles.container}>
        <ModalHeader title="SETTINGS & NOTIFICATIONS" onBack={onClose} backTestID="close-settings" />
        <View style={styles.cancelConfirmWrap}>
          <Text style={styles.cancelConfirmTitle}>MEMBERSHIP CANCELLATION SCHEDULED</Text>
          <Text style={styles.cancelConfirmBody}>
            {effectiveDate
              ? `You'll keep full access until ${formatDate(effectiveDate)}. After that, your membership won't renew.`
              : "Your membership won't renew after the current period."}
          </Text>
          <Text style={styles.cancelConfirmBody}>
            A confirmation email and a note to Doc are on their way (wired in during the backend round).
          </Text>
          <Pressable
            style={styles.keepButton}
            onPress={() => {
              membership.keepMembership();
              setCancelStage('none');
            }}
            testID="undo-cancellation"
          >
            <Text style={styles.keepButtonText}>ACTUALLY, KEEP MY MEMBERSHIP</Text>
          </Pressable>
          <Pressable style={styles.doneButton} onPress={onClose} testID="cancel-confirm-done">
            <Text style={styles.doneButtonText}>DONE</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ModalHeader title="SETTINGS & NOTIFICATIONS" onBack={onClose} backTestID="close-settings" />

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <View style={[styles.rowGroup, styles.profileGroup]}>
          <Pressable style={[styles.row, styles.rowLast]} onPress={onOpenProfile} testID="settings-profile">
            <View style={{ flex: 1 }}>
              <Text style={styles.rowLabel}>PROFILE</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </Pressable>
        </View>

        <Text style={styles.sectionHeading}>MEMBERSHIP</Text>
        {/* CHECKPOINT 8 TUNE UP 4, item 3 -- a real admin account's own
            dev preview tier (membership.tier) is a device local, simulated
            value used to QA every OTHER tier's own screens; it is never a
            real Stripe plan for this account, and the real subscriptions
            table is never even read to derive membership.tier for an
            admin (MembershipContext's own tier derivation always returns
            simulatedTier when realAdmin is true, confirmed directly by
            reading it). membership.realAdmin is the one flag that's
            always true for the real account regardless of whatever tier
            is currently being previewed, so a real admin sees ADMIN here
            with nothing to change or cancel -- never CHANGE PLAN, never
            MANAGE / CANCEL, since there is no real membership behind it
            to manage. This branch takes priority over the ordinary
            MANAGEABLE_TIERS check below and is scoped to this one card
            only; Memberships and every other dev preview dependent
            screen are untouched. */}
        {membership.realAdmin ? (
          <View style={styles.membershipCard} testID="settings-admin-plan">
            <Text style={styles.planLabel}>CURRENT PLAN</Text>
            <Text style={styles.planValue}>{planLabel('admin')}</Text>
          </View>
        ) : MANAGEABLE_TIERS.includes(membership.tier) ? (
          <View style={styles.membershipCard}>
            <Text style={styles.planLabel}>CURRENT PLAN</Text>
            <Text style={styles.planValue}>{planLabel(membership.tier)}</Text>

            {membership.tier === 'trial' && membership.trialEndsAt && (
              <Text style={styles.planMeta}>Trial ends {formatDate(membership.trialEndsAt)}</Text>
            )}
            {membership.planRenewsAt && (
              <Text style={styles.planMeta}>
                {membership.cancellationRequested ? 'Access ends' : 'Renews'} {formatDate(membership.planRenewsAt)}
              </Text>
            )}
            {membership.tier === 'ten_pack' && (
              <Text style={styles.planMeta}>{membership.tenPackClassesRemaining ?? 0} classes remaining</Text>
            )}
            {membership.cancellationRequested && (
              <Text style={styles.cancelFlag}>CANCELLATION SCHEDULED</Text>
            )}

            {/* A 10 Class Pack is an ADDITION, never a replacement for
                whatever plan is already shown above — this is the stacked
                case: an active pack on top of a real plan (tier is already
                reporting that plan, not 'ten_pack', so the block above
                never shows it). Purely informational: Manage/Cancel below
                still only ever acts on the subscription. */}
            {membership.hasActivePack && membership.tier !== 'ten_pack' && (
              <View style={styles.packStackRow} testID="settings-pack-stack">
                <Text style={styles.packStackLabel}>10 CLASS PACK</Text>
                <Text style={styles.packStackMeta}>
                  {membership.tenPackClassesRemaining ?? 0} classes left
                  {membership.tenPackExpiresAt ? ` · expires ${formatDate(membership.tenPackExpiresAt)}` : ''}
                </Text>
              </View>
            )}

            <View style={styles.membershipButtonRow}>
              <Pressable style={styles.changePlanButton} onPress={onOpenMemberships} testID="settings-change-plan">
                <Text style={styles.changePlanButtonText}>CHANGE PLAN</Text>
              </Pressable>
              {!membership.cancellationRequested && membership.tier !== 'drop_in' && (
                <Pressable
                  style={styles.cancelButton}
                  onPress={handleCancelRequest}
                  disabled={openingPortal}
                  testID="settings-cancel-membership"
                >
                  {openingPortal ? (
                    <ActivityIndicator color={colors.textMuted} />
                  ) : (
                    <Text style={styles.cancelButtonText}>{hasRealSubscription ? 'MANAGE / CANCEL' : 'CANCEL MEMBERSHIP'}</Text>
                  )}
                </Pressable>
              )}
            </View>
          </View>
        ) : (
          <View style={styles.membershipCard}>
            <Text style={styles.planValue}>No Active Plan</Text>
            <Text style={styles.planMeta}>Join to unlock full access to the app.</Text>
            <Pressable style={styles.changePlanButton} onPress={onOpenMemberships} testID="settings-view-plans">
              <Text style={styles.changePlanButtonText}>VIEW PLANS</Text>
            </Pressable>
          </View>
        )}

        <Text style={[styles.sectionHeading, styles.sectionHeadingSpaced]}>NOTIFICATIONS</Text>

        {/* Item 8d/8e/8f: this device's own real status, computed fresh
            above — never a toggle itself, since whether notifications work
            on THIS device is a browser/OS fact, not a preference. The
            eight switches below still always render regardless of this
            device's own status: they're the member's real, server-side
            preference, which matters even on a device that can't receive
            push at all right now (another one of the member's own devices
            still reads it). */}
        <View style={styles.deviceStatusCard} testID="notif-device-status">
          {needsHomeScreen ? (
            <>
              <Text style={styles.deviceStatusTextOff}>Add Doc's to your home screen to turn on notifications.</Text>
              <Pressable style={styles.enableButton} onPress={onOpenAddToHomeScreen} testID="notif-add-to-home-screen-redirect">
                <Text style={styles.enableButtonText}>GET STARTED</Text>
              </Pressable>
            </>
          ) : !pushSupported ? (
            <Text style={styles.deviceStatusTextOff} testID="notif-device-status-unsupported">
              Notifications aren't supported in this browser.
            </Text>
          ) : deviceSubscribed ? (
            <Text style={styles.deviceStatusTextOn} testID="notif-device-status-on">
              Notifications are on for this device.
            </Text>
          ) : permission === 'denied' ? (
            <>
              <Text style={styles.deviceStatusTextOff} testID="notif-device-status-off">
                Notifications are off for this device.
              </Text>
              <Text style={styles.deviceStatusHelp}>
                You turned off notifications for Doc's in your device settings. To turn them back on, find Doc's in your
                phone's notification settings and allow notifications, then come back here.
              </Text>
            </>
          ) : (
            <>
              <Text style={styles.deviceStatusTextOff} testID="notif-device-status-off">
                Notifications are off for this device.
              </Text>
              <Pressable
                style={styles.enableButton}
                onPress={handleEnablePush}
                disabled={enablingPush}
                testID="notif-enable-button"
              >
                {enablingPush ? (
                  <ActivityIndicator color={colors.white} />
                ) : (
                  <Text style={styles.enableButtonText}>TURN ON NOTIFICATIONS</Text>
                )}
              </Pressable>
            </>
          )}
        </View>

        <View style={styles.rowGroup}>
          {NOTIFICATION_ROWS.map((row, i) => (
            <Pressable
              key={row.key}
              style={[styles.row, i === NOTIFICATION_ROWS.length - 1 && styles.rowLast]}
              onPress={() => setPushPref(row.key, !pushPrefs[row.key])}
              testID={`notif-toggle-${row.key}`}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.rowLabel}>{row.label}</Text>
                <Text style={styles.rowSubtext}>{row.subtext}</Text>
              </View>
              <Toggle on={pushPrefs[row.key]} />
            </Pressable>
          ))}
        </View>

        <Text style={[styles.sectionHeading, styles.sectionHeadingSpaced]}>EMAIL</Text>
        <View style={styles.rowGroup}>
          <Pressable
            style={styles.row}
            onPress={() => setNewsletterOptIn(!newsletterOptIn)}
            testID="newsletter-toggle"
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.rowLabel}>The Weekly Kettlebell</Text>
              <Text style={styles.rowSubtext}>Doc's weekly newsletter, straight to your inbox.</Text>
            </View>
            <Toggle on={newsletterOptIn} />
          </Pressable>
          <Pressable
            style={[styles.row, styles.rowLast]}
            onPress={() => setWeeklyEmailOptIn(!weeklyEmailOptIn)}
            testID="weekly-email-toggle"
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.rowLabel}>The Sunday Drop</Text>
              <Text style={styles.rowSubtext}>A heads up every Sunday night when the new week drops.</Text>
            </View>
            <Toggle on={weeklyEmailOptIn} />
          </Pressable>
        </View>

        {membership.tier === 'in_person_unlimited' && (
          <>
            <Text style={[styles.sectionHeading, styles.sectionHeadingSpaced]}>IN PERSON</Text>
            <View style={styles.rowGroup}>
              <Pressable
                style={[styles.row, styles.rowLast]}
                onPress={() => setShowTomorrowsWorkout(!showTomorrowsWorkout)}
                testID="show-tomorrows-workout-toggle"
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowLabel}>Show Tomorrow's Workout</Text>
                  <Text style={styles.rowSubtext}>
                    See what is coming tomorrow, or keep it a surprise until the day of.
                  </Text>
                </View>
                <Toggle on={showTomorrowsWorkout} />
              </Pressable>
            </View>
          </>
        )}

        <Text style={[styles.sectionHeading, styles.sectionHeadingSpaced]}>ACCOUNT</Text>
        <View style={styles.rowGroup}>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowLabel}>Email</Text>
              <Text style={styles.rowSubtext}>{membership.email ?? 'Not signed in with an email'}</Text>
            </View>
          </View>
          <Pressable style={[styles.row, styles.rowLast]} onPress={confirmSignOut} testID="sign-out">
            <Text style={styles.signOutText}>SIGN OUT</Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  // No paddingTop here -- ScreenOverlay's own fill (topBasePadding={60})
  // provides it as a single additive source with the real top inset. See
  // AGENTS.md's "Web safe-area insets always report zero" writeup.
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  body: {
    paddingHorizontal: 20,
    paddingBottom: 40,
  },
  sectionHeading: {
    color: colors.green,
    fontFamily: fonts.headline,
    fontSize: 20,
    letterSpacing: 1,
    marginBottom: 12,
  },
  sectionHeadingSpaced: {
    marginTop: 28,
  },
  membershipCard: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    padding: 18,
  },
  planLabel: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 1,
    marginBottom: 4,
  },
  planValue: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 24,
    letterSpacing: 0.5,
  },
  planMeta: {
    color: colors.textMuted,
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    marginTop: 4,
  },
  cancelFlag: {
    color: colors.scoreboardRed,
    fontFamily: fonts.labelBold,
    fontSize: 11,
    letterSpacing: 1,
    marginTop: 8,
  },
  // A thin divider sets this apart as a second, stacked block rather than
  // more detail about the plan named above it.
  packStackRow: {
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
    marginTop: 14,
    paddingTop: 14,
  },
  packStackLabel: {
    color: colors.text,
    fontFamily: fonts.labelBold,
    fontSize: 15,
    letterSpacing: 0.5,
  },
  packStackMeta: {
    color: colors.textMuted,
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    marginTop: 3,
  },
  membershipButtonRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 16,
  },
  changePlanButton: {
    flexGrow: 1,
    backgroundColor: colors.green,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
  },
  changePlanButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 1,
  },
  cancelButton: {
    flexGrow: 1,
    borderWidth: 1.5,
    borderColor: colors.scoreboardRed,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
  },
  cancelButtonText: {
    color: colors.scoreboardRed,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 1,
  },
  deviceStatusCard: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    padding: 16,
    marginBottom: 12,
  },
  deviceStatusTextOn: {
    color: colors.green,
    fontFamily: fonts.bodyBold,
    fontSize: 14,
  },
  deviceStatusTextOff: {
    color: colors.textMuted,
    fontFamily: fonts.bodyMedium,
    fontSize: 14,
    marginBottom: 10,
  },
  deviceStatusHelp: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 17,
  },
  enableButton: {
    backgroundColor: colors.green,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  enableButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 1,
  },
  rowGroup: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    overflow: 'hidden',
  },
  profileGroup: {
    marginBottom: 28,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.background,
  },
  rowLast: {
    borderBottomWidth: 0,
  },
  rowLabel: {
    color: colors.text,
    fontFamily: fonts.bodyBold,
    fontSize: 15,
  },
  rowSubtext: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 12,
    marginTop: 2,
  },
  signOutText: {
    color: colors.scoreboardRed,
    fontFamily: fonts.labelBold,
    fontSize: 14,
    letterSpacing: 1,
  },
  track: {
    width: 44,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.hairline,
    padding: 3,
    justifyContent: 'center',
    marginLeft: 12,
  },
  trackOn: {
    backgroundColor: colors.green,
  },
  thumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.white,
  },
  thumbOn: {
    alignSelf: 'flex-end',
  },
  cancelConfirmWrap: {
    paddingHorizontal: 24,
    paddingTop: 40,
    alignItems: 'center',
  },
  cancelConfirmTitle: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 24,
    letterSpacing: 0.5,
    textAlign: 'center',
    marginBottom: 16,
  },
  cancelConfirmBody: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 21,
    textAlign: 'center',
    marginBottom: 14,
  },
  keepButton: {
    marginTop: 12,
    borderWidth: 1.5,
    borderColor: colors.green,
    borderRadius: 10,
    paddingVertical: 14,
    paddingHorizontal: 24,
    width: '100%',
    alignItems: 'center',
  },
  keepButtonText: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  doneButton: {
    marginTop: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  doneButtonText: {
    color: colors.textMuted,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
});

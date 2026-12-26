import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppPressable } from './AppPressable';
import { DocsBadge } from './brand/DocsBadge';
import { ExternalLinkPressable } from './ExternalLinkPressable';
import { MembershipToggle } from './MembershipToggle';
import { UnreadDot } from './UnreadDot';
import { UnreadCountBadge } from './UnreadCountBadge';
import { useChallenge } from '../context/ChallengeContext';
import { useDeckProgress } from '../context/DeckProgressContext';
import { useDocsInbox } from '../context/DocsInboxContext';
import { useCanModerate, useDisplayName, useProfile } from '../context/ProfileContext';
import { useTour } from '../context/TourContext';
import { useWorkoutLog } from '../context/WorkoutLogContext';
import {
  detectHomeScreenGuidePlatform,
  isMobileHomeScreenGuidePlatform,
  isStandaloneDisplay,
} from '../lib/homeScreenGuideGate';
import { CLOSE_FRIENDS_ENABLED } from '../lib/featureFlags';
import { MERCH_STORE_URL, LOCATION_MAPS_URL } from '../lib/links';
import { openMovementVault } from '../lib/movementVaultModal';
import { openFullSchedule } from '../lib/scheduleModal';
import { useTrainsInPerson } from '../lib/useSeesClassCard';
import { colors, fonts, LOCATION } from '../theme';

// The menu's own wording of the tagline, always on two lines.
const MENU_QUOTE =
  'Look and feel better than you did 10 years ago\nwith just 2 hours of kettlebell training a week.';

type Props = {
  visible: boolean;
  onClose: () => void;
  onOpenProfile: () => void;
  onOpenMemberships: () => void;
  onOpenMyWorkouts: () => void;
  onOpenCloseFriends: () => void;
  onOpenMessages: () => void;
  onOpenAdminRoster: () => void;
  onOpenSettings: () => void;
  onOpenTrophyCase: () => void;
  onOpenMemberManager: () => void;
  onOpenFoundingFiftyAdmin: () => void;
  onOpenEmailAdmin: () => void;
  onOpenSwitchoverAdmin: () => void;
  onOpenPushSetup: () => void;
  onOpenAnnouncements: () => void;
  onOpenContentLibrary: () => void;
  onOpenDocsInbox: () => void;
  onOpenInvite: () => void;
  onOpenAddToHomeScreen: () => void;
};

type Row = {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  meta?: string;
  // A second, smaller line under the label.
  subtext?: string;
  // The light gold row (TRAIN AT THE BOATHOUSE), so it stands out.
  highlight?: boolean;
  unread?: boolean;
  // DOC'S GROUP CHAT's unread badge — a count, not just a dot (UnreadDot
  // above is still what every other row's plain "something new" indicator
  // uses). Undefined/0 renders nothing.
  badgeCount?: number;
  // Present only on rows that leave the app for an outside site (MERCH
  // STORE) — MenuRow renders those through ExternalLinkPressable instead of
  // a plain Pressable. onPress still fires alongside it for the auxiliary
  // "close the drawer first" side effect, it just never opens the link.
  href?: string;
  onPress: () => void;
};

// A focused settings space, not a second navigation — no account row, no
// tab shortcuts. CHECKPOINT 7, owner decision, final: this menu used to
// carry one nav-shaped exception, "Deck of WODs", left over from before
// the tab links existed — jumping straight to THE DECK bottom tab with no
// back button, breaking the open-and-back flow every other row in this
// menu already keeps. Removed outright; THE DECK bottom tab itself is
// completely untouched, and every other row here is unaffected.
export function SidebarDrawer({
  visible,
  onClose,
  onOpenProfile,
  onOpenMemberships,
  onOpenMyWorkouts,
  onOpenCloseFriends,
  onOpenMessages,
  onOpenAdminRoster,
  onOpenSettings,
  onOpenTrophyCase,
  onOpenMemberManager,
  onOpenFoundingFiftyAdmin,
  onOpenEmailAdmin,
  onOpenSwitchoverAdmin,
  onOpenPushSetup,
  onOpenAnnouncements,
  onOpenContentLibrary,
  onOpenDocsInbox,
  onOpenInvite,
  onOpenAddToHomeScreen,
}: Props) {
  const { weeklyWorkoutCount } = useWorkoutLog();
  const { completedCount: deckCompletedCount } = useDeckProgress();
  const { entries: challengeEntries } = useChallenge();
  const displayName = useDisplayName();
  const isAdmin = useCanModerate();
  const inbox = useDocsInbox();
  const docsInboxUnread = inbox.threads.some((t) => t.unread);
  // Real admin only (not the dev-preview OR) — a regular member must never
  // even see the tier-preview toggle or the tour-reset dev control, let
  // alone flip them.
  const { isAdmin: realAdmin } = useProfile();
  const tour = useTour();
  const trainsInPerson = useTrainsInPerson();

  const myWorkoutsCount =
    weeklyWorkoutCount +
    deckCompletedCount +
    challengeEntries.filter((e) => e.author === displayName).length;

  const resetTour = () => {
    tour.resetForTesting();
    onClose();
  };

  if (!visible) return null;

  // Rows that open a stacked in-app screen (its own ModalHeader BACK button)
  // stay nested under the open drawer — the drawer never closes, so backing
  // out of the screen reveals the menu list again, not whatever tab was
  // open behind it. Only rows that leave the hamburger flow entirely (an
  // external link, or jumping straight to a tab) close the drawer first.
  const openNested = (fn: () => void) => {
    fn();
  };
  const go = (fn: () => void) => {
    onClose();
    fn();
  };

  const rows: Row[] = [
    { key: 'memberships', label: 'MEMBERSHIPS', icon: 'card-outline', onPress: () => openNested(onOpenMemberships) },
    { key: 'profile', label: 'PROFILE', icon: 'person-circle-outline', onPress: () => openNested(onOpenProfile) },
    {
      key: 'workouts',
      label: 'MY COMPLETED WORKOUTS',
      icon: 'barbell-outline',
      meta: String(myWorkoutsCount),
      onPress: () => openNested(onOpenMyWorkouts),
    },
    // STABILITY ROUND, owner decision, final: DOC'S GROUP CHAT is removed
    // from this menu entirely — the top-right chat icon is now the ONE
    // way into the chat, app-wide (see AppTopBar.tsx's own
    // open-group-chat icon, which already carried its own identical
    // unread badge independently of this file, untouched). Opening it
    // from here used openNested(), which deliberately leaves this whole
    // drawer mounted underneath the chat's own full-bleed overlay — a
    // real, reproduced double-mount (this entire SidebarDrawer render
    // tree PLUS the full DocsGroupChatScreen, including a fresh set of
    // Realtime channel subscriptions, all active at once) that was a
    // genuine contributing factor in a real-device freeze/black-screen
    // report. See AGENTS.md's STABILITY ROUND writeup for the full
    // investigation; removing this row (and the matching desktop-sidebar
    // link, IdentitySidebar.tsx) eliminates the double-mount by
    // construction, not just by convention, since there is no longer any
    // code path that can set groupChatOpen true while this drawer's own
    // sidebarOpen stays true.
    // Admin's own messaging surface is DOC'S INBOX, not MESSAGE DOC
    // DIRECTLY (which is just the member-side "message Doc" thread —
    // pointless for Doc himself). Sits right below MY WORKOUTS, near the
    // top, admin-only.
    ...(isAdmin
      ? [
          {
            key: 'docs-inbox',
            label: "DOC'S INBOX",
            icon: 'mail-outline' as const,
            unread: docsInboxUnread,
            onPress: () => openNested(onOpenDocsInbox),
          },
        ]
      : []),
    ...(CLOSE_FRIENDS_ENABLED
      ? [{ key: 'friends', label: 'CLOSE FRIENDS', icon: 'star-outline' as const, onPress: () => openNested(onOpenCloseFriends) }]
      : []),
    {
      key: 'invite',
      label: 'INVITE A FRIEND',
      icon: 'share-social-outline',
      onPress: () => openNested(onOpenInvite),
    },
    {
      key: 'trophy-case',
      label: 'THE TROPHY CASE',
      icon: 'trophy-outline',
      onPress: () => openNested(onOpenTrophyCase),
    },
    {
      key: 'movement-vault',
      label: 'THE MOVEMENT VAULT',
      icon: 'play-circle-outline',
      onPress: () => openNested(() => openMovementVault()),
    },
    // Only online members need to be told about the gym. Everyone who already
    // trains there gets a plain row.
    trainsInPerson
      ? { key: 'schedule', label: 'CLASS SCHEDULE', icon: 'calendar-outline', onPress: () => openNested(openFullSchedule) }
      : {
          key: 'schedule',
          label: 'TRAIN AT THE BOATHOUSE',
          subtext: "In Ventnor? See this week's classes",
          icon: 'location',
          highlight: true,
          onPress: () => openNested(openFullSchedule),
        },
    { key: 'merch', label: 'MERCH STORE', icon: 'bag-handle-outline', href: MERCH_STORE_URL, onPress: onClose },
    // MESSAGE DOC DIRECTLY is a member messaging Doc — meaningless for
    // Doc's own account, which uses DOC'S INBOX above instead. Every
    // non-admin account keeps this exactly where it's always been.
    ...(isAdmin
      ? []
      : [
          {
            key: 'message',
            label: 'MESSAGE DOC DIRECTLY',
            icon: 'chatbubble-ellipses-outline' as const,
            unread: inbox.myThreadUnread,
            onPress: () => openNested(onOpenMessages),
          },
        ]),
    ...(isAdmin
      ? [
          {
            key: 'admin-roster',
            label: 'CLASS ROSTER',
            icon: 'clipboard-outline' as const,
            onPress: () => openNested(onOpenAdminRoster),
          },
          {
            key: 'member-manager',
            label: 'MEMBER MANAGER',
            icon: 'people-circle-outline' as const,
            onPress: () => openNested(onOpenMemberManager),
          },
          {
            key: 'founding-fifty-admin',
            label: 'THE FOUNDING 50',
            icon: 'ribbon-outline' as const,
            onPress: () => openNested(onOpenFoundingFiftyAdmin),
          },
          {
            key: 'content-library',
            label: 'CONTENT LIBRARY',
            icon: 'file-tray-full-outline' as const,
            onPress: () => openNested(onOpenContentLibrary),
          },
          {
            key: 'email-admin',
            label: 'EMAIL',
            icon: 'paper-plane-outline' as const,
            onPress: () => openNested(onOpenEmailAdmin),
          },
          {
            key: 'switchover-admin',
            label: 'SWITCHOVER',
            icon: 'swap-horizontal-outline' as const,
            onPress: () => openNested(onOpenSwitchoverAdmin),
          },
          {
            key: 'push-setup',
            label: 'PUSH SETUP',
            icon: 'notifications-outline' as const,
            onPress: () => openNested(onOpenPushSetup),
          },
          {
            key: 'announcements',
            label: 'ANNOUNCEMENTS',
            icon: 'megaphone-outline' as const,
            onPress: () => openNested(onOpenAnnouncements),
          },
        ]
      : []),
    {
      key: 'settings',
      label: 'SETTINGS & NOTIFICATIONS',
      icon: 'settings-outline',
      onPress: () => openNested(onOpenSettings),
    },
    // CHECKPOINT 2: permanent, reopens the exact same full screen guide a
    // brand new member sees automatically on first sign in (see
    // AddToHomeScreenGuide.tsx) -- shown only while there's still a real
    // reason to: not already installed, and on a real phone, matching
    // rule 3d's own "desktop never shows the full screen guide" (a
    // reopen would otherwise have no real platform specific steps to
    // offer at all). A true full screen takeover, not a nested row, so
    // this one closes the drawer first rather than stacking under it --
    // the same shape MERCH STORE's own outside link already uses.
    ...(!isStandaloneDisplay() && isMobileHomeScreenGuidePlatform(detectHomeScreenGuidePlatform())
      ? [
          {
            key: 'add-to-home-screen',
            label: 'ADD TO HOME SCREEN',
            icon: 'phone-portrait-outline' as const,
            onPress: () => go(onOpenAddToHomeScreen),
          },
        ]
      : []),
  ];

  return (
      <View style={styles.root}>
        {/* Above the list, not in it, so BACK stays put on the lower rows. */}
        <View style={styles.backRow}>
          <AppPressable onPress={onClose} hitSlop={8} style={styles.backButton} testID="close-sidebar">
            <Ionicons name="chevron-back" size={20} color={colors.white} />
            <Text style={styles.backButtonText}>BACK</Text>
          </AppPressable>
        </View>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
          <View style={styles.badgeWrap}>
            <DocsBadge variant="black" size={104} />
          </View>

          <View>
            {rows.map((row) => (
              <MenuRow key={row.key} row={row} />
            ))}
          </View>
        </ScrollView>

        <View style={styles.footer}>
          {realAdmin && (
            <>
              <View style={styles.previewRow}>
                <MembershipToggle />
              </View>

              <AppPressable onPress={resetTour} hitSlop={8} style={styles.devResetRow} testID="dev-reset-tour">
                <Text style={styles.devResetText}>RESET SPOTLIGHT TOUR (DEV)</Text>
              </AppPressable>
            </>
          )}

          <ExternalLinkPressable href={LOCATION_MAPS_URL} style={styles.locationRow} testID="sidebar-location">
            <Ionicons name="location-outline" size={16} color="rgba(255,255,255,0.85)" />
            <Text style={styles.locationText}>
              {LOCATION.name}, {LOCATION.city}
            </Text>
          </ExternalLinkPressable>

          <Text style={styles.tagline}>{MENU_QUOTE}</Text>
        </View>
      </View>
  );
}

// The icon column matches the header avatar's width (44) so every row's
// label — the account name up top, PROFILE/MY WORKOUTS/etc below — starts
// at the same left edge instead of the label position depending on whether
// the leading element is a 44px avatar or a 20px icon.
function MenuRow({ row }: { row: Row }) {
  const content = (
    <>
      <View style={styles.rowIconWrap}>
        <Ionicons name={row.icon} size={row.highlight ? 24 : 20} color={row.highlight ? colors.goldDeep : colors.white} />
      </View>
      <View style={styles.rowText}>
        <Text style={[styles.rowLabel, row.highlight && styles.highlightLabel]}>{row.label}</Text>
        {row.subtext ? <Text style={styles.rowSubtext}>{row.subtext}</Text> : null}
      </View>
      {row.unread ? <UnreadDot style={styles.rowUnreadDot} /> : null}
      {row.badgeCount ? <UnreadCountBadge count={row.badgeCount} style={styles.rowUnreadBadge} /> : null}
      {row.meta ? <Text style={styles.rowMeta}>{row.meta}</Text> : null}
      <Ionicons name="chevron-forward" size={16} color={row.highlight ? colors.greenDeep : 'rgba(255,255,255,0.5)'} />
    </>
  );
  if (row.href) {
    return (
      <ExternalLinkPressable href={row.href} style={styles.row} onPress={row.onPress} testID={`sidebar-${row.key}`}>
        {content}
      </ExternalLinkPressable>
    );
  }
  return (
    <AppPressable style={[styles.row, row.highlight && styles.rowHighlight]} onPress={row.onPress} testID={`sidebar-${row.key}`}>
      {content}
    </AppPressable>
  );
}

const styles = StyleSheet.create({
  // No paddingTop here -- ScreenOverlay's own fill (topBasePadding={60})
  // provides it as a single additive source with the real top inset. See
  // AGENTS.md's "Web safe-area insets always report zero" writeup.
  root: {
    flex: 1,
    backgroundColor: colors.green,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 12,
  },
  backRow: {
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingVertical: 4,
    paddingHorizontal: 4,
  },
  backButtonText: {
    color: colors.white,
    fontFamily: fonts.labelSemiBold,
    fontSize: 13,
    letterSpacing: 0.5,
    marginLeft: 2,
  },
  badgeWrap: {
    alignItems: 'center',
    marginBottom: 24,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 15,
  },
  rowIconWrap: {
    width: 44,
    alignItems: 'center',
  },
  // The margin and padding add up to the plain row's 20, so the icon and
  // the label stay in line with the rows above and below.
  rowHighlight: {
    marginHorizontal: 10,
    paddingHorizontal: 10,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#F9E9A8',
  },
  rowText: {
    flex: 1,
    marginLeft: 12,
  },
  rowLabel: {
    color: colors.white,
    fontFamily: fonts.labelSemiBold,
    fontSize: 15,
    letterSpacing: 0.8,
  },
  highlightLabel: {
    color: colors.greenDeep,
  },
  rowSubtext: {
    color: colors.greenDeep,
    fontFamily: fonts.body,
    fontSize: 13,
    marginTop: 2,
  },
  rowMeta: {
    color: colors.goldBright,
    fontFamily: fonts.labelSemiBold,
    fontSize: 13,
    letterSpacing: 0.5,
    marginRight: 8,
  },
  rowUnreadDot: {
    marginRight: 8,
  },
  rowUnreadBadge: {
    marginRight: 8,
  },
  footer: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.18)',
    paddingTop: 14,
    paddingBottom: 24,
  },
  previewRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
    marginBottom: 14,
  },
  devResetRow: {
    alignItems: 'center',
    marginBottom: 14,
  },
  devResetText: {
    color: 'rgba(255,255,255,0.5)',
    fontFamily: fonts.labelSemiBold,
    fontSize: 10,
    letterSpacing: 1,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 32,
    marginBottom: 10,
  },
  locationText: {
    color: 'rgba(255,255,255,0.85)',
    fontFamily: fonts.bodyMedium,
    fontSize: 12,
    textDecorationLine: 'underline',
    textAlign: 'center',
  },
  tagline: {
    color: 'rgba(255,255,255,0.65)',
    fontFamily: fonts.body,
    fontSize: 11,
    textAlign: 'center',
    paddingHorizontal: 32,
    lineHeight: 15,
  },
});

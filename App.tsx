import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import {
  BottomTabBar,
  BottomTabBarHeightCallbackContext,
  BottomTabBarProps,
} from '@react-navigation/bottom-tabs';
import { useStable } from './src/lib/afterPaint';
import { createFastTabNavigator } from './src/navigation/FastTabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppSafeAreaProvider } from './src/components/AppSafeAreaProvider';
import { StatusBar } from 'expo-status-bar';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as SplashScreen from 'expo-splash-screen';
import {
  useFonts as useBebasNeueFonts,
  BebasNeue_400Regular,
} from '@expo-google-fonts/bebas-neue';
import {
  useFonts as useBarlowFonts,
  BarlowCondensed_500Medium,
  BarlowCondensed_600SemiBold,
  BarlowCondensed_700Bold,
} from '@expo-google-fonts/barlow-condensed';
import {
  useFonts as usePublicSansFonts,
  PublicSans_400Regular,
  PublicSans_500Medium,
  PublicSans_600SemiBold,
  PublicSans_700Bold,
} from '@expo-google-fonts/public-sans';

import { AuthProvider, useAuth } from './src/context/AuthContext';
import { ClassPackProvider } from './src/context/ClassPackContext';
import { MembershipProvider, useMembership } from './src/context/MembershipContext';
import { SubscriptionProvider } from './src/context/SubscriptionContext';
import { CommunityProvider, useCommunity } from './src/context/CommunityContext';
import { WorkoutLogProvider } from './src/context/WorkoutLogContext';
import { CloseFriendsProvider } from './src/context/CloseFriendsContext';
import { ProfileProvider, useCanModerate, useProfile } from './src/context/ProfileContext';
import { StoriesProvider } from './src/context/StoriesContext';
import { DeckProgressProvider, useDeckProgress } from './src/context/DeckProgressContext';
import { ChallengeProvider } from './src/context/ChallengeContext';
import { BadgeProvider } from './src/context/BadgeContext';
import { EmailProvider } from './src/context/EmailContext';
import { PushProvider } from './src/context/PushContext';
import { FoundingFiftyProvider } from './src/context/FoundingFiftyContext';
import { DocsInboxProvider } from './src/context/DocsInboxContext';
import { ClassBookingProvider, useClassBookingData } from './src/context/ClassBookingContext';
import { ContentLibraryProvider } from './src/context/ContentLibraryContext';
import { ScheduledContentProvider } from './src/context/ScheduledContentContext';
import { GroupChatUnreadProvider } from './src/context/GroupChatUnreadContext';
import { NotificationsProvider, useNotifications, NotificationRow } from './src/context/NotificationsContext';
import { prefetchGroupChat } from './src/lib/groupChatCache';
import { prefetchMyThread, prefetchThreadSummaries } from './src/lib/docsInboxCache';
import { claimSwitchoverClassPackOnSignIn } from './src/lib/switchoverClassPackClaim';
import { TourProvider, useTour } from './src/context/TourContext';
import { AppTopBar } from './src/components/AppTopBar';
import { PreviewBanner } from './src/components/PreviewBanner';
import { DebugOverlay } from './src/components/DebugOverlay';
import { SafeAreaBottomFill } from './src/components/SafeAreaBottomFill';
import { SearchModal } from './src/components/SearchModal';
import { TrialExpiryModal } from './src/components/TrialExpiryModal';
import { AlertHost } from './src/components/AlertHost';
import { UndoToastHost } from './src/components/UndoToastHost';
import { ModalRootProvider } from './src/components/ModalRootContext';
import { ScreenOverlay } from './src/components/ScreenOverlay';
import { AddToHomeScreenGuideOverlay } from './src/components/AddToHomeScreenGuide';
import { SidebarDrawer } from './src/components/SidebarDrawer';
import { InviteFriendModal } from './src/components/InviteFriendModal';
import { IdentitySidebar } from './src/components/IdentitySidebar';
import { TourOverlay } from './src/components/TourOverlay';
import { PurchaseCelebrationOverlay } from './src/components/PurchaseCelebrationOverlay';
import { CheckoutRedirectLoadingScreen } from './src/components/CheckoutRedirectLoadingScreen';
import { MemberStateErrorScreen } from './src/components/MemberStateErrorScreen';
import { CardCollectedOverlay } from './src/components/CardCollectedOverlay';
import { BadgeCelebrationOverlay } from './src/components/BadgeCelebrationOverlay';
import { BadgeBubble } from './src/components/BadgeBubble';
import { ReactionsSheet } from './src/components/ReactionsSheet';
import { CompletionShareCardOverlay } from './src/components/CompletionShareCardOverlay';
import { DeckCardDetailModal } from './src/components/DeckCardDetailModal';
import { PostDetailModal } from './src/components/PostDetailModal';
import { DECK_CARDS } from './src/data/deckCards';
import { useScheduleModalState } from './src/lib/scheduleModal';
import { useMovementVaultModalState } from './src/lib/movementVaultModal';
import { useDeckCardModalState } from './src/lib/deckCardModal';
import { closePostDetails, openPostDetail, usePostDetailModalState } from './src/lib/postDetailModal';
import { useMemberProfileModalState } from './src/lib/memberProfileModal';
import { openMemberships, useMembershipsModalState } from './src/lib/membershipsModal';
import { useCheckoutRedirect } from './src/lib/checkoutRedirect';
import {
  clearCheckoutRedirectPending,
  markCheckoutRedirecting,
  confirmingMessage,
  useCheckoutGatePhase,
} from './src/lib/checkoutRedirectGate';
import { startInPersonCheckout, startOnlineCheckout } from './src/lib/stripeCheckout';
import { useLocalImportOnFirstSignIn } from './src/lib/localImport';
import { useWeeklyUpgradeNudge } from './src/lib/upgradeNudge';
import { useKeyboardVisible } from './src/lib/useKeyboardVisible';
import { useScrollFocusedInputIntoView } from './src/lib/useScrollFocusedInputIntoView';
import { useTabBarHeight } from './src/lib/tabBarHeight';
import { useWebDocumentScroll } from './src/lib/webDocumentScroll';
import { injectWebFocusStyles } from './src/lib/webFocusReset';
import { injectAlwaysScrolls } from './src/lib/alwaysScrolls';
import { startAppUpdates } from './src/lib/appUpdate';
import { navigateToTab, navigationRef } from './src/lib/navigationRef';
import {
  recordDirectTabPress,
  recordActiveRouteChange,
  useDocsCowsBackTarget,
  goBackFromDocsCows,
} from './src/lib/docsCowsBackOrigin';
import {
  OpenWorkoutDay,
  openDocsWodsDay,
  closeDocsWodsDay,
  useDocsWodsOpenDay,
} from './src/lib/weekDayDetail';
import { useScreenUrlSync } from './src/lib/screenUrlSync';
import {
  consumePushNotificationIntent,
  hasPushNotificationIntent,
  setPushNotificationLiveListener,
  parsePushUrlCode,
  PushNotificationIntent,
} from './src/lib/notificationDeepLink';
import { registerAppReset } from './src/lib/appReset';
import { colors, fonts, DESKTOP_BREAKPOINT, LARGE_DESKTOP_BREAKPOINT } from './src/theme';

import WelcomeScreen from './src/screens/WelcomeScreen';
import { AboutScreen } from './src/screens/AboutScreen';
import SignInScreen from './src/screens/SignInScreen';
import { isStandaloneDisplay } from './src/lib/homeScreenGuideGate';
import ForgotPasswordScreen from './src/screens/ForgotPasswordScreen';
import SetNewPasswordScreen from './src/screens/SetNewPasswordScreen';
import HowDoYouTrainScreen from './src/screens/HowDoYouTrainScreen';
import OnlineStartScreen from './src/screens/OnlineStartScreen';
import PricingScreen from './src/screens/PricingScreen';
import InPersonPlansScreen from './src/screens/InPersonPlansScreen';
import DocsWodsScreen from './src/screens/DocsWodsScreen';
import DocsCowsScreen from './src/screens/DocsCowsScreen';
import DeckScreen from './src/screens/DeckScreen';
import CommunityScreen from './src/screens/CommunityScreen';
import { FullScheduleScreen } from './src/screens/FullScheduleScreen';
import { MessagesScreen } from './src/screens/MessagesScreen';
import { MyWorkoutsScreen } from './src/screens/MyWorkoutsScreen';
import { MembershipsScreen } from './src/screens/MembershipsScreen';
import { AdminRosterScreen } from './src/screens/AdminRosterScreen';
import { AnnouncementsScreen } from './src/screens/AnnouncementsScreen';
import { EmailAdminScreen } from './src/screens/EmailAdminScreen';
import { PushSetupScreen } from './src/screens/PushSetupScreen';
import { SwitchoverScreen } from './src/screens/SwitchoverScreen';
import { FoundingFiftyAdminScreen } from './src/screens/FoundingFiftyAdminScreen';
import { CloseFriendsScreen } from './src/screens/CloseFriendsScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { TrophyCaseScreen } from './src/screens/TrophyCaseScreen';
import { MovementVaultScreen } from './src/screens/MovementVaultScreen';
import { MemberManagerScreen } from './src/screens/MemberManagerScreen';
import { ContentLibraryScreen } from './src/screens/ContentLibraryScreen';
import { DocsInboxScreen } from './src/screens/DocsInboxScreen';
import { DocsGroupChatScreen } from './src/screens/DocsGroupChatScreen';
import { NotificationsScreen } from './src/screens/NotificationsScreen';
import { ScreenErrorBoundary } from './src/components/ScreenErrorBoundary';
import { UnreadDot } from './src/components/UnreadDot';

const PHONE_FRAME_MAX_WIDTH = 480;
const MAIN_COLUMN_DESKTOP_WIDTH = 840;
const MAIN_COLUMN_DESKTOP_WIDTH_LARGE = 900;
const SIDEBAR_WIDTH = 340;
const SIDEBAR_WIDTH_LARGE = 360;
const LAYOUT_GAP = 32;

SplashScreen.preventAutoHideAsync();
injectWebFocusStyles();
injectAlwaysScrolls();
startAppUpdates();

const Tab = createFastTabNavigator();

type IconRenderer = (props: { color: string; size: number }) => React.ReactNode;

type TabConfig = {
  name: string;
  title: string;
  navLabel: string;
  renderIcon: IconRenderer;
  component: React.ComponentType;
  // Community handles its own full / read-only / closed states inline, so its
  // tab icon never shows a lock — everything else is locked per its own flag.
  isLocked: (m: ReturnType<typeof useMembership>) => boolean;
  // CHECKPOINT 3 TUNE UP 3, item 4 -- the one notification type (if any)
  // whose own unread state shows a small dot on this tab, cleared the
  // instant the member opens it (see MainApp's own activeTab effect) or
  // reads the matching inbox row (both converge on the same real
  // read_at -- see mark_notifications_of_type_read, migration_058).
  unreadType?: string;
};

const TABS: TabConfig[] = [
  {
    name: 'Community',
    title: 'COMMUNITY',
    navLabel: 'COMMUNITY',
    renderIcon: ({ color, size }) => <Ionicons name="people-outline" size={size} color={color} />,
    component: CommunityScreen,
    isLocked: () => false,
  },
  {
    name: 'DocsWods',
    title: "DOC'S WODS",
    navLabel: 'YOUR WORKOUTS',
    renderIcon: ({ color, size }) => <Ionicons name="flame-outline" size={size} color={color} />,
    component: DocsWodsScreen,
    isLocked: (m) => m.wodAccessLevel === 'none',
    unreadType: 'new_wod',
  },
  {
    name: 'DocsCows',
    title: "DOC'S COWS + LEADERBOARD",
    navLabel: "DOC'S COWS",
    renderIcon: ({ color, size }) => <Ionicons name="trophy-outline" size={size} color={color} />,
    component: DocsCowsScreen,
    isLocked: (m) => !m.cowsAccess,
    unreadType: 'new_cow',
  },
  {
    name: 'Deck',
    title: 'THE DECK',
    navLabel: 'THE DECK',
    renderIcon: ({ color, size }) => (
      <MaterialCommunityIcons name="cards-playing-spade-outline" size={size} color={color} />
    ),
    component: DeckScreen,
    isLocked: (m) => !m.deckAccess,
  },
];

const TAB_SUBTITLES: Record<string, string> = TABS.reduce(
  (acc, tab) => ({ ...acc, [tab.name]: tab.title }),
  {} as Record<string, string>
);

function TabIcon({
  renderIcon,
  color,
  locked,
  hasUnread,
  tabName,
}: {
  renderIcon: IconRenderer;
  color: string;
  locked: boolean;
  hasUnread: boolean;
  tabName: string;
}) {
  return (
    <View style={styles.iconWrap}>
      {renderIcon({ color, size: 22 })}
      {locked && (
        // ACCESS ROUND: no behavior change here at all -- isLocked(m) =>
        // !m.cowsAccess (and the two sibling tabs' own flags) already did
        // the right thing for every Dockside tier before this round ever
        // touched it. This testID is new, purely so the lock badge can be
        // verified directly per-tab rather than assumed from the icon's
        // own unscoped presence.
        <View style={styles.lockBadge} testID={`tab-lock-badge-${tabName}`}>
          <Ionicons name="lock-closed" size={9} color={colors.white} />
        </View>
      )}
      {/* CHECKPOINT 3 TUNE UP 3, item 4 -- a small gold dot on DOC'S COWS/
          YOUR WORKOUTS while that tab's own unreadType has something
          unread, top-right so it never collides with the lock badge's own
          bottom-right corner on a tab that happens to be both. */}
      {hasUnread && (
        <View style={styles.tabUnreadDotWrap} testID={`tab-unread-dot-${tabName}`}>
          <UnreadDot />
        </View>
      )}
    </View>
  );
}

// React Navigation's own animated tab label measures its height once and can
// get stuck mid-animation at a few px tall (a known bottom-tabs quirk,
// worse with custom fonts) — clipping the label text. Rendering the label
// ourselves as a plain Text via `tabBarLabel` sidesteps that measurement
// entirely and always renders at full height.
function TabLabel({ label, color }: { label: string; color: string }) {
  return (
    <Text style={[styles.tabBarLabel, { color }]} numberOfLines={1}>
      {label}
    </Text>
  );
}

// SPEED ROUND: each icon reads its own lock and its own dot, so the four tabs
// and every screen under them are not drawn again when one of those changes.
function LiveTabIcon({ tab, color }: { tab: (typeof TABS)[number]; color: string }) {
  const membership = useMembership();
  const { hasUnreadOfType } = useNotifications();
  return (
    <TabIcon
      renderIcon={tab.renderIcon}
      color={color}
      locked={tab.isLocked(membership)}
      hasUnread={!!tab.unreadType && hasUnreadOfType(tab.unreadType)}
      tabName={tab.name}
    />
  );
}

const TAB_OPTIONS = Object.fromEntries(
  TABS.map((tab) => [
    tab.name,
    {
      title: tab.navLabel,
      tabBarIcon: ({ color }: { color: string }) => <LiveTabIcon tab={tab} color={color} />,
      // Overrides the default Label entirely -- the Label element in
      // @react-navigation/elements has its own fontSize baked in that
      // tabBarLabelStyle can't cleanly outrank.
      tabBarLabel: ({ color }: { color: string }) => <TabLabel label={tab.navLabel} color={color} />,
    },
  ])
);

// SPEED ROUND: hiding the tab bar only touches the bar itself. It used to be
// a navigator option, which drew all four tabs again every time a full screen
// opened or closed over them.
const TabBarHiddenContext = createContext(false);
const ignoreTabBarHeight = () => {};

function HideableTabBar(props: BottomTabBarProps) {
  const hidden = useContext(TabBarHiddenContext);
  const bar = useMemo(() => <BottomTabBar {...props} />, [props]);
  return (
    <View style={hidden && styles.tabBarHidden}>
      <BottomTabBarHeightCallbackContext.Provider value={ignoreTabBarHeight}>{bar}</BottomTabBarHeightCallbackContext.Provider>
    </View>
  );
}
const renderTabBar = (props: BottomTabBarProps) => <HideableTabBar {...props} />;

type RootNavigatorProps = {
  // Called on every tab button press, active tab or not (react-navigation's
  // own `tabPress` event, not a route-change effect — the latter never
  // fires for a press on the ALREADY-active tab, which is exactly the case
  // a real device reported: Movement Vault open, tapping the tab it was
  // opened from lit the tab gold with no visible change, because nothing
  // closed the overlay still covering that tab's own content). See
  // `closeAllOverlays` in MainApp for what this actually does. The real
  // event's own `target` (a route key, "<name>-<nanoid>") is also used by
  // docsCowsBackOrigin.ts, which is why this takes the event rather than
  // staying a plain `() => void`.
  onTabPress: (event: { target?: string }) => void;
};

const RootNavigator = React.memo(function RootNavigator({ onTabPress }: RootNavigatorProps) {
  const insets = useSafeAreaInsets();
  const tabBarHeight = useTabBarHeight();

  const screenOptions = useMemo(
    () => ({
      headerShown: false,
      tabBarStyle: [
        styles.tabBar,
        { height: tabBarHeight, paddingBottom: Math.max(insets.bottom, 6), paddingTop: 6 },
      ],
      tabBarActiveTintColor: colors.gold,
      tabBarInactiveTintColor: colors.textMuted,
    }),
    [tabBarHeight, insets.bottom]
  );

  return (
    <Tab.Navigator screenOptions={screenOptions} screenListeners={{ tabPress: onTabPress }} tabBar={renderTabBar}>
      {TABS.map(({ name, component }) => (
        <Tab.Screen key={name} name={name} component={component} options={TAB_OPTIONS[name]} />
      ))}
    </Tab.Navigator>
  );
});

type OnboardingStep =
  | 'about'
  | 'email'
  | 'signIn'
  | 'forgotPassword'
  | 'howDoYouTrain'
  | 'onlineStart'
  | 'pricing'
  | 'inPersonPlans';

// The choice a door on the About page already made for the user, carried
// through the email screen so it can skip "How do you train?" entirely.
type EntryIntent = 'onlineTrial' | 'bookClass' | null;

// The installed home screen app has its own storage on iPhone, so a member
// who signed up in Safari opens it signed out. It starts on Sign In; an
// ordinary browser tab starts on About. Read once, before anything cleans up
// the address, so a return from checkout still starts where it always has.
const FIRST_SIGNED_OUT_STEP: OnboardingStep =
  isStandaloneDisplay() && !new URLSearchParams(window.location.search).has('checkout') ? 'signIn' : 'about';

type OnboardingFlowProps = {
  // Lifted to ResponsiveShell so it can give the About step a full-bleed
  // desktop layout instead of the narrow phone-frame column every other
  // onboarding screen uses.
  step: OnboardingStep;
  setStep: (step: OnboardingStep) => void;
};

// Fewest possible clicks: About -> Continue -> (skip if a door was tapped,
// else How do you train) -> (pick a path) -> in. TRAIN ONLINE lands on a
// single trial-start screen (with a skip-to-pricing link); TRAIN AT THE
// BOATHOUSE goes straight to plan selection. Every path captures an email
// on the way through — there's no anonymous/browse-without-an-account exit.
function OnboardingFlow({ step, setStep }: OnboardingFlowProps) {
  const { enterFreeTier } = useMembership();
  const { signUp, signInWithPassword, sendPasswordReset } = useAuth();
  const { setHowTrain } = useProfile();
  const [intent, setIntent] = useState<EntryIntent>(null);
  // Handoff for WelcomeScreen's "an account already exists — Sign in" link,
  // so the email typed there doesn't have to be retyped on Sign In.
  const [signInEmail, setSignInEmail] = useState('');

  // Each step here swaps in a completely different screen under the same
  // natural-document-scroll shell (see useWebDocumentScroll) rather than
  // going through a real navigator — nothing else resets the browser's
  // scroll position for us. Landing on a short screen (e.g. About ->
  // Welcome) while still scrolled far down the previous, much taller one
  // leaves scrollY pointing past the new, shorter document, and the
  // browser has to correct that on its own with a visible rubber-band
  // snap-back — the "shake" this fixes. useLayoutEffect (not useEffect)
  // so this runs synchronously right after the DOM swaps to the new
  // screen but before the browser paints a frame, so it never paints the
  // new content at the stale, now out-of-bounds scroll position at all.
  useLayoutEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.scrollTo(0, 0);
    }
  }, [step]);

  switch (step) {
    case 'email':
      return (
        <WelcomeScreen
          onBack={() => setStep('about')}
          onGoToSignIn={(prefillEmail) => {
            setSignInEmail(prefillEmail);
            setStep('signIn');
          }}
          onContinue={async (enteredEmail, password, newsletterOptIn) => {
            // The two About page doors skip the "how do you train?"
            // question by design — this is the only place that answer's
            // ever recorded for them, so it has to happen at signup itself.
            const howTrainForDoor = intent === 'onlineTrial' ? 'online' : intent === 'bookClass' ? 'boathouse' : undefined;
            // Round 56: the most "reliably known" thing signup actually
            // has at this exact moment — which door was tapped, BEFORE
            // signUp() is even called — feeds the owner's New Member
            // Alert via signUp()'s own metadata (see AuthContext.tsx).
            const signupPath = intent === 'onlineTrial' ? 'online_trial' : intent === 'bookClass' ? 'book_class' : 'undecided';
            // Marked BEFORE signUp(), not after it resolves — signUp()
            // flipping the session live re-renders straight into MainApp,
            // which mounts CommunityScreen (and its own tour.start() call)
            // synchronously, before this async function ever reaches the
            // startOnlineCheckout() call below that would otherwise mark
            // this. Without marking it here first, the tour could render for
            // a frame during exactly that gap, right before the checkout
            // redirect fires. Cleared on every branch below that does NOT
            // end in a real checkout redirect.
            if (intent === 'onlineTrial') markCheckoutRedirecting();
            const result = await signUp(enteredEmail, password, howTrainForDoor, { signupPath, newsletterOptIn });
            if (result.error) {
              if (intent === 'onlineTrial') clearCheckoutRedirectPending();
              return { message: result.error, kind: 'error', showSignInLink: result.emailAlreadyExists };
            }
            if (result.needsEmailConfirmation) {
              if (intent === 'onlineTrial') clearCheckoutRedirectPending();
              return {
                message: 'Almost there — check your email to confirm your account, then sign in.',
                kind: 'info',
              };
            }
            if (intent === 'onlineTrial') {
              // This fast door used to just flip a local "trial" flag — real
              // access now needs a real Stripe Checkout session, same as the
              // OnlineStartScreen path. Whether a 14-day trial gets attached
              // is decided server-side in create-checkout (standard/annual:
              // yes; the live Founding 50 rate: no, it charges immediately —
              // see that function for why). A signup failure already
              // returned above, so a checkout failure here is shown the same
              // way.
              const checkoutResult = await startOnlineCheckout('monthly');
              if (checkoutResult.error) return { message: checkoutResult.error, kind: 'error' };
            } else if (intent === 'bookClass') {
              enterFreeTier();
            } else {
              setStep('howDoYouTrain');
            }
            return null;
          }}
        />
      );
    case 'signIn':
      return (
        <SignInScreen
          onBack={() => setStep('about')}
          onForgotPassword={() => setStep('forgotPassword')}
          installedApp={isStandaloneDisplay()}
          initialEmail={signInEmail}
          onSignIn={async (enteredEmail, password) => {
            const result = await signInWithPassword(enteredEmail, password);
            // Access itself needs no explicit step here anymore — a
            // returning member's real tier (in-person still simulated
            // per-device, online read live from their Stripe subscription)
            // is computed automatically by MembershipContext the moment
            // AuthContext's session updates.
            return result.error ?? null;
          }}
        />
      );
    case 'forgotPassword':
      return (
        <ForgotPasswordScreen
          onBack={() => setStep('signIn')}
          onSendReset={async (emailToReset) => {
            const result = await sendPasswordReset(emailToReset);
            return result.error;
          }}
        />
      );
    case 'howDoYouTrain':
      return (
        <HowDoYouTrainScreen
          onBack={() => setStep('email')}
          onTrainOnline={() => {
            setHowTrain('online');
            setStep('onlineStart');
          }}
          onTrainAtBoathouse={() => {
            setHowTrain('boathouse');
            setStep('inPersonPlans');
          }}
        />
      );
    case 'onlineStart':
      // OnlineStartScreen now starts real Stripe Checkout itself (Monthly;
      // trial or not, and founding or standard, decided server-side) — no
      // local tier to set here.
      return <OnlineStartScreen onBack={() => setStep('howDoYouTrain')} onSkipToPricing={() => setStep('pricing')} />;
    case 'pricing':
      // PricingScreen now starts real Checkout itself for whichever card was
      // tapped — no callback props needed here either.
      return <PricingScreen onBack={() => setStep('onlineStart')} />;
    case 'inPersonPlans':
      // Monthly Unlimited / 10 Class Pack now start real Stripe Checkout
      // (decided server-side in create-checkout, same as the online
      // plans). Drop In has no checkout to start yet — no class has been
      // chosen — so it just lands the member on the free tier, exactly
      // like the About page's BOOK YOUR CLASS door; they pay per class
      // later, from the booking flow itself.
      return (
        <InPersonPlansScreen
          onBack={() => setStep('howDoYouTrain')}
          onSelectPlan={async (plan) => {
            if (plan === 'drop_in') {
              enterFreeTier();
              return;
            }
            return startInPersonCheckout(plan === 'monthly_unlimited' ? 'in_person_monthly' : 'ten_pack');
          }}
        />
      );
    default:
      return (
        <AboutScreen
          variant="onboarding"
          onStartFree={() => {
            setIntent('onlineTrial');
            setStep('email');
          }}
          onBookClass={() => {
            setIntent('bookClass');
            setStep('email');
          }}
          onSignIn={() => setStep('signIn')}
        />
      );
  }
}

// Invisible marker sized/positioned to match the real tab bar, purely so the
// tour can measure "the tab bar" by ref — react-navigation's bottom-tabs
// doesn't expose a ref to its own rendered bar.
//
// `height: tabBarHeight` alone (the JS hook, which is always the flat
// TAB_BAR_CONTENT_HEIGHT on web since insets.bottom is permanently pinned
// to 0 -- see AGENTS.md) only covers the tab bar's OWN box, not the
// SafeAreaBottomFill sibling stacked below it that extends the bar's
// background through the real home-indicator inset in standalone mode. A
// real device confirmed the spotlight on tour stop 4 ("THE FOUR ROOMS")
// was undersized by exactly that fill height, so its own dark backdrop
// covered the tab icons (the top portion of the bar, since this marker is
// anchored to the screen's true bottom edge, not the bar's own top) while
// leaving the labels exposed below the cutoff -- the same cropped-icons
// shape the search overlay bug had, for the same reason: tabBarHeight was
// used standing in for the bar's full real footprint without adding the
// fill. The nativeID below lets index.html add the real inset back via
// `calc()`, the same technique the rest of this app uses for every other
// standalone-only addition.
function TabBarTourMarker() {
  const { registerTarget } = useTour();
  const tabBarHeight = useTabBarHeight();
  return (
    <View
      ref={registerTarget('tab-bar')}
      pointerEvents="none"
      nativeID="tab-bar-tour-marker"
      style={[styles.tabBarTourMarker, { height: tabBarHeight }]}
    />
  );
}

// The same invisible marker for each single tab, since bottom tabs gives no ref
// to a button either. The buttons share the bar's width equally, so each
// marker's place comes from TABS and stays right if a tab is added or moved.
const TAB_TOUR_MARKERS = [
  { tab: 'Community', target: 'community-tab' },
  { tab: 'DocsWods', target: 'wods-tab' },
  { tab: 'DocsCows', target: 'cows-tab' },
  { tab: 'Deck', target: 'deck-tab' },
] as const;

function TabTourMarkers() {
  const { registerTarget } = useTour();
  const tabBarHeight = useTabBarHeight();
  return (
    <>
      {TAB_TOUR_MARKERS.map(({ tab, target }) => (
        <View
          key={target}
          ref={registerTarget(target)}
          pointerEvents="none"
          nativeID={`${target}-tour-marker`}
          style={[
            styles.tabTourMarker,
            {
              height: tabBarHeight,
              left: `${(TABS.findIndex((t) => t.name === tab) / TABS.length) * 100}%`,
              width: `${100 / TABS.length}%`,
            },
          ]}
        />
      ))}
    </>
  );
}

// SPEED ROUND: these two keep their own state, so opening one draws that one
// and not the whole app around it. (See deckCardModal.ts / postDetailModal.ts.)
const GlobalDeckCard = React.memo(function GlobalDeckCard() {
  const [deckCardId, setDeckCardId] = useDeckCardModalState();
  const { isComplete: isDeckCardComplete, markComplete } = useDeckProgress();
  const { fullContentAccess } = useMembership();
  return (
    <DeckCardDetailModal
      card={deckCardId ? DECK_CARDS.find((c) => c.id === deckCardId) ?? null : null}
      onClose={() => setDeckCardId(null)}
      isComplete={deckCardId ? isDeckCardComplete(deckCardId) : false}
      onMarkComplete={() => {
        if (deckCardId) markComplete(deckCardId);
      }}
      locked={!fullContentAccess}
    />
  );
});

const GlobalPostDetail = React.memo(function GlobalPostDetail() {
  const [searchPostId, setSearchPostId, searchPostScrollToCommentId] = usePostDetailModalState();
  const { posts } = useCommunity();
  const { communityAccess } = useMembership();
  return (
    <PostDetailModal
      post={searchPostId ? posts.find((p) => p.id === searchPostId) ?? null : null}
      onClose={() => setSearchPostId(null)}
      canInteract={communityAccess === 'full'}
      scrollToCommentId={searchPostScrollToCommentId}
    />
  );
});

// Always on the page but almost never showing: only drawn again when
// something they are handed really changes.
const StillInvite = React.memo(InviteFriendModal);
const StillBadgeCelebration = React.memo(BadgeCelebrationOverlay);
const StillCardCollected = React.memo(CardCollectedOverlay);
const StillBadgeBubble = React.memo(BadgeBubble);
const StillReactionsSheet = React.memo(ReactionsSheet);
const StillShareCard = React.memo(CompletionShareCardOverlay);
const StillHomeScreenGuide = React.memo(AddToHomeScreenGuideOverlay);
const StillTrialExpiry = React.memo(TrialExpiryModal);
const StillTour = React.memo(TourOverlay);
const StillCelebration = React.memo(PurchaseCelebrationOverlay);
const StillMenu = React.memo(SidebarDrawer);
const StillTopBar = React.memo(AppTopBar);
const StillTabBarMarker = React.memo(TabBarTourMarker);
const StillTabMarkers = React.memo(TabTourMarkers);

type MainAppProps = {
  messagesOpen: boolean;
  onOpenMessages: () => void;
  onCloseMessages: () => void;
  groupChatOpen: boolean;
  onOpenGroupChat: () => void;
  onCloseGroupChat: () => void;
};

function MainApp({
  messagesOpen,
  onOpenMessages,
  onCloseMessages,
  groupChatOpen,
  onOpenGroupChat,
  onCloseGroupChat,
}: MainAppProps) {
  // All of this popup's own gating (member state settling, the checkout
  // redirect window, the shared interruption slot, and its own
  // session/in-person-arrival rules) now lives inside the hook itself —
  // see upgradeNudge.ts.
  useWeeklyUpgradeNudge();
  // Hides the bottom tab bar the moment any field is focused and the
  // keyboard opens, app-wide — previously only the hamburger drawer hid it,
  // so an open keyboard plus the tab bar could cover most of a form (the
  // Weekly Challenge score form especially).
  const keyboardVisible = useKeyboardVisible();
  const [searchOpen, setSearchOpen] = useState(false);
  // Lifted out of SearchModal itself -- a WORKOUTS result closes search to
  // switch tabs (see SearchModal.tsx's handleSelect), which unmounts it and
  // would otherwise drop the query. Keeping it here means reopening search
  // afterward (or after any other result's destination closes) lands back
  // on the exact same results, per the app-wide "back retraces your path"
  // rule this round's search fixes need to honor.
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMemberId, setSearchMemberId] = useMemberProfileModalState();
  const { fullContentAccess } = useMembership();
  // PERFORMANCE ROUND, requirement 6 — "start fetching the chat in the
  // background when the app opens." MainApp is mounted exactly once per
  // signed-in session (never remounted by tab switches, the hamburger
  // drawer, or any of the overlays it renders), so this fires once, as
  // early as the app genuinely knows the member has real chat access —
  // never for a Dockside account, which can't open the chat at all (see
  // DocsGroupChatScreen's own identical fullContentAccess gate).
  // CommunityScreen.tsx's own focus effect is the second, belt-and-
  // suspenders trigger named in the same requirement ("or the Community
  // tab is shown") — prefetchGroupChat's own in-flight dedupe means
  // calling it from both places is cheap, never two real network round
  // trips racing each other.
  const { user: groupChatPrefetchUser } = useAuth();
  useEffect(() => {
    if (fullContentAccess && groupChatPrefetchUser) prefetchGroupChat(groupChatPrefetchUser.id);
  }, [fullContentAccess, groupChatPrefetchUser]);
  // SOMBLE SWITCHOVER ROUND, task 6 — "when a user whose email matches a
  // class_pack row signs in... automatically grant the row's credits."
  // No tier gate, same as the Message Doc prefetch right below — a
  // not-yet-granted switchover class pack holder can sign in on any tier
  // at all (there's no checkout involved for this one; it's a free, admin-
  // recorded credit). The real RPC (switchover_claim_class_pack_for_me)
  // is a genuine no-op for every account that doesn't match, or already
  // has, so firing this on every re-render of this effect (a token
  // refresh, say) is harmless.
  useEffect(() => {
    if (groupChatPrefetchUser) claimSwitchoverClassPackOnSignIn();
  }, [groupChatPrefetchUser]);
  // MESSAGE DOC ROUND, JOB 1 — "prefetch the member's thread when the app
  // loads or when the drawer opens." Unlike group chat, MESSAGE DOC has no
  // tier gate at all — every signed-in account gets this, fired here
  // (app load) and again, below, whenever the hamburger drawer opens
  // (both functions are cheap, in-flight-deduped "what's new" fetches —
  // see docsInboxCache.ts — so calling this twice is never two real
  // network round trips racing each other). isDocsInboxAdmin decides
  // which of the two things actually needs fetching: Doc's own thread
  // LIST, or the signed-in member's own single thread.
  const isDocsInboxAdmin = useCanModerate();
  useEffect(() => {
    if (!groupChatPrefetchUser) return;
    if (isDocsInboxAdmin) prefetchThreadSummaries();
    else prefetchMyThread(groupChatPrefetchUser.id);
  }, [groupChatPrefetchUser, isDocsInboxAdmin]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  useEffect(() => {
    if (!sidebarOpen || !groupChatPrefetchUser) return;
    if (isDocsInboxAdmin) prefetchThreadSummaries();
    else prefetchMyThread(groupChatPrefetchUser.id);
  }, [sidebarOpen, groupChatPrefetchUser, isDocsInboxAdmin]);
  // CHECKPOINT 3 TUNE UP 3, item 3 — the old "reset the count to 0 on open
  // or foreground" mechanism this block used to run is gone outright, not
  // adapted: opening the app (or bringing it back to the front) no longer
  // clears anything by itself, only a real read action does (see
  // NotificationsContext's own markRead/markAllRead/markTypeRead and its
  // own visibilitychange -> refetch effect, which re-syncs with whatever
  // happened elsewhere without ever resetting the real count to 0 on its
  // own). The device badge itself now follows that real count live, via
  // NotificationsContext's own syncAppBadge effect -- there's nothing left
  // for this file to drive directly.
  const [profileOpen, setProfileOpen] = useState(false);
  const [membershipsOpen, setMembershipsOpen, membershipsMode] = useMembershipsModalState();
  const [myWorkoutsOpen, setMyWorkoutsOpen] = useState(false);
  const [closeFriendsOpen, setCloseFriendsOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [adminRosterOpen, setAdminRosterOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [trophyCaseOpen, setTrophyCaseOpen] = useState(false);
  const [memberManagerOpen, setMemberManagerOpen] = useState(false);
  const [foundingFiftyAdminOpen, setFoundingFiftyAdminOpen] = useState(false);
  const [emailAdminOpen, setEmailAdminOpen] = useState(false);
  const [switchoverAdminOpen, setSwitchoverAdminOpen] = useState(false);
  const [pushSetupOpen, setPushSetupOpen] = useState(false);
  const [announcementsOpen, setAnnouncementsOpen] = useState(false);
  // CHECKPOINT 2: ADD TO HOME SCREEN GUIDE -- the one manual trigger
  // (the hamburger drawer's own row, and the small reminder banner's own
  // tap target) shares this single piece of state; the FIRST automatic
  // appearance on sign in is decided independently inside the overlay
  // itself (see homeScreenGuideGate.ts/AddToHomeScreenGuide.tsx) and
  // never touches this flag at all.
  const [homeScreenGuideManualOpen, setHomeScreenGuideManualOpen] = useState(false);
  // Reported upward by the overlay itself (see AddToHomeScreenGuide.tsx's
  // own onFullVisibleChange) -- true while either the auto triggered
  // first sign in guide or a manual reopen is actually on screen, folded
  // into tabBarHidden below the same way sidebarOpen/groupChatOpen already
  // are.
  const [homeScreenGuideFullVisible, setHomeScreenGuideFullVisible] = useState(false);
  const [contentLibraryOpen, setContentLibraryOpen] = useState(false);
  const [docsInboxOpen, setDocsInboxOpen] = useState(false);
  // CHECKPOINT 8 TUNE UP 14, item 4 -- a Message Doc notification tapped
  // by Doc carries exactly which member's thread it's about; this is the
  // one piece of state that threads that id into DocsInboxScreen's own
  // initialThread prop so the deep link lands directly on that
  // conversation rather than the bare thread list. Deliberately NOT fed
  // through useScreenUrlSync -- a reload landing back on "whichever
  // member's thread was open" isn't something any other nested screen's
  // own URL restore does either (e.g. Settings never remembers a scroll
  // position), and the one real moment this matters, a fresh push tap,
  // always re-sets it fresh anyway.
  // An object rather than a bare id, so a second notification from the same
  // member reopens the thread even if Doc has since gone back to the list.
  const [docsInboxInitialThread, setDocsInboxInitialThread] = useState<{ memberId: string } | null>(null);
  // CHECKPOINT 3 TUNE UP 3, item 2 -- the bell's own inbox, opened from
  // AppTopBar on every tab (never nested under the hamburger drawer, so
  // there's no "which screen am I backing out of" ambiguity the way
  // sidebarOpen's own nested screens have).
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [messagesDraft, setMessagesDraft] = useState<string | undefined>(undefined);
  const [scheduleOpen, setScheduleOpen] = useScheduleModalState();
  const [movementVaultOpen, setMovementVaultOpen, movementVaultInitialId, movementVaultReturnLabel] =
    useMovementVaultModalState();
  const [activeTab, setActiveTab] = useState('Community');
  // Hidden, web-only diagnostic tool -- see DebugOverlay.web.tsx and the
  // 5-tap gesture on the wordmark in AppTopBar.tsx. No UI affordance
  // anywhere hints this exists; it's purely a debugging aid for real-
  // device geometry reports (see AGENTS.md's safe-area writeup) that
  // Playwright can't reproduce (no real home indicator/notch).
  const [debugOverlayOpen, setDebugOverlayOpen] = useState(false);

  const { markRead, markTypeRead } = useNotifications();
  // CHECKPOINT 3 TUNE UP 3, item 4 -- "until the member opens that tab or
  // reads the item." activeTab is already the one real signal this file
  // tracks for which tab is actually showing (see NavigationContainer's
  // own onStateChange below) -- this fires every time it changes, and is
  // a genuine no-op for a tab with no unreadType at all, or one that's
  // already read.
  useEffect(() => {
    const tab = TABS.find((t) => t.name === activeTab);
    if (tab?.unreadType) markTypeRead(tab.unreadType);
  }, [activeTab, markTypeRead]);

  // Reopens Memberships (and, on a real success, polls for the webhook then
  // celebrates) after Stripe Checkout / the billing portal redirects back.
  useCheckoutRedirect(() => setMembershipsOpen(true));

  // EDIT EVERYTHING ROUND, item 5 -- this used to close Trophy Case
  // outright (setTrophyCaseOpen(false)) before opening Messages on top of
  // it, so a member who tapped VERIFY OWNERSHIP, sent the photo, and then
  // closed Messages landed back at the hamburger drawer's own menu list,
  // not back at Trophy Case -- a real "didn't retrace your path" gap,
  // confirmed by reading sidebarOpen's own handling (Trophy Case is always
  // opened via openNested, which leaves sidebarOpen true the whole time
  // it's open) rather than assumed. Trophy Case is now left open; Messages
  // stacks on top of it instead, the identical "a door opens on top, never
  // closing what's underneath" shape Search's own DECK CARDS/COMMUNITY/
  // MEMBERS/MOVEMENTS results already use. Messages' own ScreenOverlay was
  // moved to render AFTER Trophy Case's below specifically so it paints on
  // top here -- the one JSX reorder needed, since both share the same
  // fixed zIndex and otherwise stack by declaration order. Safe everywhere
  // else: trophyCaseOpen is only ever set true from the drawer's own THE
  // TROPHY CASE row, and every other nested drawer screen is mutually
  // exclusive with it by construction (reaching a different row means
  // backing out of whatever's currently covering the drawer's menu list
  // first), so this is the one real combination that ever coexists.
  const openMessagesForJokerVerification = () => {
    setMessagesDraft("Here's proof I own the physical Deck of WODs, photo attached.");
    onOpenMessages();
  };

  // A membership purchase can complete from deep inside the hamburger menu
  // (Memberships), not just fresh out of onboarding — close whatever's open
  // over the tab bar and jump to Community so GET STARTED always lands
  // there, per spec.
  const closeEverythingAndGoToCommunity = useStable(() => {
    setSidebarOpen(false);
    setMembershipsOpen(false);
    navigateToTab('Community');
  });

  // Round 30: a real device reported that tapping a bottom tab while
  // Movement Vault's detail view was open lit the tab gold (react-navigation
  // genuinely registered the press and switched its own active route) but
  // nothing on screen changed — Movement Vault, a non-fullBleed ScreenOverlay
  // (see its own comment: "stops just short of the bottom tab bar... the
  // user can jump straight to another tab without first backing out"),
  // kept covering the newly-active tab's content with nothing closing it.
  // Every ScreenOverlay rendered below that leaves the tab bar visible when
  // opened from its normal (non-sidebar) entry point has the identical
  // structural gap — none of them close themselves on a tab press, since
  // nothing needed to before this bug was found. This one function, wired
  // to the Tab.Navigator's own `tabPress` event (every press, including on
  // the already-active tab — see RootNavigator), closes every one of them
  // unconditionally; at most one is ever actually open, so closing the rest
  // is a no-op. Overlays that already force `tabBarHidden` (the hamburger
  // drawer, DOC'S GROUP CHAT) are deliberately excluded — the tab bar isn't
  // rendered at all while they're open, so a tab press can't reach it in
  // the first place. The AppModal-based true modals (DeckCardDetailModal,
  // PostDetailModal, InviteFriendModal) are also excluded: their own
  // full-screen backdrop (zIndex 1000, above the tab bar's own stacking
  // context) already wins hit-testing over the tab bar underneath, so a tap
  // there closes the modal instead of ever reaching a tab button — verified
  // directly with Playwright, not assumed from reading the stacking order.
  const closeAllOverlays = () => {
    setSearchOpen(false);
    setSearchMemberId(null);
    setProfileOpen(false);
    setMembershipsOpen(false);
    setMyWorkoutsOpen(false);
    setCloseFriendsOpen(false);
    setAdminRosterOpen(false);
    setSettingsOpen(false);
    setTrophyCaseOpen(false);
    setMemberManagerOpen(false);
    setFoundingFiftyAdminOpen(false);
    setEmailAdminOpen(false);
    setSwitchoverAdminOpen(false);
    setContentLibraryOpen(false);
    setDocsInboxOpen(false);
    setDocsInboxInitialThread(null);
    setScheduleOpen(false);
    setMovementVaultOpen(false);
    setPushSetupOpen(false);
    setAnnouncementsOpen(false);
    setNotificationsOpen(false);
    setMessagesDraft(undefined);
    onCloseMessages();
    // CHECKPOINT 6 TUNE UP 2: a day opened from Your Workouts'
    // own list is exactly the same shape of thing every
    // other branch above already resets on a tab press -- including a
    // direct re-tap of the already-active tab, which should return that
    // tab to its own home state (the list), the same way every other app's
    // tab bar already works.
    closeDocsWodsDay();
  };

  // CHECKPOINT 6, item 5: the one extra line docsCowsBackOrigin.ts needs on
  // top of what tabPress already does -- recording which tab's own button
  // was just tapped, so a direct tap on DOC'S COWS itself never shows a
  // back button, only ever a navigateToTab('DocsCows') call made from
  // code (the calendar, a notification, Community). Route keys are always
  // "<name>-<nanoid>" (see createRouteFromAction.js) and none of this
  // app's own route names contain a hyphen, so the first one is always the
  // real boundary regardless of what nanoid's own alphabet produces after
  // it.
  const handleTabPress = (event: { target?: string }) => {
    closeAllOverlays();
    const target = event?.target;
    if (target) {
      const dash = target.indexOf('-');
      if (dash > 0) {
        recordDirectTabPress(target.slice(0, dash));
        // SPEED ROUND: the top bar changes in the same frame as the tab,
        // instead of a second one after it.
        setActiveTab(target.slice(0, dash));
      }
    }
  };

  const docsCowsBackTarget = useDocsCowsBackTarget();

  // CHECKPOINT 6 TUNE UP 2: which day, if any, Your Workouts currently
  // has open as a detail view -- read here (it is
  // rendered as a real Tab.Screen component, so it can never receive
  // a prop directly from MainApp the way an overlay screen can; see
  // weekDayDetail.ts's own top comment for the module-ref pattern this
  // reuses) purely so AppTopBar's back button and screenUrlSync's own URL
  // mirror both have something real to read.
  const docsWodsOpenDay = useDocsWodsOpenDay();
  const setDocsWodsOpenDayForUrl = (v: OpenWorkoutDay | null) => {
    if (v) openDocsWodsDay(v);
    else closeDocsWodsDay();
  };

  // CHECKPOINT 6, item 6: every one of this screen's own overlay booleans,
  // mirrored into the real address bar -- see screenUrlSync.ts's own top
  // comment for the full design. Deliberately NOT given to closeAllOverlays
  // itself (that function exists for a different, narrower reason -- what
  // a real tab-bar press should close, which correctly never touches
  // sidebarOpen/groupChatOpen at all, see its own history) -- this instead
  // reaches every one of them, since restoring an arbitrary URL has to be
  // able to land on any of them.
  useScreenUrlSync(
    {
      activeTab,
      sidebarOpen,
      searchOpen,
      notificationsOpen,
      searchMemberId,
      messagesOpen,
      groupChatOpen,
      profileOpen,
      membershipsOpen,
      myWorkoutsOpen,
      closeFriendsOpen,
      adminRosterOpen,
      settingsOpen,
      trophyCaseOpen,
      memberManagerOpen,
      foundingFiftyAdminOpen,
      emailAdminOpen,
      switchoverAdminOpen,
      pushSetupOpen,
      announcementsOpen,
      contentLibraryOpen,
      docsInboxOpen,
      scheduleOpen,
      movementVaultOpen,
      docsWodsOpenDay,
    },
    {
      setSidebarOpen,
      setSearchOpen,
      setNotificationsOpen,
      setSearchMemberId,
      onOpenMessages,
      onCloseMessages,
      onOpenGroupChat,
      onCloseGroupChat,
      setProfileOpen,
      setMembershipsOpen,
      setMyWorkoutsOpen,
      setCloseFriendsOpen,
      setAdminRosterOpen,
      setSettingsOpen,
      setTrophyCaseOpen,
      setMemberManagerOpen,
      setFoundingFiftyAdminOpen,
      setEmailAdminOpen,
      setSwitchoverAdminOpen,
      setPushSetupOpen,
      setAnnouncementsOpen,
      setContentLibraryOpen,
      setDocsInboxOpen,
      setScheduleOpen,
      setMovementVaultOpen,
      setDocsWodsOpenDay: setDocsWodsOpenDayForUrl,
    }
  );

  // CHECKPOINT 3, item 1a: "tapping a notification opens the app straight
  // to the right screen." notificationDeepLink.ts's own top comment
  // describes the two delivery paths a REAL push notification tap has to
  // handle -- a brand new tab (read once at module load, consumed the
  // instant NavigationContainer's own onReady fires, the one deterministic
  // signal that navigateToTab's real navigate() calls will actually do
  // something rather than silently no-op against a not-yet-mounted
  // navigator) and an already-open tab (told via public/sw.js's own
  // postMessage, handled by the live listener registered below).
  // closeAllOverlays runs first either way, since an already-open tab
  // could have anything on screen -- the hamburger drawer, Settings, a
  // locked-content prompt -- at the moment the tap actually arrives.
  //
  // CHECKPOINT 3 TUNE UP 3, item 2: the NOTIFICATIONS inbox's own row tap
  // needs this exact same "given an intent, open the right screen" logic
  // -- "tapping a row... opens the exact screen the push would have
  // opened" -- so it's pulled out into its own function, openPushIntent
  // Destination, taking an already-known intent directly rather than
  // consuming one from notificationDeepLink.ts's own URL-based mechanism.
  const openPushIntentDestination = (intent: PushNotificationIntent) => {
    closeAllOverlays();
    // These cover the destination too, and closeAllOverlays leaves them
    // alone because a tab press can never reach them.
    setSidebarOpen(false);
    onCloseGroupChat();
    closePostDetails();
    if (intent.kind === 'post') {
      navigateToTab('Community');
      if (intent.id) openPostDetail(intent.id, intent.commentId);
    } else if (intent.kind === 'cow') {
      navigateToTab('DocsCows');
    } else if (intent.kind === 'memberships') {
      // openMemberships(), not navigateToTab + a local setter -- this is
      // the one "open from anywhere" module ref already built for exactly
      // this, mirrored from the identical "unlock" prompts elsewhere in
      // this file, and it stacks over whichever tab is already active
      // without forcing a tab change of its own (matching
      // useCheckoutRedirect's own identical, unmodified behavior a few
      // lines above).
      openMemberships('all');
    } else if (intent.kind === 'message') {
      // CHECKPOINT 8 TUNE UP 14, item 4 -- the same ?notif=message&id=...
      // deep link means two different real screens depending on who's
      // signed in: Doc (an id means "open THIS member's own thread in my
      // inbox") or a member (there's no id at all; her real destination is
      // always her own one Message Doc thread, no matter what, since the
      // server never has any other thread to point a member's own
      // notification at).
      if (isDocsInboxAdmin && intent.id) {
        setDocsInboxInitialThread({ memberId: intent.id });
        setDocsInboxOpen(true);
      } else {
        onOpenMessages();
      }
    } else if (intent.kind === 'groupchat') {
      // CHECKPOINT 8 TUNE UP 14, item 6 -- a group chat @mention. Only one
      // real screen this could ever mean.
      onOpenGroupChat();
    } else {
      // 'class', 'community', and 'announcement' all land correctly on
      // Community: a class reminder's own server-side url code
      // deliberately carries no session id at all (see migration_054.sql's
      // schedule_class_reminder/notify_class_session_change -- there's no
      // more specific "right screen" to target without one, and Community's
      // own rolling date strip already shows the real class card for
      // whichever near-term day the reminder is actually about); and an
      // announcement has no separate detail screen of its own to open --
      // its real "right screen" is the banner already pinned to the top of
      // Community (AnnouncementBanner.tsx), per item 5's own spec.
      navigateToTab('Community');
    }
  };

  const handlePushNotificationIntent = () => {
    const intent = consumePushNotificationIntent();
    if (!intent) return;
    openPushIntentDestination(intent);
  };

  // The app was closed when the push was tapped. Its screen can only open
  // once the tabs are ready AND useScreenUrlSync's own first effect above has
  // run: that one closes every screen before restoring the address bar's, so
  // anything opened earlier was closed again on the spot.
  const navigationReadyRef = useRef(false);
  const screenRestoredRef = useRef(false);
  const openColdStartPush = () => {
    if (!navigationReadyRef.current || !screenRestoredRef.current) return;
    if (hasPushNotificationIntent()) handlePushNotificationIntent();
  };
  useEffect(() => {
    screenRestoredRef.current = true;
    openColdStartPush();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The app was already open when the push was tapped. The listener is
  // handed the intent itself, and reads the latest render through a ref.
  const openPushIntentRef = useRef(openPushIntentDestination);
  openPushIntentRef.current = openPushIntentDestination;
  useEffect(() => {
    setPushNotificationLiveListener((intent) => openPushIntentRef.current(intent));
    return () => setPushNotificationLiveListener(null);
  }, []);

  // CHECKPOINT 3 TUNE UP 3, item 2: "tapping a row marks it read and opens
  // the exact screen the push would have opened." notifications.url (the
  // real row's own short code, the identical one send-push's payload was
  // built from) is read back through parsePushUrlCode -- this file's own
  // client-side mirror of the server's buildPushDeepLinkUrl switch -- and
  // handed straight to openPushIntentDestination above, no URL round trip
  // needed at all.
  const handleNotificationRowOpen = (item: NotificationRow) => {
    markRead(item.id);
    openPushIntentDestination(parsePushUrlCode(item.url));
  };

  // A conversation is always a full screen of its own, however it was
  // opened: the menu, a push, or a row in the notifications list.
  const tabBarHidden =
    sidebarOpen || keyboardVisible || groupChatOpen || messagesOpen || docsInboxOpen || homeScreenGuideFullVisible;

  // SPEED ROUND: the same functions every time, so the screens under and
  // behind whatever just opened are left alone.
  const onTabPress = useStable(handleTabPress);
  const openGroupChat = useStable(onOpenGroupChat);
  const openSidebar = useStable(() => setSidebarOpen(true));
  const openSearch = useStable(() => setSearchOpen(true));
  const openNotifications = useStable(() => setNotificationsOpen(true));
  const openDebugOverlay = useStable(() => setDebugOverlayOpen(true));
  const closeInvite = useStable(() => setInviteOpen(false));
  const openGuide = useStable(() => {
    guideFromMenuRef.current = false;
    setHomeScreenGuideManualOpen(true);
  });
  const closeGuide = useStable(() => setHomeScreenGuideManualOpen(false));
  // The guide's menu row closes the menu first, so BACK opens it again. From
  // Settings or the banner, what the member came from is still underneath.
  const guideFromMenuRef = useRef(false);
  const backFromGuide = useStable(() => {
    setHomeScreenGuideManualOpen(false);
    if (guideFromMenuRef.current) setSidebarOpen(true);
    guideFromMenuRef.current = false;
  });
  const goBackFromTopBar = useStable(() => {
    if (activeTab === 'DocsWods' && docsWodsOpenDay) {
      closeDocsWodsDay();
      return;
    }
    goBackFromDocsCows();
  });
  const onOpenMessagesStable = useStable(onOpenMessages);
  const menuActions = useRef({
    onOpenMessages: onOpenMessagesStable,
    onClose: () => setSidebarOpen(false),
    onOpenProfile: () => setProfileOpen(true),
    onOpenMemberships: () => openMemberships('all'),
    onOpenMyWorkouts: () => setMyWorkoutsOpen(true),
    onOpenCloseFriends: () => setCloseFriendsOpen(true),
    onOpenAdminRoster: () => setAdminRosterOpen(true),
    onOpenSettings: () => setSettingsOpen(true),
    onOpenTrophyCase: () => setTrophyCaseOpen(true),
    onOpenMemberManager: () => setMemberManagerOpen(true),
    onOpenFoundingFiftyAdmin: () => setFoundingFiftyAdminOpen(true),
    onOpenEmailAdmin: () => setEmailAdminOpen(true),
    onOpenSwitchoverAdmin: () => setSwitchoverAdminOpen(true),
    onOpenPushSetup: () => setPushSetupOpen(true),
    onOpenAnnouncements: () => setAnnouncementsOpen(true),
    onOpenContentLibrary: () => setContentLibraryOpen(true),
    onOpenDocsInbox: () => setDocsInboxOpen(true),
    onOpenInvite: () => setInviteOpen(true),
    onOpenAddToHomeScreen: () => {
      guideFromMenuRef.current = true;
      setHomeScreenGuideManualOpen(true);
    },
  }).current;

  return (
    <NavigationContainer
      ref={navigationRef}
      onReady={() => {
        navigationReadyRef.current = true;
        openColdStartPush();
      }}
      onStateChange={(state) => {
        const route = state?.routes[state.index ?? 0];
        if (route) {
          setActiveTab(route.name);
          recordActiveRouteChange(route.name);
        }
      }}
    >
      <View style={styles.mainAppRoot}>
        <StillTopBar
          subtitle={TAB_SUBTITLES[activeTab]}
          onOpenSidebar={openSidebar}
          onOpenSearch={openSearch}
          onOpenGroupChat={activeTab === 'Community' ? openGroupChat : undefined}
          onOpenNotifications={openNotifications}
          onOpenDebugOverlay={Platform.OS === 'web' ? openDebugOverlay : undefined}
          // CHECKPOINT 6 TUNE UP 2, item 1: a day opened from the list
          // on Your Workouts gets the exact
          // same top-left back arrow every other screen reached by tapping
          // into something already shows -- never the hamburger icon while
          // that detail view is open.
          showBackButton={
            (activeTab === 'DocsCows' && !!docsCowsBackTarget) ||
            (activeTab === 'DocsWods' && !!docsWodsOpenDay)
          }
          onBackPress={goBackFromTopBar}
        />
        <PreviewBanner />
        <TabBarHiddenContext.Provider value={tabBarHidden}>
          <RootNavigator onTabPress={onTabPress} />
        </TabBarHiddenContext.Provider>
        {!tabBarHidden && (
          <SafeAreaBottomFill nativeID="tab-bar-safe-area-fill" backgroundColor={colors.card} />
        )}
        <StillTabBarMarker />
        <StillTabMarkers />
      </View>
      <DebugOverlay visible={debugOverlayOpen} onClose={() => setDebugOverlayOpen(false)} />
      {/* fullBleed is tied to `keyboardVisible`, not unconditional -- a real
          device report corrected the previous round's fix: with the
          keyboard CLOSED, the four tabs must stay visible and tappable
          underneath search (same as any other non-fullBleed secondary
          screen), and only need hiding while the keyboard is actually open
          and the Round 17 shell can be resizing #root (the overlay then
          needs to cover the full shrunk shell, same reasoning as DOC'S
          GROUP CHAT). `searchOpen` itself was dropped from `tabBarHidden`/
          the fill condition above for the same reason -- `keyboardVisible`
          alone already covers the one case that actually needs hiding. */}
      <ScreenOverlay visible={searchOpen} fullBleed={keyboardVisible} topBasePadding={60}>
        <SearchModal visible={searchOpen} onClose={() => setSearchOpen(false)} query={searchQuery} onQueryChange={setSearchQuery} />
      </ScreenOverlay>
      {/* CHECKPOINT 3 TUNE UP 3, item 2 -- the bell's own inbox. Reached
          only from AppTopBar's bell icon, never nested under the hamburger
          drawer, so a plain non-fullBleed overlay (same shape as the
          member-profile-from-search screen right below) is all this ever
          needs -- the tab bar stays visible and tappable underneath. */}
      <ScreenOverlay visible={notificationsOpen} topBasePadding={60}>
        <NotificationsScreen
          visible={notificationsOpen}
          onClose={() => setNotificationsOpen(false)}
          onOpenItem={handleNotificationRowOpen}
        />
      </ScreenOverlay>
      {/* Global, App.tsx-level singletons a search result opens straight
          into (see deckCardModal.ts / postDetailModal.ts /
          memberProfileModal.ts) -- deliberately NOT closing `searchOpen`
          first, so the overlay above stays mounted underneath whichever of
          these is open. AppModal's own portal (DeckCardDetailModal,
          PostDetailModal) renders above every ScreenOverlay regardless; the
          member result below is a ScreenOverlay itself (sharing the family's
          zIndex 500), so its JSX position -- after Search's own ScreenOverlay
          -- is what keeps it stacked above Search. Closing any of these just
          reveals Search again exactly as it was, query and results intact. */}
      {/* Round 30: this ONE global singleton is the real door every
          openDeckCard() caller app-wide actually opens (Search's own DECK
          CARDS result, same as Movement Vault's former APPEARS IN leak) --
          gating `locked` here, once, closes every door at the single real
          choke point instead of trusting each caller to remember to check
          first. A limited tier (no Deck access) gets the same "JOIN THE
          BOATHOUSE" lock treatment the Deck tab itself already shows,
          never the real card content or its own MARK COMPLETE button. */}
      <GlobalDeckCard />
      <StillBadgeCelebration />
      <StillCardCollected />
      <StillReactionsSheet />
      <StillBadgeBubble />
      <StillShareCard />
      <GlobalPostDetail />
      {/* Reuses the exact same ProfileScreen the signed-in member edits
          their own profile with -- passing `memberId` switches it into a
          read-only "viewing someone else" render (see ProfileScreen.tsx).
          Replaces the Round 18 MemberProfileModal placeholder (avatar + name
          only), which is now deleted. Non-fullBleed, same as Profile/My
          Workouts/Close Friends -- this isn't keyboard-driven, so the tab
          bar stays visible underneath. */}
      <ScreenOverlay visible={!!searchMemberId} topBasePadding={60}>
        <ProfileScreen visible={!!searchMemberId} memberId={searchMemberId} onClose={() => setSearchMemberId(null)} />
      </ScreenOverlay>
      <ScreenOverlay visible={sidebarOpen} fullBleed topFillColor={colors.green} topBasePadding={60}>
        <StillMenu visible={sidebarOpen} {...menuActions} />
      </ScreenOverlay>
      {/* Rendered directly above (before) Messages' own ScreenOverlay
          below -- EDIT EVERYTHING ROUND, item 5: the one case these two
          screens are ever BOTH open at once is the Joker VERIFY OWNERSHIP
          flow (openMessagesForJokerVerification, above), which leaves
          Trophy Case open and opens Messages on top of it rather than
          closing it first. ScreenOverlay gives every instance the same
          fixed zIndex, so sibling stacking order is what decides which one
          paints on top -- this has to render first (underneath) for
          Messages to correctly cover it, with nothing else in the app ever
          depending on the reverse. */}
      <ScreenOverlay visible={trophyCaseOpen} fullBleed={sidebarOpen} topBasePadding={60}>
        <TrophyCaseScreen
          visible={trophyCaseOpen}
          onClose={() => setTrophyCaseOpen(false)}
          onVerifyJoker={openMessagesForJokerVerification}
        />
      </ScreenOverlay>
      {/* Rows nested under the drawer: fullBleed only while the drawer itself
          is still open (opened from the hamburger), so backing out reveals
          the menu list, not the tab bar underneath. Their other entry points
          (e.g. the schedule strip link) leave sidebarOpen false and keep the
          original non-fullBleed behavior. Message Doc and Doc's Inbox are
          always fullBleed: see tabBarHidden above. */}
      <ScreenOverlay visible={messagesOpen} fullBleed topBasePadding={60}>
        {/* MESSAGE DOC ROUND, JOB 1, item 3 — the same real-device-crash
            backstop DOC'S GROUP CHAT already carries (see that screen's
            own ScreenErrorBoundary comment below for the full reasoning):
            whatever actually goes wrong inside this thread, the rest of
            the app survives, with a real way all the way out (onBack)
            alongside TRY AGAIN. Unmounting via ScreenOverlay's own
            `!visible` early-return means reopening after a caught error
            gets a genuinely fresh boundary instance. */}
        <ScreenErrorBoundary
          label="MESSAGE DOC DIRECTLY"
          onBack={() => {
            setMessagesDraft(undefined);
            onCloseMessages();
          }}
        >
          <MessagesScreen
            visible={messagesOpen}
            onClose={() => {
              setMessagesDraft(undefined);
              onCloseMessages();
            }}
            initialDraft={messagesDraft}
          />
        </ScreenErrorBoundary>
      </ScreenOverlay>
      {/* Deliberately hardcoded `fullBleed` — DOC'S GROUP CHAT is always a
          true full screen takeover, matching the one other screen in the
          app that's a real full-bleed takeover: the hamburger drawer
          itself. Member report on a real phone: with fullBleed tied to
          sidebarOpen, opening the chat from the top bar icon left the
          Community tab's content (and the tab bar) still
          visible/scrollable behind it — the tab bar hiding below
          (tabBarHidden includes groupChatOpen) is the other half of
          actually covering everything, not just this overlay's own box.
          STABILITY ROUND: the top-right icon is now the chat's ONLY entry
          point (see SidebarDrawer.tsx's/IdentitySidebar.tsx's own matching
          comments) — sidebarOpen can therefore never be true while
          groupChatOpen is, so the real double-mount this round found and
          fixed (both the hamburger drawer's full render tree and this
          entire screen active at once) can't recur by construction,
          independent of fullBleed itself. */}
      <ScreenOverlay visible={groupChatOpen} fullBleed>
        {/* Unmounting via ScreenOverlay's own `!visible` early-return
            (rather than toggling a prop) means reopening after a caught
            error gets a genuinely fresh ScreenErrorBoundary instance —
            `hasError` naturally resets, no manual key/reset wiring needed.
            STABILITY ROUND, item 1 — onBack now gives a real way all the
            way out (closing this overlay, same as the screen's own BACK
            button) alongside TRY AGAIN, since a crash severe enough to
            reach this boundary can just happen again immediately on a
            bare retry if whatever's wrong is still true. This can't, and
            isn't meant to, catch a true WebKit content-process crash (a
            real OOM "black screen" is a process-level kill, not a JS
            exception any error boundary ever sees) — that class of
            failure is addressed by removing the real memory pressure
            instead (see the double-mount fix above and
            useGroupChat.ts's own un-downscaled-preview fix). */}
        <ScreenErrorBoundary label="DOC'S GROUP CHAT" onBack={onCloseGroupChat}>
          <DocsGroupChatScreen visible={groupChatOpen} onClose={onCloseGroupChat} />
        </ScreenErrorBoundary>
      </ScreenOverlay>
      <ScreenOverlay visible={membershipsOpen} fullBleed={sidebarOpen} topBasePadding={60}>
        <MembershipsScreen
          visible={membershipsOpen}
          onClose={() => setMembershipsOpen(false)}
          onlyFullAccess={membershipsMode === 'unlock'}
          onOpenInvite={() => setInviteOpen(true)}
        />
      </ScreenOverlay>
      <ScreenOverlay visible={myWorkoutsOpen} fullBleed={sidebarOpen} topBasePadding={60}>
        <MyWorkoutsScreen visible={myWorkoutsOpen} onClose={() => setMyWorkoutsOpen(false)} />
      </ScreenOverlay>
      <ScreenOverlay visible={closeFriendsOpen} fullBleed={sidebarOpen} topBasePadding={60}>
        <CloseFriendsScreen visible={closeFriendsOpen} onClose={() => setCloseFriendsOpen(false)} />
      </ScreenOverlay>
      <StillInvite visible={inviteOpen} onClose={closeInvite} />
      <ScreenOverlay visible={adminRosterOpen} fullBleed={sidebarOpen} topBasePadding={60}>
        <AdminRosterScreen visible={adminRosterOpen} onClose={() => setAdminRosterOpen(false)} />
      </ScreenOverlay>
      <ScreenOverlay visible={settingsOpen} fullBleed={sidebarOpen} topBasePadding={60}>
        <SettingsScreen
          visible={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          onOpenMemberships={() => {
            setSettingsOpen(false);
            openMemberships('all');
          }}
          onOpenProfile={() => setProfileOpen(true)}
          onOpenAddToHomeScreen={openGuide}
        />
      </ScreenOverlay>
      {/* After Settings, which opens it on top of itself. */}
      <ScreenOverlay visible={profileOpen} fullBleed={sidebarOpen} topBasePadding={60}>
        <ProfileScreen visible={profileOpen} onClose={() => setProfileOpen(false)} />
      </ScreenOverlay>
      <ScreenOverlay visible={memberManagerOpen} fullBleed={sidebarOpen} topBasePadding={60}>
        <MemberManagerScreen visible={memberManagerOpen} onClose={() => setMemberManagerOpen(false)} />
      </ScreenOverlay>
      <ScreenOverlay visible={foundingFiftyAdminOpen} fullBleed={sidebarOpen} topBasePadding={60}>
        <FoundingFiftyAdminScreen visible={foundingFiftyAdminOpen} onClose={() => setFoundingFiftyAdminOpen(false)} />
      </ScreenOverlay>
      <ScreenOverlay visible={emailAdminOpen} fullBleed={sidebarOpen} topBasePadding={60}>
        <EmailAdminScreen visible={emailAdminOpen} onClose={() => setEmailAdminOpen(false)} />
      </ScreenOverlay>
      <ScreenOverlay visible={switchoverAdminOpen} fullBleed={sidebarOpen} topBasePadding={60}>
        <SwitchoverScreen visible={switchoverAdminOpen} onClose={() => setSwitchoverAdminOpen(false)} />
      </ScreenOverlay>
      <ScreenOverlay visible={pushSetupOpen} fullBleed={sidebarOpen} topBasePadding={60}>
        <PushSetupScreen visible={pushSetupOpen} onClose={() => setPushSetupOpen(false)} />
      </ScreenOverlay>
      <ScreenOverlay visible={announcementsOpen} fullBleed={sidebarOpen} topBasePadding={60}>
        <AnnouncementsScreen visible={announcementsOpen} onClose={() => setAnnouncementsOpen(false)} />
      </ScreenOverlay>
      <ScreenOverlay visible={contentLibraryOpen} fullBleed={sidebarOpen} topBasePadding={60}>
        <ContentLibraryScreen visible={contentLibraryOpen} onClose={() => setContentLibraryOpen(false)} />
      </ScreenOverlay>
      <ScreenOverlay visible={docsInboxOpen} fullBleed topBasePadding={60}>
        {/* MESSAGE DOC ROUND, JOB 1, item 3 — the identical boundary added
            to MESSAGE DOC DIRECTLY above, for the same reason. */}
        <ScreenErrorBoundary
          label="DOC'S INBOX"
          onBack={() => {
            setDocsInboxOpen(false);
            setDocsInboxInitialThread(null);
          }}
        >
          <DocsInboxScreen
            visible={docsInboxOpen}
            onClose={() => {
              setDocsInboxOpen(false);
              setDocsInboxInitialThread(null);
            }}
            initialThread={docsInboxInitialThread}
          />
        </ScreenErrorBoundary>
      </ScreenOverlay>
      <ScreenOverlay visible={scheduleOpen} fullBleed={sidebarOpen} topBasePadding={60}>
        <FullScheduleScreen visible={scheduleOpen} onClose={() => setScheduleOpen(false)} />
      </ScreenOverlay>
      <ScreenOverlay visible={movementVaultOpen} fullBleed={sidebarOpen} topBasePadding={60}>
        <MovementVaultScreen
          visible={movementVaultOpen}
          onClose={() => setMovementVaultOpen(false)}
          initialMovementId={movementVaultInitialId}
          initialReturnLabel={movementVaultReturnLabel}
        />
      </ScreenOverlay>
      {/* Rendered first, before TrialExpiryModal/TourOverlay below -- this
          is also the one component that claims the shared interruption
          slot synchronously at module load (see homeScreenGuideGate.ts),
          before either of those two components' own mount effects could
          otherwise win a same-commit race to claim it first. */}
      <StillHomeScreenGuide
        manualOpen={homeScreenGuideManualOpen}
        onCloseManual={closeGuide}
        onBackManual={backFromGuide}
        onRequestOpen={openGuide}
        onFullVisibleChange={setHomeScreenGuideFullVisible}
      />
      <StillTrialExpiry />
      <StillTour />
      <StillCelebration onGetStarted={closeEverythingAndGoToCommunity} />
    </NavigationContainer>
  );
}

// Round 61 Part 2: see the showMemberStateLoading comment inside
// ResponsiveShell below.
const EXTRA_DATA_SETTLE_CAP_MS = 3000;

type ResponsiveShellProps = {
  onLayoutRootView: () => void;
};

function ResponsiveShell({ onLayoutRootView }: ResponsiveShellProps) {
  const {
    signedUp,
    justPurchased,
    stateLoading,
    stateRefetching,
    stateError,
    retryState,
  } = useMembership();
  const { loading: profileLoading, refetching: profileRefetching, error: profileError, retry: retryProfile } = useProfile();
  const { width } = useWindowDimensions();
  const [messagesOpen, setMessagesOpen] = useState(false);
  const [groupChatOpen, setGroupChatOpen] = useState(false);
  const [onboardingStep, setOnboardingStep] = useState<OnboardingStep>(FIRST_SIGNED_OUT_STEP);
  // Reactive read of the same gate the tour uses (see checkoutRedirectGate.ts).
  const checkoutGatePhase = useCheckoutGatePhase();
  // The loading takeover covers the whole "on the way to Stripe" span, and
  // the "back from Stripe, polling for the webhook" span — but the instant
  // the poll confirms (justPurchased flips true), the purchase celebration
  // (confetti + welcome modal) takes over instead. The tour stays blocked
  // by checkoutGatePhase itself all the way through GET STARTED — that's a
  // separate concern from what this loading screen shows.
  const showCheckoutGateLoading = checkoutGatePhase === 'redirecting' || (checkoutGatePhase === 'confirming' && !justPurchased);
  // Covers the OTHER gap: signing in, or reloading with an already-signed-in
  // session, both land here with `signedUp` true before the real
  // subscription/profile/admin reads have resolved even once — MembershipContext's
  // `tier` falls back to 'online_free' and `isAdmin` to false during that
  // window, which used to render straight into MainApp and show a member
  // whichever free-plan UI those defaults imply for a beat (wrong for a
  // trialing/paying member, and the reason the spotlight tour's stops could
  // end up anchored to the wrong elements — it fired against that transient
  // wrong layout). MainApp — and everything inside it — now doesn't mount at
  // all until this clears, so nothing plan-dependent ever has a chance to
  // render off a stale default.
  //
  // `stateLoading`/`profileLoading` are now scoped (as of this round's fix,
  // in MembershipContext/SubscriptionContext/ProfileContext) to ONLY the
  // very first load ever — a later background refetch (token refresh, tab
  // refocus) flips `stateRefetching`/`profileRefetching` instead, which
  // this gate deliberately does NOT check. That's the fix for the previous
  // round's gate only covering initial load: before this round, every one
  // of those contexts set its `loading` flag back to true on every refetch
  // too, which both re-showed this takeover mid-session AND (in
  // MembershipContext specifically) made `tier` fall back to 'online_free'
  // while subscription.loading was true — long enough for a one-shot
  // upsell alert to fire and never retract once the refetch resolved and
  // the real tier came back. See SubscriptionContext/ProfileContext for the
  // held-last-value mechanics, and MainApp/TourContext for the other half
  // of the fix: one-shot effects off member state also checking
  // `stateRefetching`/`profileRefetching` before ever evaluating.
  const memberStateLoading = signedUp && (stateLoading || profileLoading);
  // FAIL CLOSED: a fetch erroring also makes its own `loading` flag go
  // false — an error and a real success are NOT distinguishable by
  // `memberStateLoading` alone. This must be checked first, and its own
  // branch in the render below must win over memberStateLoading, or a
  // failed profile/subscription/admin read against real Supabase (RLS,
  // network, a PostgREST schema cache that hasn't picked up a migration's
  // new column yet — see migration_010/011) reads as "done loading" and
  // silently falls through to MainApp on default/stale data — which is
  // exactly how the previous round's mocked-database verification missed
  // this: a mock never errors unless told to.
  const memberStateError = signedUp && (stateError || profileError) ? (stateError ?? profileError ?? null) : null;

  // CHECKPOINT 8 TUNE UP 5, item 3 -- a real fetch failure right after
  // the app wakes from the background (the exact same transient-network
  // window item 2's own background-wake bug lives in, and the same
  // window a backgrounded tab's network connection is most likely to
  // have genuinely dropped) used to show the full "Couldn't load your
  // account" screen the moment the very first attempt failed, with
  // nothing tried again first. A few short, silent retries now run
  // before that screen ever appears at all -- each one calling the exact
  // same retryState()/retryProfile() the manual RETRY button already
  // calls, never a second retry mechanism of its own, so the button's
  // own behavior is completely unchanged. Only once every silent retry
  // has also failed does the real error screen show.
  const MAX_SILENT_ACCOUNT_RETRIES = 3;
  const SILENT_ACCOUNT_RETRY_DELAY_MS = 1500;
  const [silentAccountRetryCount, setSilentAccountRetryCount] = useState(0);
  const retryFnsRef = useRef({ retryState, retryProfile });
  retryFnsRef.current = { retryState, retryProfile };
  useEffect(() => {
    if (!memberStateError) {
      // A real success (or simply not signed in yet) resets the budget,
      // so a LATER, separate failure always gets its own fresh set of
      // silent retries rather than inheriting an already-used-up count.
      setSilentAccountRetryCount(0);
      return undefined;
    }
    if (silentAccountRetryCount >= MAX_SILENT_ACCOUNT_RETRIES) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setSilentAccountRetryCount((n) => n + 1);
      retryFnsRef.current.retryState();
      retryFnsRef.current.retryProfile();
    }, SILENT_ACCOUNT_RETRY_DELAY_MS);
    return () => clearTimeout(timer);
    // retryState/retryProfile are fresh closures every render (this
    // context has no useMemo of its own) -- read through the ref above
    // instead of listing them here, so this effect only ever re-runs on
    // a genuine change to the error itself or the retry count, never on
    // every single render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberStateError, silentAccountRetryCount]);
  const silentAccountRetriesExhausted = silentAccountRetryCount >= MAX_SILENT_ACCOUNT_RETRIES;

  // Round 61 Part 2: a real-device screen recording caught Community
  // assembling itself across several visible frames after this loading
  // screen dismissed -- icons popping in, then class rows, then class
  // type lines. Investigated directly rather than assumed: reproducing
  // the exact handoff against the real production build under throttled
  // network/CPU confirmed two independent causes. The icon-font half is
  // fixed structurally above, near the top of this file -- Ionicons and
  // MaterialCommunityIcons now join the exact same `fontsLoaded` gate the
  // three text fonts already use, so nothing in the whole app, including
  // this very screen, can paint a first frame before every font it needs
  // is already loaded (confirmed: before this fix, the hamburger icon's
  // own font-family read empty for ~1.6s after the wordmark's own text
  // had already painted). The second cause: `memberStateLoading` below
  // only ever covered MembershipContext/ProfileContext settling, never
  // ClassBookingContext's own first fetch -- the real source of
  // Community's class-card rows and (via StatusBanner's own
  // useClassBookingData() read) its access-banner contents. Both are
  // "first ever load only" flags (never true again on a background
  // refetch, same scoping convention as stateLoading/profileLoading
  // above), so folding this one in is safe to do unconditionally.
  //
  // `showMemberStateLoading` is a STRICT SUPERSET of `memberStateLoading`
  // -- never narrower -- deliberately kept as its own variable rather
  // than widening `memberStateLoading` itself, so `showSidebar` and the
  // diagnostic console.log effect below (both already correct as they
  // stand) are untouched. The hard cap: once memberStateLoading ITSELF
  // clears (today's own dismiss condition), classBookingLoading gets at
  // most EXTRA_DATA_SETTLE_CAP_MS (3000ms) more before this screen
  // dismisses regardless -- a stalled fetch on bad LTE must never trap a
  // member staring at LOADING YOUR ACCOUNT, and the loading screen's own
  // pre-existing 10s BACK TO THE APP backstop (passed only to the
  // separate checkout-redirect usage of this same shared component,
  // below, untouched) remains the final safety net on top of this.
  const { loading: classBookingLoading } = useClassBookingData();
  const [extraDataCapTimedOut, setExtraDataCapTimedOut] = useState(false);
  useEffect(() => {
    if (memberStateLoading || !classBookingLoading) {
      // Either today's own gate hasn't cleared yet (nothing to cap yet)
      // or the extra data has already settled on its own -- reset so a
      // later sign-out/sign-in cycle gets its own fresh 3s window.
      setExtraDataCapTimedOut(false);
      return;
    }
    const timer = setTimeout(() => setExtraDataCapTimedOut(true), EXTRA_DATA_SETTLE_CAP_MS);
    return () => clearTimeout(timer);
  }, [memberStateLoading, classBookingLoading]);
  const showMemberStateLoading = memberStateLoading || (classBookingLoading && !extraDataCapTimedOut);

  useEffect(() => {
    if (!signedUp) return;
    console.log('[memberState:gate] decision', {
      signedUp,
      stateLoading,
      stateRefetching,
      profileLoading,
      profileRefetching,
      memberStateLoading,
      stateError,
      profileError,
      memberStateError,
    });
  }, [
    signedUp,
    stateLoading,
    stateRefetching,
    profileLoading,
    profileRefetching,
    memberStateLoading,
    stateError,
    profileError,
    memberStateError,
  ]);

  useWebDocumentScroll(signedUp);

  const isDesktop = Platform.OS === 'web' && width >= DESKTOP_BREAKPOINT;
  const isLargeDesktop = isDesktop && width >= LARGE_DESKTOP_BREAKPOINT;
  const showSidebar = isDesktop && signedUp && !showCheckoutGateLoading && !memberStateLoading && !memberStateError;
  // The About page is a landing page and reads full-bleed on desktop; every
  // other onboarding step (email capture, plan pickers) stays in the narrow
  // phone-frame column like the rest of the pre-signup flow.
  const aboutFullBleed = !signedUp && isDesktop && onboardingStep === 'about';
  const mainColumnMaxWidth =
    signedUp && isDesktop
      ? isLargeDesktop
        ? MAIN_COLUMN_DESKTOP_WIDTH_LARGE
        : MAIN_COLUMN_DESKTOP_WIDTH
      : aboutFullBleed
        ? undefined
        : PHONE_FRAME_MAX_WIDTH;
  const sidebarWidth = isLargeDesktop ? SIDEBAR_WIDTH_LARGE : SIDEBAR_WIDTH;

  // Round 63 Part 2: the static splash in public/index.html is now the
  // ONLY loading screen a member ever sees at boot -- CheckoutRedirectLoadingScreen
  // no longer renders here at all. The splash's own removal script watches
  // for #root gaining a first real child (see index.html's MutationObserver),
  // so "render nothing" has to mean LITERALLY nothing -- not just swapping
  // this branch's own JSX for a loading screen that still sits inside the
  // always-present `layoutRow`/`mainColumn` Views below. Those two Views
  // are unconditional in the return statement that follows, so returning
  // early HERE, before that tree ever mounts, is the only way #root stays
  // genuinely childless for the whole showMemberStateLoading window --
  // confirmed directly, not assumed: without this early return, #root's
  // outer wrapper View would exist (and the MutationObserver would fire)
  // the instant this component first renders, which is exactly the old
  // "two loading screens" seam this round exists to remove.
  //
  // Gated on `signedUp` -- a first real build of this fix omitted that
  // guard and broke every signed-OUT path (About, onboarding, sign-in):
  // `showMemberStateLoading` folds in `classBookingLoading`, which (see
  // ClassBookingContext.tsx) never resolves to false at all for a
  // signed-out session -- its own effect bails via `if (!user) return;`
  // before ever calling setLoading -- so an anonymous visitor would have
  // waited out the full 3s EXTRA_DATA_SETTLE_CAP_MS cap before anything
  // rendered at all, even though the ORIGINAL ternary below never gated
  // the signed-out OnboardingFlow branch on this variable in the first
  // place. Confirmed directly against a real suite run, not assumed.
  //
  // Error takes priority over this early return, exactly as the ternary
  // below already prioritizes memberStateError over showMemberStateLoading
  // -- a real fetch failure must still reach MemberStateErrorScreen (real,
  // painted content, which correctly dismisses the splash) rather than
  // being silently swallowed into an indefinite blank hold. A member can
  // never be stuck behind the splash staring at a hidden error.
  // CHECKPOINT 8 TUNE UP 5, item 3 -- while a fresh account-load error is
  // still within its own silent retry budget (see silentAccountRetryCount
  // above), this stays exactly like the ordinary loading case: nothing
  // renders, the splash stays up, and the member never sees anything --
  // no flash of an error screen a retry is about to quietly clear on its
  // own a moment later. The real error screen only ever reaches the
  // member once every silent retry has also failed.
  if (signedUp && ((showMemberStateLoading && !memberStateError) || (memberStateError && !silentAccountRetriesExhausted))) {
    return null;
  }

  // Round 63 Part 2: styles.webSurround + ScreenErrorBoundary used to wrap
  // <ResponsiveShell/> from OUTSIDE, in AuthGatedProviders's own JSX (see
  // that function's own Round 63 comment) -- unconditionally, the instant
  // authReady resolved, regardless of whatever this function decided to
  // render. That gave #root a real DOM child (an empty View) well before
  // the early return above ever cleared, firing the splash's removal
  // sequence on an empty shell rather than real content -- confirmed
  // directly with a diagnostic trace, not assumed, exactly per this
  // round's own instruction to verify the removal observer's criterion
  // rather than take it for granted. Moving both here, AFTER the early
  // return, is what makes "render nothing" genuinely mean nothing: this
  // function is the one place in the whole tree between the providers and
  // the real app content that decides whether anything renders at all.
  return (
    <View style={styles.webSurround}>
      <ScreenErrorBoundary label="DOC'S FITNESS">
        <View style={[styles.layoutRow, showSidebar && { gap: LAYOUT_GAP }]}>
          <View
            style={[
              styles.mainColumn,
              Platform.OS === 'web' && { maxWidth: mainColumnMaxWidth },
              Platform.OS === 'web' && !signedUp && styles.mainColumnUnclipped,
            ]}
            onLayout={onLayoutRootView}
          >
            <ModalRootProvider>
          {/* Round 31: a real-device report found UNLOCK EVERYTHING
              rendered on top of the signed-out welcome/About page after
              signing out of a free account -- showAlert()'s own state
              (alert.ts) is module-level, independent of auth, so an
              already-showing popup survived the screen underneath
              switching away with nothing clearing it. signOut() now
              dismisses it immediately (see AuthContext.tsx) -- that
              alone already fixes the reported bug -- but gating the
              render here too is the structural half specifically for
              the public welcome/About page: it is NOT gated on
              `signedUp` generally, since real pre-signup screens
              (PricingScreen, OnlineStartScreen, InPersonPlansScreen) use
              showAlert() for genuine checkout confirmations and must
              keep working. Only the one screen the brief named stays
              permanently incapable of showing one, regardless of
              whatever alert.ts happens to be holding.

              Round 63 Part 2: moved to render FIRST among these siblings
              (was last) -- AlertHost's own registration with showAlert()
              happens inside a useEffect (alert.ts's useAlertState), not
              synchronously during render, and React fires a commit's
              effects in tree/JSX order, children before their own parent.
              Before this round, AlertHost was already mounted (and
              already registered) from an EARLIER commit by the time
              MainApp/OnboardingFlow ever swapped in, since nothing here
              used to wait on showMemberStateLoading at all. Now that
              EVERYTHING in this tree mounts for the first time together,
              in one commit (ResponsiveShell's own early `return null`,
              above), AlertHost and MainApp mount simultaneously --  and a
              real regression this exact ordering caused was caught
              directly, not assumed: CommunityScreen's own one-shot
              ?book=pilates deep-link effect (a MainApp descendant) called
              showAlert() to open the $20 paid-booking gate, and it
              silently did nothing, because MainApp's whole subtree's
              effects (CommunityScreen's included) fired BEFORE AlertHost's
              own registration effect -- AlertHost was listed after
              MainApp in this same children array, so its useEffect simply
              hadn't run yet. Rendering AlertHost first fixes this for
              every one-shot effect in MainApp's subtree that calls
              showAlert() on its own very first mount, not just this one
              call site -- confirmed directly against the real,
              unmodified pilates-deep-link flow after this reorder. */}
          {!(!signedUp && onboardingStep === 'about') && <AlertHost />}
          {/* EDIT EVERYTHING ROUND, item 4 -- the one shared "Deleted.
              UNDO" bar every delete in the app now goes through (see
              undoToast.ts/UndoToastHost.tsx). Always mounted, right next
              to AlertHost, for the identical reason that one is -- nothing
              here ever calls showUndoToast() from a signed-out screen, so
              there's no real gate to apply, but mounting it in the exact
              same spot keeps both of this app's "small floating thing
              anyone anywhere can summon" mechanisms sitting together. */}
          <UndoToastHost />
          {signedUp ? (
            memberStateError && silentAccountRetriesExhausted ? (
              <MemberStateErrorScreen
                onRetry={() => {
                  // Unchanged from before this round -- calls the exact
                  // same two retry functions the silent retries above
                  // also call. If this succeeds, memberStateError clears
                  // and the silent retry count resets to 0 on its own
                  // (see the effect above); if it fails again, the count
                  // is already at its max, so the error screen correctly
                  // shows again immediately, with no new silent delay --
                  // the button's own behavior is untouched either way.
                  console.log('[memberState:gate] retry pressed', { memberStateError });
                  retryState();
                  retryProfile();
                }}
              />
            ) : (
              <MainApp
                messagesOpen={messagesOpen}
                onOpenMessages={() => setMessagesOpen(true)}
                onCloseMessages={() => setMessagesOpen(false)}
                groupChatOpen={groupChatOpen}
                onOpenGroupChat={() => setGroupChatOpen(true)}
                onCloseGroupChat={() => setGroupChatOpen(false)}
              />
            )
          ) : (
            <OnboardingFlow step={onboardingStep} setStep={setOnboardingStep} />
          )}
          {/* An opaque overlay, not a replacement — MainApp needs to stay
              mounted underneath so useCheckoutRedirect (inside it) keeps
              polling for the webhook confirmation throughout the
              'confirming' phase. Same "always mounted, renders null/hidden
              when inactive" shape as PurchaseCelebrationOverlay/TourOverlay
              below. Because it's fully opaque and the highest thing on
              screen, nothing under it is ever visible — satisfying "not a
              single frame" without needing MainApp to unmount. Hides itself
              the instant justPurchased flips true so the celebration takes
              over immediately — the tour stays blocked by checkoutGatePhase
              itself regardless, all the way through GET STARTED. */}
          {showCheckoutGateLoading && (
            <View style={styles.checkoutGateOverlay}>
              <CheckoutRedirectLoadingScreen
                message={checkoutGatePhase === 'confirming' ? confirmingMessage : 'TAKING YOU TO CHECKOUT'}
                // Second backstop (see checkoutRedirectGate.ts's own first
                // one) — if this is somehow still showing ~10s later, the
                // member can always get back in, no app close required.
                onBackToApp={clearCheckoutRedirectPending}
              />
            </View>
          )}
          <StatusBar style="dark" />
        </ModalRootProvider>
      </View>

      {showSidebar && (
        // A plain View here (no scroll) left the sidebar completely at the
        // mercy of the browser window's actual height: on anything shorter
        // than its full content (a real laptop at normal zoom, not just a
        // cramped test window), the footer card's bottom rows — including
        // the location link — ran off the bottom edge with no way to
        // reach them at all; `body { overflow: hidden }` (index.html, for
        // the phone-width layout's own fixed-height shell) means the
        // browser's own page scroll can't bail it out either. A ScrollView
        // scoped to just this column fixes that regardless of window
        // height, independent of whatever the main column is doing.
        //
        // react-native-web's ScrollView bakes `flexGrow: 1, flexShrink: 1`
        // into its OWN base style (ScrollView/index.js's `commonStyle`),
        // applied before `style` is merged in — a regression this round's
        // ScrollView swap introduced without noticing: as a sibling of
        // mainColumn (also flexGrow via `flex: 1`) inside layoutRow's row
        // layout, the sidebar started competing for and winning a share of
        // the SAME leftover space, growing well past its intended rail
        // width at wide viewports instead of just sizing to `sidebarWidth`
        // and stopping. flexGrow/flexShrink: 0 here is what actually pins
        // it back to a fixed-width rail — `width` alone was never enough
        // once ScrollView's own flexGrow:1 was in the mix.
        <ScrollView
          style={[styles.sidebarColumn, { width: sidebarWidth, flexGrow: 0, flexShrink: 0 }]}
          contentContainerStyle={styles.sidebarColumnContent}
          showsVerticalScrollIndicator={false}
        >
          <IdentitySidebar onOpenMessages={() => setMessagesOpen(true)} />
        </ScrollView>
      )}
        </View>
      </ScreenErrorBoundary>
    </View>
  );
}

// Round 61 Part 2: a font-host hiccup must resolve the icon-font gate
// below eventually rather than leaving the ENTIRE app blank forever --
// far worse than the icon-pop-in defect this gate fixes. Generous on
// purpose: the real splash in public/index.html keeps covering the
// screen the whole time this gate is unresolved (nothing in the app
// paints until fontsLoaded is true), so a longer wait here is simply a
// longer branded splash, never a blank or broken-looking page.
const ICON_FONT_LOAD_TIMEOUT_MS = 5000;

export default function App() {
  const [bebasLoaded] = useBebasNeueFonts({ BebasNeue_400Regular });
  const [barlowLoaded] = useBarlowFonts({
    BarlowCondensed_500Medium,
    BarlowCondensed_600SemiBold,
    BarlowCondensed_700Bold,
  });
  const [publicSansLoaded] = usePublicSansFonts({
    PublicSans_400Regular,
    PublicSans_500Medium,
    PublicSans_600SemiBold,
    PublicSans_700Bold,
  });

  // Round 61 Part 2: investigated directly, not assumed -- reproducing
  // the real-device piecemeal-render defect against a throttled build
  // confirmed the hamburger icon's own computed font-family read empty
  // for ~1.6s AFTER the wordmark's own (gated) text had already painted.
  // Ionicons and MaterialCommunityIcons are the only two icon families
  // this app uses anywhere (confirmed by grep) -- on web they're
  // ordinary @font-face web fonts loaded over the network independently
  // of the three useFonts() hooks above, with nothing previously
  // awaiting them before first paint. `.loadFont()` on each resolves via
  // expo-font's real Font.loadAsync on web too (confirmed by reading
  // createIconSet.js directly), so folding both into the SAME fontsLoaded
  // gate makes every icon anywhere in the app guaranteed-ready on its
  // very first frame, not just one screen's own icons.
  const [iconFontsLoaded, setIconFontsLoaded] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const timeout = setTimeout(() => {
      if (!cancelled) setIconFontsLoaded(true);
    }, ICON_FONT_LOAD_TIMEOUT_MS);
    Promise.all([Ionicons.loadFont(), MaterialCommunityIcons.loadFont()])
      .catch(() => {})
      .then(() => {
        if (cancelled) return;
        clearTimeout(timeout);
        setIconFontsLoaded(true);
      });
    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, []);

  const fontsLoaded = bebasLoaded && barlowLoaded && publicSansLoaded && iconFontsLoaded;

  const onLayoutRootView = useCallback(async () => {
    if (fontsLoaded) {
      await SplashScreen.hideAsync();
    }
  }, [fontsLoaded]);

  // Sign out needs every provider below — membership, profile, badges,
  // workout logs, the tour flag, all of it — back at its own default
  // state, not just MembershipContext's. Rather than adding a matching
  // reset() to each one, changing this key unmounts and remounts the
  // whole subtree in one move, so every provider's own
  // useState(() => loadJSON(...)) initializer re-runs — reading the
  // storage clearAppStorage() just emptied, landing back on its default.
  // requestAppReset (Settings, several providers down) triggers this via
  // registerAppReset's callback channel — see appReset.ts.
  const [resetKey, setResetKey] = useState(0);
  useEffect(() => {
    registerAppReset(() => setResetKey((k) => k + 1));
    return () => registerAppReset(null);
  }, []);

  if (!fontsLoaded) {
    return null;
  }

  return (
    <AppSafeAreaProvider>
      <AuthProvider>
        <AuthGatedProviders resetKey={resetKey} onLayoutRootView={onLayoutRootView} />
      </AuthProvider>
    </AppSafeAreaProvider>
  );
}

type AuthGatedProvidersProps = {
  resetKey: number;
  onLayoutRootView: () => void;
};

// Waits for the very first Supabase session check (authReady) before
// rendering anything at all — same "return null" pattern as the fontsLoaded
// gate above, and for the same reason: this codebase already learned the
// hard way (see the "Revert auto sign-in landing on app load" commit) that
// letting a signed-in flag flip true *after* the signed-out About page has
// already painted breaks this app's scroll/layout assumptions. Gating the
// whole subtree here means a returning member with a persisted session
// renders straight into the signed-in tab layout on the very first frame —
// About never mounts for them at all — while a first-time visitor still
// sees About immediately, since authReady resolves before there's anything
// to check.
function AuthGatedProviders({ resetKey, onLayoutRootView }: AuthGatedProvidersProps) {
  const { authReady, passwordRecovery, updatePassword, clearPasswordRecovery } = useAuth();
  useLocalImportOnFirstSignIn();
  useScrollFocusedInputIntoView();

  if (!authReady) {
    return null;
  }

  // A member who just clicked the emailed reset link lands here with a
  // real (recovery) session already active — show the one screen that
  // matters until they've actually set a new password, instead of letting
  // them fall through into onboarding or the main app on that session.
  if (passwordRecovery) {
    return (
      <View style={styles.webSurround}>
        <SetNewPasswordScreen
          onSave={async (newPassword) => {
            const result = await updatePassword(newPassword);
            if (result.error) return result.error;
            clearPasswordRecovery();
            return null;
          }}
        />
      </View>
    );
  }

  return (
    <SubscriptionProvider>
      <ClassPackProvider>
      <MembershipProvider key={resetKey}>
        <CommunityProvider>
          <WorkoutLogProvider>
            <CloseFriendsProvider>
              <ProfileProvider>
                <StoriesProvider>
                  <DeckProgressProvider>
                    {/* Round 46: wraps ChallengeProvider so useCurrentChallenge
                        (and anything else under here) can read the new
                        server-side scheduled-week system — ScheduledContent
                        needs no dependency on anything below it, just has to
                        be an ancestor of every real caller. */}
                    <ScheduledContentProvider>
                    <ChallengeProvider>
                      {/* Round 45: moved above BadgeProvider — LEGACY/
                          UPSTAIRS read this account's own class_bookings
                          (useClassBookingData()) to compute lifetime/weekly
                          class counts, so BadgeProvider must render inside
                          this provider, not the other way around. Neither
                          FoundingFiftyProvider nor DocsInboxProvider reads
                          anything from BadgeContext or ClassBookingContext,
                          so reordering them here is safe. */}
                      <ClassBookingProvider>
                      <BadgeProvider>
                        <FoundingFiftyProvider>
                          <EmailProvider>
                          <PushProvider>
                          <DocsInboxProvider>
                              <ContentLibraryProvider>
                                <GroupChatUnreadProvider>
                                <NotificationsProvider>
                                <TourProvider>
                                  {/* Round 63 Part 2: styles.webSurround and
                                      ScreenErrorBoundary used to wrap
                                      ResponsiveShell right here, unconditionally
                                      — which gave #root a real DOM child (an
                                      empty View) the instant authReady/this
                                      provider tree mounted, regardless of
                                      whatever ResponsiveShell itself decided to
                                      render. Confirmed directly, not assumed,
                                      exactly per this round's own instruction
                                      to verify the splash's removal-observer
                                      criterion rather than take it for granted:
                                      a diagnostic trace showed #root gaining
                                      this exact empty wrapper div well before
                                      showMemberStateLoading ever cleared,
                                      firing the splash's removal sequence on an
                                      empty shell instead of real content. Both
                                      now live INSIDE ResponsiveShell's own
                                      return value instead (see its own Round 63
                                      Part 2 comment), after its early `return
                                      null`, so #root genuinely gets nothing at
                                      all until that gate passes. */}
                                  <ResponsiveShell onLayoutRootView={onLayoutRootView} />
                                </TourProvider>
                                </NotificationsProvider>
                                </GroupChatUnreadProvider>
                              </ContentLibraryProvider>
                          </DocsInboxProvider>
                          </PushProvider>
                          </EmailProvider>
                        </FoundingFiftyProvider>
                      </BadgeProvider>
                      </ClassBookingProvider>
                    </ChallengeProvider>
                    </ScheduledContentProvider>
                  </DeckProgressProvider>
                </StoriesProvider>
              </ProfileProvider>
            </CloseFriendsProvider>
          </WorkoutLogProvider>
        </CommunityProvider>
      </MembershipProvider>
      </ClassPackProvider>
    </SubscriptionProvider>
  );
}

const styles = StyleSheet.create({
  // On web, the off-white base fills the full browser width. On phone-width
  // web (and native) the app is a single centered phone-sized column; on wide
  // desktop windows it becomes a Skool-style main column + identity sidebar.
  webSurround: {
    flex: 1,
    backgroundColor: colors.background,
  },
  layoutRow: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
  },
  mainColumn: {
    flex: 1,
    ...(Platform.OS === 'web'
      ? {
          position: 'relative',
          overflow: 'hidden',
          borderLeftWidth: 1,
          borderRightWidth: 1,
          borderColor: colors.hairline,
        }
      : null),
  },
  // Pre-signup only (see useWebDocumentScroll): lets content grow past
  // one viewport's height instead of clipping at mainColumn's own
  // fixed-height box, so the browser's own document scroll can take
  // over — overflow:hidden above exists for the signed-in, tab-bar
  // layout, which stays on its own fixed-height internal scroller.
  mainColumnUnclipped: {
    overflow: 'visible',
  },
  // Highest thing on screen, deliberately above even the tour (9999) and
  // the purchase celebration (10000) — belt-and-suspenders, since both are
  // already independently gated not to render during this span.
  checkoutGateOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 10001,
  },
  sidebarColumn: {
    paddingRight: 8,
  },
  // The main column's own paddingTop (60) exists to clear AppTopBar's real
  // height — the sidebar isn't behind that bar at all, it's a separate
  // column starting fresh, so matching that same 60 read as unneeded
  // blank space above its first card. 20 is enough to clearly separate it
  // from the top edge without the sidebar visually "starting too low" next
  // to a main column whose actual content starts right under its own top
  // bar. paddingBottom gives the last card (location included) genuine
  // breathing room instead of ending flush with wherever the scrollable
  // area happens to stop.
  sidebarColumnContent: {
    paddingTop: 20,
    paddingBottom: 32,
  },
  mainAppRoot: {
    flex: 1,
  },
  tabBarTourMarker: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  tabTourMarker: {
    position: 'absolute',
    bottom: 0,
  },
  tabBar: {
    backgroundColor: colors.card,
    borderTopColor: colors.hairline,
  },
  tabBarHidden: {
    display: 'none',
  },
  tabBarLabel: {
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    letterSpacing: 0.5,
  },
  iconWrap: {
    alignItems: 'center',
  },
  lockBadge: {
    position: 'absolute',
    bottom: -3,
    right: -6,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabUnreadDotWrap: {
    position: 'absolute',
    top: -2,
    right: -6,
  },
});

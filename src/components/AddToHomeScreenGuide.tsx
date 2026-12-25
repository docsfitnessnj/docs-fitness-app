import React, { useLayoutEffect, useMemo, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BackButton } from './BackButton';
import { AppPressable } from './AppPressable';
import { ScreenOverlay } from './ScreenOverlay';
import { useAuth } from '../context/AuthContext';
import { APP_SHARE_URL } from '../lib/links';
import { useIsBookingOnly } from '../lib/useSeesClassCard';
import {
  detectHomeScreenGuidePlatform,
  HomeScreenGuidePlatform,
  isStandaloneDisplay,
  keepTourBlockedThisSession,
  resolveHomeScreenGuideTourBlock,
  setRemindLater,
  useBeforeInstallPromptEvent,
  useHomeScreenGuideMode,
} from '../lib/homeScreenGuideGate';
import { maybeShowPushPermissionPrompt } from '../lib/pushPermissionPrompt';
import { colors, fonts } from '../theme';

// CHECKPOINT 2: ADD TO HOME SCREEN GUIDE.
//
// One shared mechanism, two surfaces: the full screen guide (shown once,
// automatically, right after the welcome screens and before the
// spotlight tour -- see CommunityScreen.tsx's own tour.start() effect and
// homeScreenGuideGate.ts) and, once a member has already said REMIND ME
// LATER and the 3 day window has passed, a small reopenable banner
// instead. Both, plus the hamburger drawer's own "ADD TO HOME SCREEN"
// row (see SidebarDrawer.tsx), funnel into this one overlay -- there is
// exactly one place that decides what the full guide's own content looks
// like, never three separately maintained copies of it.
//
// Why no photos of real screens, per the brief: iOS/Android/browser chrome
// changes with every OS update, and a stale screenshot reads as more
// broken than no picture at all the moment it drifts out of date. Every
// step picture here is a small, deliberately abstract drawn icon instead
// -- immune to that, and immune to ever needing a real device to produce.

type Props = {
  manualOpen: boolean;
  onCloseManual: () => void;
  onBackManual: () => void;
  // Reopening is itself a request to go OPEN the full guide, not to
  // dismiss anything -- threaded separately from onCloseManual so the
  // banner's own tap target can ask for exactly that (App.tsx wires this
  // to the same manualOpen state the hamburger drawer's row already
  // uses, so a tapped banner and a tapped drawer row behave identically).
  onRequestOpen: () => void;
  // App.tsx's own RootNavigator needs to know whether this full screen
  // takeover is showing RIGHT NOW so it can fold it into tabBarHidden (and
  // genuinely hide the real tab bar underneath, the same treatment every
  // other full bleed screen -- the hamburger drawer, DOC'S GROUP CHAT --
  // already gets) -- a one way sync channel outward, since this
  // component owns the actual visible/dismissed state itself.
  onFullVisibleChange?: (visible: boolean) => void;
};

export function AddToHomeScreenGuideOverlay({ manualOpen, onCloseManual, onBackManual, onRequestOpen, onFullVisibleChange }: Props) {
  const [autoDismissed, setAutoDismissed] = useState(false);
  // TUNE UP 9, item 3: shown instead of returning to the app once I DID
  // IT is tapped from an ordinary browser tab -- see dismiss()'s own
  // comment below for the full reasoning.
  const [showAllSet, setShowAllSet] = useState(false);
  const platform = useMemo(() => detectHomeScreenGuidePlatform(), []);
  const { user } = useAuth();

  const autoMode = useHomeScreenGuideMode();

  const showFull = !showAllSet && (manualOpen || (autoMode === 'full' && !autoDismissed));
  const showBanner = !showAllSet && !manualOpen && autoMode === 'banner' && !autoDismissed;

  // useLayoutEffect, not useEffect -- fires before the browser paints, so
  // MainApp's own tabBarHidden re-render (one state update away) lands in
  // the same frame as this component's own first "showFull"/"showAllSet"
  // render, rather than one tick late. Correctness never depended on this
  // (both of this overlay's own fullBleed boxes already paint over the
  // tab bar's own area regardless of tabBarHidden's timing), but a
  // late-arriving sync would otherwise be a real, if brief, visible flash
  // of the real tab bar poking through on the very first frame either one
  // shows.
  useLayoutEffect(() => {
    onFullVisibleChange?.(showFull || showAllSet);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showFull, showAllSet]);

  const dismiss = (remindLater: boolean) => {
    if (remindLater) {
      setRemindLater();
      resolveHomeScreenGuideTourBlock();
      setAutoDismissed(true);
      onCloseManual();
      return;
    }
    // I DID IT.
    //
    // TUNE UP 9, item 3: tapping this from an ordinary browser tab means
    // the member is about to leave it entirely for the real home screen
    // icon -- starting the spotlight tour on a page they're seconds away
    // from abandoning would be wasted on it. Show one simple "you're all
    // set" screen instead of returning to the app here, and deliberately
    // never call resolveHomeScreenGuideTourBlock() for the rest of this
    // page load, so the tour simply never starts in this tab at all. It
    // runs normally the first time this same, not-yet-completed account
    // opens the app from the real home screen icon instead: that's a
    // fresh page load where isStandaloneDisplay() is true, so the guide
    // never blocks the tour there to begin with -- nothing new needs
    // persisting anywhere for that to already work correctly.
    //
    // When the guide was instead reopened from the hamburger drawer's own
    // row while ALREADY running standalone, there's no "leave for your
    // home screen" step left to take at all -- this behaves exactly as it
    // always has.
    if (!isStandaloneDisplay()) {
      setShowAllSet(true);
      // CHECKPOINT 3, item 8b: ask right after I DID IT specifically,
      // never after REMIND ME LATER -- a member who just said "not yet"
      // plainly isn't ready for a second ask in the same breath. On iOS
      // Safari this is a safe no-op (isPushSupported() guards it, since
      // there's no PushManager at all until the app is actually relaunched
      // from the home screen); on Android it fires the real prompt right
      // away.
      if (user) maybeShowPushPermissionPrompt(user.id);
      return;
    }
    resolveHomeScreenGuideTourBlock();
    setAutoDismissed(true);
    onCloseManual();
    if (user) maybeShowPushPermissionPrompt(user.id);
  };

  const dismissAllSet = () => {
    // Release only the shared interruption slot (so an unrelated later
    // popup isn't blocked for the rest of this session just because the
    // guide itself is done showing) -- tourBlockedByGuide itself stays
    // true, on purpose, for the rest of this page load.
    keepTourBlockedThisSession();
    setShowAllSet(false);
    setAutoDismissed(true);
    onCloseManual();
  };

  return (
    <>
      <ScreenOverlay visible={showFull} fullBleed topFillColor={colors.background} topBasePadding={60}>
        <AddToHomeScreenGuideContent
          platform={platform}
          onBack={manualOpen ? onBackManual : undefined}
          onDidIt={() => dismiss(false)}
          onRemindLater={() => dismiss(true)}
        />
      </ScreenOverlay>
      <ScreenOverlay visible={showAllSet} fullBleed topFillColor={colors.background} topBasePadding={60}>
        <AddToHomeScreenAllSetContent onDismiss={dismissAllSet} />
      </ScreenOverlay>
      {showBanner && <AddToHomeScreenBanner onOpen={onRequestOpen} onDismiss={() => setAutoDismissed(true)} />}
    </>
  );
}

// ---------------------------------------------------------------------------
// TUNE UP 9, item 3: the "you're all set" screen
// ---------------------------------------------------------------------------
//
// Shown instead of returning to the app the moment I DID IT is tapped from
// an ordinary browser tab -- the member is about to switch away from this
// tab entirely for the real home screen icon, so this is the one simple
// thing left to tell them. Tapping anywhere dismisses it (returning to the
// app in this same tab, for a member who doesn't actually switch away)
// without ever unblocking the tour here -- see dismiss()'s own comment
// above for why that's correct.

function AddToHomeScreenAllSetContent({ onDismiss }: { onDismiss: () => void }) {
  return (
    <AppPressable style={styles.allSetWrap} onPress={onDismiss} testID="add-to-home-screen-all-set">
      <Ionicons name="checkmark-circle" size={56} color={colors.green} style={styles.allSetIcon} />
      <Text style={styles.allSetTitle}>You're all set.</Text>
      <Text style={styles.allSetSubtitle}>Open Doc's from your home screen and sign in once.</Text>
    </AppPressable>
  );
}

// ---------------------------------------------------------------------------
// The full screen guide's own content
// ---------------------------------------------------------------------------

type ContentProps = {
  platform: HomeScreenGuidePlatform;
  // Only when the member opened the guide themselves. The one that opens by
  // itself on a first visit has nowhere to go back to.
  onBack?: () => void;
  onDidIt: () => void;
  onRemindLater: () => void;
};

function AddToHomeScreenGuideContent({ platform, onBack, onDidIt, onRemindLater }: ContentProps) {
  const bookingOnly = useIsBookingOnly();
  return (
    <View style={styles.screen}>
      {onBack && <BackButton onPress={onBack} style={styles.back} testID="add-to-home-screen-back" />}
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.screenContent}
        showsVerticalScrollIndicator={false}
        testID="add-to-home-screen-guide"
      >
        <HomeScreenGuideHero />
        <Text style={styles.title}>ADD DOC'S TO YOUR HOME SCREEN</Text>
        {bookingOnly && (
          <Text style={[styles.why, styles.whyBooking]} testID="add-to-home-screen-booking-why">
            Do this so class reminders and booking updates reach your phone.
          </Text>
        )}
        <Text style={styles.why}>Read through each step before starting.</Text>

        <PlatformSteps platform={platform} />

        {/* TUNE UP 1: a dedicated nativeID so this exact row gets its own
            additive real-safe-area-bottom padding, matching the house's
            own #about-footer precedent (Round 52) -- the generous flat
            24px base below is the one that actually matters here (this
            screen never shows once the app is genuinely standalone, so
            --real-safe-bottom itself is always 0 in the one mode it's
            reachable in), but wiring the real variable too costs nothing
            and keeps this consistent with every other trailing-content
            safe-area rule in this app. */}
        <View style={styles.buttonColumn} nativeID="add-to-home-screen-guide-footer">
          <AppPressable style={styles.primaryButton} onPress={onDidIt} testID="add-to-home-screen-did-it">
            <Text style={styles.primaryButtonText}>I DID IT</Text>
          </AppPressable>
          <AppPressable style={styles.laterLink} onPress={onRemindLater} testID="add-to-home-screen-remind-later">
            <Text style={styles.laterLinkText}>REMIND ME LATER</Text>
          </AppPressable>
        </View>
      </ScrollView>
    </View>
  );
}

// ---------------------------------------------------------------------------
// TUNE UP 1, item 1 (hero built) / TUNE UP 2 (this round -- the real icon,
// read from one real source): the goal in one glance, left to right: Doc's
// real home screen icon + a plus + an arrow + a small drawn phone mockup
// with a grid of plain placeholder app squares and that same real icon
// sitting in one slot, gold-ringed to read as "the one that was just
// added." Pure RN Views/Image, no screenshot of real OS chrome anywhere
// in it.
//
// TUNE UP 2's own fix: a real device confirmed this hero's OLD icon (the
// solid-filled kettlewave mark, no green tile baked in, rebuilt here from
// assets/brand/kettlewave-filled.png) didn't match what the phone's own
// home screen actually shows -- the thin white OUTLINE kettlebell-and-wave
// on solid green, apple-touch-icon.png, filling the whole tile edge to
// edge. The fix reads that exact file directly off the live DOM's own
// <link rel="apple-touch-icon"> element (public/index.html) rather than a
// second, separately maintained copy of it or a require() of
// assets/brand/kettlewave-*.png -- getAppleTouchIconUrl() below returns
// the browser's own fully resolved absolute URL for whatever relative href
// that tag declares, which is also exactly the mechanism iOS itself reads
// to put the icon on a home screen in the first place. One real file, one
// real read of it, so this can never again silently drift out of sync
// with the real icon -- if that tag's own filename or the real artwork it
// points at ever changes, this hero follows automatically, with nothing
// else to update.
// ---------------------------------------------------------------------------

const HERO_GRID_HIGHLIGHT_INDEX = 3;
const HERO_GRID_SLOT_COUNT = 6;

// Reading the element's own `.href` PROPERTY (never getAttribute, which
// would hand back the raw, still-relative "apple-touch-icon.png" string
// index.html itself writes) is what gives the real, already-resolved
// absolute URL -- the same URL a real iPhone fetches for the home screen
// icon, confirmed working regardless of deployment base path since the
// browser itself does the resolving, not this code. Only ever called from
// a browser context (this whole guide is unreachable from window===
// undefined, per homeScreenGuideGate.ts's own rule 1), so `document` is
// always real here -- the typeof guard is just this file's own standing
// defensive habit, not a genuine runtime branch.
function getAppleTouchIconUrl(): string | null {
  if (typeof document === 'undefined') return null;
  const link = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
  return link ? link.href : null;
}

function HomeScreenGuideHero() {
  // Computed once per mount, not on every render -- this tag is static
  // markup baked into index.html at build time, so its resolved URL can
  // never change for the life of this page load.
  const iconUrl = useMemo(() => getAppleTouchIconUrl(), []);
  return (
    <View style={styles.heroRow} testID="add-to-home-screen-hero">
      <View style={styles.heroIconTile} testID="add-to-home-screen-hero-icon">
        {iconUrl && <Image source={{ uri: iconUrl }} resizeMode="cover" style={styles.heroIconMark} />}
      </View>
      <Ionicons name="add" size={18} color={colors.green} style={styles.heroConnector} />
      <Ionicons name="arrow-forward" size={18} color={colors.green} style={styles.heroConnector} />
      <View style={styles.heroPhone} testID="add-to-home-screen-hero-phone">
        <View style={styles.heroPhoneGrid}>
          {Array.from({ length: HERO_GRID_SLOT_COUNT }).map((_, i) =>
            i === HERO_GRID_HIGHLIGHT_INDEX ? (
              <View
                key={i}
                style={[styles.heroGridSlot, styles.heroGridSlotHighlight]}
                testID="add-to-home-screen-hero-highlight"
              >
                {iconUrl && <Image source={{ uri: iconUrl }} resizeMode="cover" style={styles.heroGridSlotMark} />}
              </View>
            ) : (
              <View key={i} style={styles.heroGridSlot} />
            )
          )}
        </View>
      </View>
    </View>
  );
}

function PlatformSteps({ platform }: { platform: HomeScreenGuidePlatform }) {
  if (platform === 'iosSafari') return <IosSafariSteps />;
  if (platform === 'iosOther') return <IosOtherSteps />;
  if (platform === 'androidChrome') return <AndroidChromeSteps />;
  // androidOther: a non Chrome Android browser (Samsung Internet, Edge,
  // Opera) with no beforeinstallprompt capture of our own to rely on --
  // the closest honest default is the same three dot menu instructions
  // every one of those browsers' own install affordance also lives
  // behind, just worded generically rather than naming a specific menu
  // this app can't detect precisely.
  return <AndroidMenuSteps />;
}

// TUNE UP 1, item 2: rewritten to match the real newest iOS flow, confirmed
// against a real device -- the share sheet's own "..." entry point, not a
// flat Share-button-then-scroll journey a current iPhone no longer shows.
//
// TUNE UP 7: real testers got stuck right here. Safari on iPhone ships
// three genuinely different bottom bar layouts across real devices/OS
// versions -- the old step 1 only ever described two of them in WORDS (the
// "..." case as its own numbered step, the Share-square case buried in a
// small footnote underneath), and a person staring at their own, third
// shape of bar had nothing to match it against. The fix: step 1 itself is
// now just "find your bar, tap the circled button" -- the real
// instruction moved into three drawn PICTURES below it, one per real bar
// shape, each a small, deliberately abstract illustration of the WHOLE
// bottom bar (never a photo of real OS chrome, same reasoning as this
// file's own top comment), with the one real button to tap circled in the
// app's own gold and a short label underneath naming what it looks like.
// Steps 2 through 5 are completely untouched -- testers said those already
// worked.
function IosSafariSteps() {
  return (
    <View style={styles.stepList} testID="add-to-home-screen-steps-ios-safari">
      <View style={styles.stepOneBlock}>
        <Step
          number={1}
          icon="phone-portrait-outline"
          text="Find your bottom bar below and tap the circled button."
        />
        <View style={styles.step1Pictures} testID="add-to-home-screen-step1-pictures">
          <SafariBarPicture
            variant="dots"
            label="If you see three dots like this, tap them."
            testID="add-to-home-screen-step1-picture-dots"
          />
          <SafariBarPicture
            variant="lines"
            label="If you see three lines like this, tap them."
            testID="add-to-home-screen-step1-picture-lines"
          />
          <SafariBarPicture
            variant="share"
            label="If you see the Share square like this, tap it, then skip to step 3."
            testID="add-to-home-screen-step1-picture-share"
          />
        </View>
      </View>
      <Step number={2} icon="share-outline" text="Tap Share." />
      <Step number={3} icon="chevron-down-outline" text="Tap View More (the down arrow)." />
      <Step number={4} icon="add-outline" text='Tap "Add to Home Screen."' />
      <Step
        number={5}
        icon="checkmark-circle-outline"
        text='Make sure "Open as Web App" is on, then tap "Add."'
      />
    </View>
  );
}

function IosOtherSteps() {
  const [copied, setCopied] = useState(false);
  const copyLink = async () => {
    const ok = await copyAppLink();
    if (ok) setCopied(true);
  };
  return (
    <View testID="add-to-home-screen-steps-ios-other">
      <Text style={styles.subNote}>
        Doc's can only be added to your home screen from Safari. Copy this link, then open it in Safari.
      </Text>
      <AppPressable style={styles.copyButton} onPress={copyLink} testID="add-to-home-screen-copy-link">
        <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={18} color={colors.green} />
        <Text style={styles.copyButtonText}>{copied ? 'LINK COPIED' : 'COPY LINK'}</Text>
      </AppPressable>
      {/* TUNE UP 1, item 3: the whole journey stays on one screen -- the
          same 5 Safari steps, same icons, right here, rather than asking
          the member to remember what to do once they've actually switched
          browsers. */}
      <Text style={styles.subNoteThen}>Then, in Safari:</Text>
      <IosSafariSteps />
    </View>
  );
}

function AndroidChromeSteps() {
  const bipEvent = useBeforeInstallPromptEvent();
  if (bipEvent) {
    const trigger = async () => {
      try {
        await bipEvent.prompt();
        await bipEvent.userChoice;
      } catch {
        // A dismissed or already consumed prompt is a normal outcome, not
        // an error -- this app has nothing further to do either way.
      }
    };
    return (
      <View style={styles.buttonColumn} testID="add-to-home-screen-steps-android-prompt">
        <AppPressable style={styles.primaryButton} onPress={trigger} testID="add-to-home-screen-trigger-prompt">
          <Text style={styles.primaryButtonText}>ADD TO HOME SCREEN</Text>
        </AppPressable>
      </View>
    );
  }
  return <AndroidMenuSteps />;
}

function AndroidMenuSteps() {
  return (
    <View style={styles.stepList} testID="add-to-home-screen-steps-android-menu">
      <Step number={1} icon="ellipsis-vertical" text="Tap the three dots menu." />
      <Step number={2} icon="download-outline" text='Tap "Add to Home screen" or "Install app."' />
    </View>
  );
}

// ---------------------------------------------------------------------------
// One step: a small drawn icon in a rounded card, a number, and the
// instruction text -- deliberately abstract rather than a mockup of any
// real share sheet or menu, so it never drifts out of date with a real
// OS's own UI.
// ---------------------------------------------------------------------------

function Step({ number, icon, text }: { number: number; icon: keyof typeof Ionicons.glyphMap; text: string }) {
  return (
    <View style={styles.stepRow}>
      <View style={styles.stepIllustration}>
        <Ionicons name={icon} size={28} color={colors.green} />
      </View>
      <View style={styles.stepTextColumn}>
        <Text style={styles.stepNumber}>STEP {number}</Text>
        <Text style={styles.stepText}>{text}</Text>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// TUNE UP 7: the three real Safari bottom bar shapes, drawn -- never a
// screenshot, for the same reason this file's own top comment already
// gives for every other picture in this guide. Each one is a small,
// abstract illustration of the WHOLE bar a person actually sees, with the
// one real button to tap circled in the app's own gold and a short,
// literal label underneath. Built from three small, shared pieces --
// BarIcon (a plain or gold-circled icon in its own touch-target box) and
// AddressPill (the fake web address, either bare or carrying its own
// menu/reload icons for the "three lines" bar) -- so the three real shapes
// never drift out of sync with each other's own visual language.
// ---------------------------------------------------------------------------

const FAKE_ADDRESS = 'docsfitnessnj.github.io';

function BarIcon({
  icon,
  size = 20,
  highlighted,
  testID,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  size?: number;
  highlighted?: boolean;
  testID?: string;
}) {
  return (
    <View style={[styles.safariIconBox, highlighted && styles.safariIconBoxHighlight]} testID={testID}>
      <Ionicons name={icon} size={size} color={colors.text} />
    </View>
  );
}

// TUNE UP 8: real Safari draws this icon as three horizontal lines
// aligned on the LEFT, with the bottom line noticeably shorter than the
// top two -- Ionicons' own "menu-outline" glyph draws an even, centered
// hamburger instead, which real testers said does not match what they
// actually see on their own phone. Drawn from three plain bars rather
// than hunting for an exact-match icon glyph, the same "build it, don't
// chase a lookalike" approach this file's own phone mockup grid already
// uses for the hero illustration.
function ThreeLinesGlyph({ highlighted, testID }: { highlighted?: boolean; testID?: string }) {
  return (
    <View style={[styles.safariIconBox, highlighted && styles.safariIconBoxHighlight]} testID={testID}>
      <View style={styles.threeLinesGlyph}>
        <View style={styles.threeLinesBar} />
        <View style={styles.threeLinesBar} />
        <View style={[styles.threeLinesBar, styles.threeLinesBarShort]} />
      </View>
    </View>
  );
}

// TUNE UP 8: the real bar with the three dots also carries its own small
// page icon on the left side of the address pill itself -- a rounded
// rectangle sitting above two short lines -- which this guide's own
// picture (a) never showed at all before now, per a real tester's own
// report of what their phone actually shows there.
function PageIconGlyph() {
  return (
    <View style={styles.pageIconGlyph} testID="add-to-home-screen-step1-page-icon">
      <View style={styles.pageIconRect} />
      <View style={styles.pageIconLine} />
      <View style={styles.pageIconLine} />
    </View>
  );
}

function AddressPill({
  withMenuAndReload,
  withPageIcon,
  circleTestID,
}: {
  withMenuAndReload?: boolean;
  withPageIcon?: boolean;
  circleTestID?: string;
}) {
  if (withMenuAndReload) {
    // Picture b: the menu icon sits on the pill's OWN left side, the
    // reload arrow on its own right side -- both inside the same pill the
    // address text lives in, never outside it.
    return (
      <View style={[styles.safariAddressPill, styles.safariAddressPillWide]}>
        <ThreeLinesGlyph highlighted testID={circleTestID} />
        <View style={styles.safariAddressTextWrap}>
          <Ionicons name="lock-closed-outline" size={10} color={colors.textMuted} />
          <Text style={styles.safariAddressText} numberOfLines={1}>
            {FAKE_ADDRESS}
          </Text>
        </View>
        <Ionicons name="refresh-outline" size={16} color={colors.textMuted} />
      </View>
    );
  }
  return (
    <View style={styles.safariAddressPill}>
      {withPageIcon && <PageIconGlyph />}
      <Ionicons name="lock-closed-outline" size={10} color={colors.textMuted} />
      <Text style={styles.safariAddressText} numberOfLines={1}>
        {FAKE_ADDRESS}
      </Text>
    </View>
  );
}

type SafariBarVariant = 'dots' | 'lines' | 'share';

function SafariBarPicture({
  variant,
  label,
  testID,
}: {
  variant: SafariBarVariant;
  label: string;
  testID: string;
}) {
  const circleTestID = `${testID}-circle`;
  return (
    <View style={styles.safariBarCard} testID={testID}>
      {variant === 'dots' && (
        // a. Back arrow left, the web address in the middle (with its own
        // small page icon on the left, per TUNE UP 8), a "..." button at
        // the bottom right -- circle the "...".
        <View style={styles.safariBarRow}>
          <BarIcon icon="chevron-back" />
          <AddressPill withPageIcon />
          <BarIcon icon="ellipsis-horizontal" highlighted testID={circleTestID} />
        </View>
      )}
      {variant === 'lines' && (
        // b. Back arrow left, then the pill shaped address bar carrying
        // its own menu icon (left) and reload arrow (right), then a tabs
        // button (two overlapping squares) at the far right -- no "...",
        // no Share button anywhere on this bar. Circle the three lines.
        <View style={styles.safariBarRow}>
          <BarIcon icon="chevron-back" />
          <AddressPill withMenuAndReload circleTestID={circleTestID} />
          <BarIcon icon="copy-outline" size={17} />
        </View>
      )}
      {variant === 'share' && (
        // c. The web address on its own row on top, a row of buttons
        // underneath it, the Share button in the middle of that row --
        // circle the Share button.
        <View style={styles.safariTwoRowGroup}>
          <AddressPill />
          <View style={styles.safariBarRowSpread}>
            <BarIcon icon="chevron-back" size={18} />
            <BarIcon icon="chevron-forward" size={18} />
            <BarIcon icon="share-outline" highlighted testID={circleTestID} />
            <BarIcon icon="bookmark-outline" size={18} />
            <BarIcon icon="copy-outline" size={17} />
          </View>
        </View>
      )}
      <Text style={styles.safariBarLabel}>{label}</Text>
    </View>
  );
}

async function copyAppLink(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(APP_SHARE_URL);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// The small banner -- rule 4's quieter stand in once the 3 day
// REMIND ME LATER window has already come and gone once before. Tapping
// it reopens the full guide; the X just dismisses it for this session.
// ---------------------------------------------------------------------------

function AddToHomeScreenBanner({ onOpen, onDismiss }: { onOpen: () => void; onDismiss: () => void }) {
  return (
    <View
      style={styles.bannerWrap}
      pointerEvents="box-none"
      nativeID="add-to-home-screen-banner-wrap"
      testID="add-to-home-screen-banner-wrap"
    >
      <AppPressable
        style={styles.bannerBar}
        onPress={onOpen}
        pressedStyle={styles.bannerBarPressed}
        testID="add-to-home-screen-banner"
      >
        <Ionicons name="add-circle-outline" size={18} color={colors.white} />
        <Text style={styles.bannerText} numberOfLines={2}>
          Put Doc's on your home screen
        </Text>
        <AppPressable
          onPress={(e) => {
            e.stopPropagation();
            onDismiss();
          }}
          hitSlop={10}
          testID="add-to-home-screen-banner-dismiss"
        >
          <Ionicons name="close" size={18} color={colors.white} />
        </AppPressable>
      </AppPressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  // TUNE UP 9, item 3.
  allSetWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  allSetIcon: {
    marginBottom: 20,
  },
  allSetTitle: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 30,
    lineHeight: 34,
    letterSpacing: 0.5,
    textAlign: 'center',
    marginBottom: 10,
  },
  allSetSubtitle: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 21,
    textAlign: 'center',
  },
  // TUNE UP 1, item 4: flexGrow:1 here only ever STRETCHES short content to
  // fill the visible area (it never shrinks below natural content height),
  // so it was never what stood between a member and a genuinely scrollable
  // screen -- the real fix is making sure there's always real headroom
  // below the button column regardless of browser chrome, via
  // buttonColumn's own generous paddingBottom plus the #add-to-home-
  // screen-guide-footer CSS rule below for the real safe-area inset on
  // top of it (see that nativeID's own comment).
  screenContent: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingBottom: 16,
    alignItems: 'stretch',
  },
  back: { alignSelf: 'flex-start', marginLeft: 12, marginBottom: 8 },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginTop: 8,
    marginBottom: 24,
  },
  // TUNE UP 2, item 2: a real app icon file is a flat, square-cornered PNG
  // (confirmed directly against apple-touch-icon.png's own pixels -- iOS
  // applies its own rounded mask to it at display time, the art itself has
  // none baked in), so this tile has to apply that rounding itself now
  // that it holds the real square image edge to edge rather than a small
  // centered glyph floating over its own flat-colored backdrop. True iOS
  // "squircle" corners are a continuous superellipse curve, not a plain
  // circular arc -- not reproducible with a single borderRadius number --
  // so this uses the widely cited ~22% of width approximation (round(44 *
  // 0.22) = 10) as the closest a plain circular radius gets to that real
  // shape, a stylistic judgment call, not an exact replica. overflow:
  // hidden is what actually clips the edge-to-edge image to that rounded
  // rect; backgroundColor stays only as a same-color fallback for the
  // brief window before the image paints.
  heroIconTile: {
    width: 44,
    height: 44,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroIconMark: {
    width: '100%',
    height: '100%',
  },
  heroConnector: {
    marginHorizontal: -2,
  },
  heroPhone: {
    width: 52,
    height: 78,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.green,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroPhoneGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    width: 36,
    gap: 4,
    justifyContent: 'center',
  },
  // heroGridSlot's own borderRadius:4 is shared by the plain gray
  // placeholder squares too, which are generic decorative "other apps"
  // stand ins, not icons -- left exactly as is, per "change nothing else."
  // Only the one highlighted slot now holds the real icon edge to edge, so
  // only it gets its own tighter, icon-accurate borderRadius override
  // below (round(15 * 0.22) = 3, the same ~22% ratio as heroIconTile's
  // own, just scaled to this cell's own smaller size) plus overflow:
  // hidden to actually clip the image to it. The gold ring (borderWidth/
  // borderColor) is this hero's own "the one that was just added"
  // affordance, layered OUTSIDE that rounded icon shape -- it has nothing
  // to do with how iOS itself rounds the icon artwork, so it stays
  // untouched.
  heroGridSlot: {
    width: 15,
    height: 15,
    borderRadius: 4,
    backgroundColor: colors.hairline,
  },
  heroGridSlotHighlight: {
    borderRadius: 3,
    overflow: 'hidden',
    backgroundColor: colors.green,
    borderWidth: 1.5,
    borderColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroGridSlotMark: {
    width: '100%',
    height: '100%',
  },
  title: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 30,
    lineHeight: 34,
    letterSpacing: 0.5,
    textAlign: 'center',
  },
  why: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 21,
    textAlign: 'center',
    marginTop: 10,
    marginBottom: 28,
  },
  whyBooking: {
    color: colors.text,
    fontFamily: fonts.bodySemiBold,
    marginBottom: 0,
  },
  stepList: {
    gap: 18,
  },
  // TUNE UP 7: step 1 alone now carries its own three picture cards
  // directly beneath its numbered instruction row -- the old
  // stepWithFootnote/stepFootnote pair (a single line of words standing in
  // for the third real bar shape) is gone, replaced by this block plus the
  // three SafariBarPicture cards below.
  stepOneBlock: {
    gap: 14,
  },
  step1Pictures: {
    gap: 14,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  stepIllustration: {
    width: 56,
    height: 56,
    borderRadius: 14,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepTextColumn: {
    flex: 1,
  },
  stepNumber: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 1,
    marginBottom: 2,
  },
  stepText: {
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 15,
    lineHeight: 20,
  },
  subNote: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 14,
  },
  subNoteThen: {
    color: colors.text,
    fontFamily: fonts.labelSemiBold,
    fontSize: 13,
    letterSpacing: 0.5,
    marginTop: 20,
    marginBottom: 14,
  },
  // TUNE UP 7: the three drawn Safari bottom bar pictures -- one rounded
  // card per real bar shape, matching this app's own established card
  // language (colors.card background, a hairline border, 14px radius --
  // the exact same treatment stepIllustration already uses above, just
  // sized to hold a whole bar rather than one small glyph).
  safariBarCard: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    padding: 12,
  },
  safariBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  safariBarRowSpread: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  safariTwoRowGroup: {
    gap: 10,
  },
  safariBarLabel: {
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 14,
    lineHeight: 19,
    textAlign: 'center',
    marginTop: 10,
  },
  // A plain icon's own touch-target box; the highlighted variant below
  // adds the real gold ring "circled in the app's gold" asks for, plus a
  // faint matching fill so it reads clearly even at this small a size.
  safariIconBox: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  safariIconBoxHighlight: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 2.5,
    borderColor: colors.gold,
    backgroundColor: 'rgba(229, 184, 11, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // TUNE UP 8: the real three lines bar icon -- left aligned, the bottom
  // bar noticeably shorter than the top two, never a centered, even
  // hamburger shape.
  threeLinesGlyph: {
    alignItems: 'flex-start',
    gap: 3,
  },
  threeLinesBar: {
    width: 14,
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.text,
  },
  threeLinesBarShort: {
    width: 8,
  },
  // TUNE UP 8: the small page icon the real three dots bar's own address
  // pill carries on its left side -- a rounded rectangle above two short
  // lines, stacked.
  pageIconGlyph: {
    alignItems: 'center',
    gap: 2,
  },
  pageIconRect: {
    width: 10,
    height: 7,
    borderRadius: 2,
    borderWidth: 1,
    borderColor: colors.textMuted,
  },
  pageIconLine: {
    width: 7,
    height: 1.5,
    borderRadius: 1,
    backgroundColor: colors.textMuted,
  },
  safariAddressPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.hairline,
    borderRadius: 999,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  // Picture b's own pill carries its menu/reload icons inside itself, so
  // it needs its own tighter internal padding -- BarIcon's own highlighted
  // box already supplies its own visual margin on the left.
  safariAddressPillWide: {
    paddingVertical: 4,
    paddingHorizontal: 4,
    justifyContent: 'space-between',
  },
  safariAddressTextWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  safariAddressText: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 12,
  },
  copyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: colors.green,
    borderRadius: 10,
    paddingVertical: 12,
    marginBottom: 6,
  },
  copyButtonText: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 14,
    letterSpacing: 0.8,
  },
  buttonColumn: {
    marginTop: 32,
    gap: 16,
    // TUNE UP 1, item 4: a real, generous flat buffer below REMIND ME
    // LATER on its own (the one that actually matters in ordinary,
    // not-yet-installed browser chrome, where --real-safe-bottom is
    // always 0) -- confirmed on a real iPhone this button used to sit
    // partly off the bottom of the screen with nothing below it to
    // scroll into view. The matching index.html CSS rule, keyed to this
    // row's own nativeID, stacks the real safe-area inset on top of this
    // additively for the one path this component could in principle
    // still reach it from (it never actually can in practice, since the
    // guide is suppressed the instant the app is genuinely standalone --
    // kept anyway for consistency with every other trailing-content
    // safe-area rule in this app).
    paddingBottom: 24,
    alignItems: 'stretch',
  },
  primaryButton: {
    backgroundColor: colors.green,
    borderRadius: 10,
    paddingVertical: 16,
    alignItems: 'center',
  },
  primaryButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 15,
    letterSpacing: 1,
  },
  laterLink: {
    alignItems: 'center',
    paddingVertical: 6,
  },
  laterLinkText: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 13,
    letterSpacing: 0.8,
  },
  bannerWrap: {
    position: 'absolute',
    // The ordinary-browser-chrome value -- public/index.html's own
    // #add-to-home-screen-banner-wrap rule adds the real safe-area inset
    // on top of this exact number in standalone mode, never a separate,
    // stacked fill. See AGENTS.md's "Web safe-area insets" writeup.
    top: 68,
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 600,
  },
  bannerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.greenDeep,
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    maxWidth: 420,
    width: '100%',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  bannerBarPressed: {
    backgroundColor: colors.green,
  },
  bannerText: {
    flex: 1,
    color: colors.white,
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
  },
});

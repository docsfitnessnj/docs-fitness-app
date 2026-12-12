import React, { useLayoutEffect, useMemo, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppPressable } from './AppPressable';
import { ScreenOverlay } from './ScreenOverlay';
import { APP_SHARE_URL } from '../lib/links';
import {
  detectHomeScreenGuidePlatform,
  HomeScreenGuidePlatform,
  INITIAL_HOME_SCREEN_GUIDE_MODE,
  resolveHomeScreenGuideTourBlock,
  setRemindLater,
  useBeforeInstallPromptEvent,
} from '../lib/homeScreenGuideGate';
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

export function AddToHomeScreenGuideOverlay({ manualOpen, onCloseManual, onRequestOpen, onFullVisibleChange }: Props) {
  const [autoDismissed, setAutoDismissed] = useState(false);
  const platform = useMemo(() => detectHomeScreenGuidePlatform(), []);

  // A plain exported constant from the gate module, not a hook -- see
  // that file's own top comment for why: it genuinely never changes for
  // the rest of this page load, computed once well before this component
  // ever mounted.
  const autoMode = INITIAL_HOME_SCREEN_GUIDE_MODE;

  const showFull = manualOpen || (autoMode === 'full' && !autoDismissed);
  const showBanner = !manualOpen && autoMode === 'banner' && !autoDismissed;

  // useLayoutEffect, not useEffect -- fires before the browser paints, so
  // MainApp's own tabBarHidden re-render (one state update away) lands in
  // the same frame as this component's own first "showFull" render,
  // rather than one tick late. Correctness never depended on this (this
  // overlay's own fullBleed box already paints over the tab bar's own
  // area regardless of tabBarHidden's timing), but a late-arriving sync
  // would otherwise be a real, if brief, visible flash of the real tab
  // bar poking through on the very first frame the guide shows.
  useLayoutEffect(() => {
    onFullVisibleChange?.(showFull);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showFull]);

  const dismiss = (remindLater: boolean) => {
    if (remindLater) setRemindLater();
    resolveHomeScreenGuideTourBlock();
    setAutoDismissed(true);
    onCloseManual();
  };

  return (
    <>
      <ScreenOverlay visible={showFull} fullBleed topFillColor={colors.background} topBasePadding={60}>
        <AddToHomeScreenGuideContent
          platform={platform}
          onDidIt={() => dismiss(false)}
          onRemindLater={() => dismiss(true)}
        />
      </ScreenOverlay>
      {showBanner && <AddToHomeScreenBanner onOpen={onRequestOpen} onDismiss={() => setAutoDismissed(true)} />}
    </>
  );
}

// ---------------------------------------------------------------------------
// The full screen guide's own content
// ---------------------------------------------------------------------------

type ContentProps = {
  platform: HomeScreenGuidePlatform;
  onDidIt: () => void;
  onRemindLater: () => void;
};

function AddToHomeScreenGuideContent({ platform, onDidIt, onRemindLater }: ContentProps) {
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.screenContent}
      showsVerticalScrollIndicator={false}
      testID="add-to-home-screen-guide"
    >
      <HomeScreenGuideHero />
      <Text style={styles.title}>ADD DOC'S TO YOUR HOME SCREEN</Text>
      <Text style={styles.why}>Open it with one tap, just like any other app.</Text>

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
  );
}

// ---------------------------------------------------------------------------
// TUNE UP 1, item 1: the new hero -- the goal in one glance, left to right:
// Doc's real app icon (the exact same image icon-192.png/icon-512.png put
// on a real home screen -- a green rounded tile with the kettlewave mark,
// rebuilt here from the same committed white-ink-on-transparent asset
// KettlewaveMark.tsx already uses, never a screenshot of the real icon
// file itself, since public/*.png is a static web asset outside Metro's
// require() pipeline, not a bundled one) + a plus + an arrow + a small
// drawn phone mockup with a grid of plain placeholder app squares and
// that same mark sitting in one slot, gold-ringed to read as "the one
// that was just added." Pure RN Views/Image, no screenshot of real OS
// chrome anywhere in it. Kept to the three named app colors (green,
// gold, the off-white background) for every drawn element; the
// headline/subline text below it keeps this app's own ordinary text
// colors, same as every other screen.
// ---------------------------------------------------------------------------

const HERO_GRID_HIGHLIGHT_INDEX = 3;
const HERO_GRID_SLOT_COUNT = 6;

function HomeScreenGuideHero() {
  return (
    <View style={styles.heroRow} testID="add-to-home-screen-hero">
      <View style={styles.heroIconTile} testID="add-to-home-screen-hero-icon">
        <Image
          source={require('../../assets/brand/kettlewave-filled.png')}
          resizeMode="contain"
          style={styles.heroIconMark}
        />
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
                <Image
                  source={require('../../assets/brand/kettlewave-filled.png')}
                  resizeMode="contain"
                  style={styles.heroGridSlotMark}
                />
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
function IosSafariSteps() {
  return (
    <View style={styles.stepList} testID="add-to-home-screen-steps-ios-safari">
      <View style={styles.stepWithFootnote}>
        <Step
          number={1}
          icon="ellipsis-horizontal-circle-outline"
          text='Tap the "..." button at the bottom right of the screen.'
        />
        <Text style={styles.stepFootnote} testID="add-to-home-screen-step1-footnote">
          Don't see the three dots? Tap the Share button at the bottom instead, then go to step 3.
        </Text>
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
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginTop: 8,
    marginBottom: 24,
  },
  heroIconTile: {
    width: 44,
    height: 44,
    borderRadius: 11,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroIconMark: {
    width: 18,
    height: 26,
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
  heroGridSlot: {
    width: 15,
    height: 15,
    borderRadius: 4,
    backgroundColor: colors.hairline,
  },
  heroGridSlotHighlight: {
    backgroundColor: colors.green,
    borderWidth: 1.5,
    borderColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroGridSlotMark: {
    width: 6,
    height: 9,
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
  stepList: {
    gap: 18,
  },
  stepWithFootnote: {
    gap: 8,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  stepFootnote: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    marginLeft: 70,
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

import React, { useLayoutEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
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
      <View style={styles.iconBadge}>
        <Ionicons name="add-circle" size={40} color={colors.green} />
      </View>
      <Text style={styles.title}>Put Doc's on your home screen</Text>
      <Text style={styles.why}>It opens like a real app and you'll get notifications.</Text>

      <PlatformSteps platform={platform} />

      <View style={styles.buttonColumn}>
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

function IosSafariSteps() {
  return (
    <View style={styles.stepList} testID="add-to-home-screen-steps-ios-safari">
      <Step number={1} icon="share-outline" text="Tap the Share button at the bottom of the screen." />
      <Step number={2} icon="add-circle-outline" text='Scroll down and tap "Add to Home Screen."' />
      <Step number={3} icon="checkmark-circle-outline" text='Tap "Add."' />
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
      <Text style={styles.subNoteThen}>Once you're in Safari:</Text>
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
  screenContent: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingBottom: 32,
    alignItems: 'stretch',
  },
  iconBadge: {
    alignSelf: 'center',
    marginTop: 8,
    marginBottom: 12,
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

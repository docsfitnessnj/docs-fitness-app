import React, { useEffect, useLayoutEffect, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BackButton } from './BackButton';
import { AppPressable } from './AppPressable';
import { ScreenOverlay } from './ScreenOverlay';
import { useAuth } from '../context/AuthContext';
import { APP_SHARE_URL, copyInviteLink } from '../lib/links';
import {
  BeforeInstallPromptEvent,
  detectHomeScreenGuidePlatform,
  forgetInstallPrompt,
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

// The Add To Home Screen guide: a panel at the bottom of the screen with only
// the steps for this member's own phone and browser. Never show a second way
// ("or if you don't see that"); testers gave up on it. When it shows is
// decided in homeScreenGuideGate.ts. The menu row, the Settings button and the
// small banner all open this same one.

type Props = {
  manualOpen: boolean;
  onCloseManual: () => void;
  onBackManual: () => void;
  // The banner asks App.tsx to open the guide, like the menu row does.
  onRequestOpen: () => void;
  // App.tsx hides the tab bar while the guide is up.
  onFullVisibleChange?: (visible: boolean) => void;
};

export function AddToHomeScreenGuideOverlay({ manualOpen, onCloseManual, onBackManual, onRequestOpen, onFullVisibleChange }: Props) {
  const [autoDismissed, setAutoDismissed] = useState(false);
  const [showAllSet, setShowAllSet] = useState(false);
  const { user } = useAuth();
  const autoMode = useHomeScreenGuideMode();

  const showFull = !showAllSet && !isStandaloneDisplay() && (manualOpen || (autoMode === 'full' && !autoDismissed));
  const showBanner = !showAllSet && !manualOpen && autoMode === 'banner' && !autoDismissed;

  // Before paint, so the tab bar never flashes through on the first frame.
  useLayoutEffect(() => {
    onFullVisibleChange?.(showFull || showAllSet);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showFull, showAllSet]);

  const remindLater = () => {
    setRemindLater();
    resolveHomeScreenGuideTourBlock();
    setAutoDismissed(true);
    onCloseManual();
  };

  // Android only: the app is on the home screen now, so the tour waits for the
  // first time it is opened from there, not for this tab.
  const installed = () => {
    setShowAllSet(true);
    if (user) maybeShowPushPermissionPrompt(user.id);
  };

  const dismissAllSet = () => {
    keepTourBlockedThisSession();
    setShowAllSet(false);
    setAutoDismissed(true);
    onCloseManual();
  };

  return (
    <>
      {showFull && (
        <GuidePanel onBack={manualOpen ? onBackManual : undefined} onRemindLater={remindLater} onInstalled={installed} />
      )}
      <ScreenOverlay visible={showAllSet} fullBleed topFillColor={colors.background} topBasePadding={60}>
        <AddToHomeScreenAllSetContent onDismiss={dismissAllSet} />
      </ScreenOverlay>
      {showBanner && <AddToHomeScreenBanner onOpen={onRequestOpen} onDismiss={() => setAutoDismissed(true)} />}
    </>
  );
}

// Shown once the app is really installed. Tapping anywhere goes back to the
// app in this tab.
function AddToHomeScreenAllSetContent({ onDismiss }: { onDismiss: () => void }) {
  return (
    <AppPressable style={styles.allSetWrap} onPress={onDismiss} testID="add-to-home-screen-all-set">
      <Ionicons name="checkmark-circle" size={56} color={colors.green} style={styles.allSetIcon} />
      <Text style={styles.allSetTitle}>You're all set.</Text>
      <Text style={styles.allSetSubtitle}>Open Doc's from your home screen and sign in once.</Text>
    </AppPressable>
  );
}

// The very file the phone puts on the home screen, read from its own tag in
// index.html, so the picture here can never differ from the real icon.
function homeScreenIconUrl(): string | undefined {
  return document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]')?.href;
}

type PanelProps = {
  // Only when the member opened the guide themselves. The one that opens by
  // itself has nowhere to go back to.
  onBack?: () => void;
  onRemindLater: () => void;
  onInstalled: () => void;
};

function GuidePanel({ onBack, onRemindLater, onInstalled }: PanelProps) {
  const [platform] = useState(detectHomeScreenGuidePlatform);
  const [iconUrl] = useState(homeScreenIconUrl);
  return (
    <View style={styles.backdrop}>
      <View style={styles.panel}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          testID="add-to-home-screen-guide"
        >
          {onBack && <BackButton onPress={onBack} style={styles.back} testID="add-to-home-screen-back" />}
          <Text style={styles.eyebrow}>ONE LAST STEP</Text>
          <View style={styles.titleRow}>
            <Image source={{ uri: iconUrl }} style={styles.icon} testID="add-to-home-screen-icon" />
            <Text style={styles.title}>PUT DOC'S ON YOUR HOME SCREEN</Text>
          </View>
          <Text style={styles.why}>So it opens full screen like a real app, and reminders reach your phone.</Text>

          <PlatformBody platform={platform} onInstalled={onInstalled} />

          <View style={styles.lookRow}>
            <Image source={{ uri: iconUrl }} style={styles.iconSmall} testID="add-to-home-screen-icon-small" />
            <Text style={styles.lookText}>Look for this icon on your home screen.</Text>
          </View>
          <View nativeID="add-to-home-screen-guide-footer">
            <AppPressable style={styles.laterLink} onPress={onRemindLater} testID="add-to-home-screen-remind-later">
              <Text style={styles.laterLinkText}>REMIND ME LATER</Text>
            </AppPressable>
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

// Each step has a small drawn picture of the button to tap: an icon, the
// square with a plus that sits beside Add to Home Screen, or the button's word.
type StepPicture = { icon: keyof typeof Ionicons.glyphMap } | { plus: true } | { word: string };
type GuideStep = { text: string; picture: StepPicture };

const SHARE: StepPicture = { icon: 'share-outline' };
const PLUS: StepPicture = { plus: true };
const ADD: StepPicture = { word: 'Add' };

const STEPS: Record<'iosSafari26' | 'iosSafari' | 'iosChrome' | 'android', GuideStep[]> = {
  iosSafari26: [
    { text: 'Tap the three dots at the bottom right', picture: { icon: 'ellipsis-horizontal' } },
    { text: 'Tap Share', picture: SHARE },
    { text: 'Tap Add to Home Screen, then Add', picture: PLUS },
  ],
  iosSafari: [
    { text: 'Tap the Share square at the bottom', picture: SHARE },
    { text: 'Scroll down, tap Add to Home Screen', picture: PLUS },
    { text: 'Tap Add', picture: ADD },
  ],
  iosChrome: [
    { text: 'Tap Share at the top right, next to the address bar', picture: SHARE },
    { text: 'Scroll down, tap Add to Home Screen', picture: PLUS },
    { text: 'Tap Add', picture: ADD },
  ],
  android: [
    { text: 'Tap the three dots at the top right', picture: { icon: 'ellipsis-vertical' } },
    { text: 'Tap Add to Home screen or Install app', picture: PLUS },
    { text: 'Tap Install', picture: { word: 'Install' } },
  ],
};

function PlatformBody({ platform, onInstalled }: { platform: HomeScreenGuidePlatform; onInstalled: () => void }) {
  if (platform === 'iosOther') return <OpenInSafari />;
  if (platform === 'iosSafari26' || platform === 'iosSafari' || platform === 'iosChrome') return <Steps steps={STEPS[platform]} />;
  return <AndroidBody onInstalled={onInstalled} />;
}

function Steps({ steps }: { steps: GuideStep[] }) {
  return (
    <View style={styles.steps} testID="add-to-home-screen-steps">
      {steps.map(({ text, picture }, i) => (
        <View key={text} style={styles.step} testID={`add-to-home-screen-step-${i + 1}`}>
          <View style={styles.stepNumber}>
            <Text style={styles.stepNumberText}>{i + 1}</Text>
          </View>
          <Text style={styles.stepText}>{text}</Text>
          <View style={styles.stepPicture}>
            {'icon' in picture && <Ionicons name={picture.icon} size={24} color={colors.green} />}
            {'plus' in picture && (
              <View style={styles.plusSquare}>
                <Ionicons name="add" size={17} color={colors.green} />
              </View>
            )}
            {'word' in picture && <Text style={styles.stepWord}>{picture.word}</Text>}
          </View>
        </View>
      ))}
    </View>
  );
}

function AndroidBody({ onInstalled }: { onInstalled: () => void }) {
  const prompt = useBeforeInstallPromptEvent();

  // Chrome says so itself once the app is installed, from the button or from
  // its own menu.
  useEffect(() => {
    window.addEventListener('appinstalled', onInstalled);
    return () => window.removeEventListener('appinstalled', onInstalled);
  });

  if (!prompt) return <Steps steps={STEPS.android} />;

  const install = async (event: BeforeInstallPromptEvent) => {
    try {
      await event.prompt();
      if ((await event.userChoice).outcome === 'accepted') onInstalled();
    } catch {
      // Already used, or refused by the browser. The steps take over.
    }
    forgetInstallPrompt(event);
  };
  return (
    <AppPressable style={styles.bigButton} onPress={() => install(prompt)} testID="add-to-home-screen-install">
      <Text style={styles.bigButtonText}>INSTALL THE APP</Text>
    </AppPressable>
  );
}

function OpenInSafari() {
  const [copied, setCopied] = useState<boolean | null>(null);
  return (
    <View>
      <Text style={styles.safariLine}>Open this app in Safari to add it to your home screen.</Text>
      <AppPressable
        style={styles.bigButton}
        onPress={async () => setCopied(await copyInviteLink())}
        testID="add-to-home-screen-copy-link"
      >
        <Text style={styles.bigButtonText}>{copied ? 'LINK COPIED' : 'COPY LINK'}</Text>
      </AppPressable>
      {/* Some browsers refuse to copy. The address can still be held and copied. */}
      {copied === false && (
        <Text style={styles.address} selectable testID="add-to-home-screen-address">
          {APP_SHARE_URL}
        </Text>
      )}
    </View>
  );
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
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 500,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(18, 33, 28, 0.6)',
  },
  panel: {
    maxHeight: '94%',
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    backgroundColor: colors.background,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    overflow: 'hidden',
  },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { paddingHorizontal: 22, paddingTop: 22 },
  back: { alignSelf: 'flex-start', marginTop: -12, marginLeft: -6, marginBottom: 4 },
  eyebrow: {
    color: colors.goldDeep,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1.4,
    marginBottom: 10,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  icon: { width: 60, height: 60, borderRadius: 14 },
  title: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 29,
    lineHeight: 31,
    letterSpacing: 0.4,
  },
  why: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 21,
    marginTop: 12,
    marginBottom: 16,
  },
  steps: { gap: 8 },
  step: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 60,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.card,
  },
  stepNumber: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.green,
  },
  stepNumberText: { color: colors.white, fontFamily: fonts.labelBold, fontSize: 16 },
  stepText: { flex: 1, color: colors.text, fontFamily: fonts.bodySemiBold, fontSize: 16, lineHeight: 21 },
  stepPicture: {
    minWidth: 44,
    height: 44,
    paddingHorizontal: 8,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(7, 102, 82, 0.1)',
  },
  plusSquare: {
    width: 23,
    height: 23,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepWord: { color: colors.green, fontFamily: fonts.bodySemiBold, fontSize: 15 },
  safariLine: { color: colors.text, fontFamily: fonts.bodySemiBold, fontSize: 16, lineHeight: 22, marginBottom: 14 },
  address: { color: colors.text, fontFamily: fonts.body, fontSize: 14, textAlign: 'center', marginTop: 12 },
  bigButton: {
    backgroundColor: colors.green,
    borderRadius: 12,
    minHeight: 58,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bigButtonText: { color: colors.white, fontFamily: fonts.labelBold, fontSize: 18, letterSpacing: 1 },
  lookRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, marginTop: 16 },
  iconSmall: { width: 30, height: 30, borderRadius: 7 },
  lookText: { color: colors.textMuted, fontFamily: fonts.body, fontSize: 14 },
  laterLink: { alignItems: 'center', justifyContent: 'center', minHeight: 44, marginTop: 8 },
  laterLinkText: { color: colors.textMuted, fontFamily: fonts.labelSemiBold, fontSize: 13, letterSpacing: 0.8 },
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

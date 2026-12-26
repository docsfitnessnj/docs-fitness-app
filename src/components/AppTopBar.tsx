import React, { useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { AppPressable } from './AppPressable';
import { KettlewaveMark } from './brand/KettlewaveMark';
import { SafeAreaTopFill } from './SafeAreaTopFill';
import { UnreadCountBadge } from './UnreadCountBadge';
import { NotificationBellBadge } from './NotificationBellBadge';
import { useGroupChatUnread } from '../context/GroupChatUnreadContext';
import { useNotifications } from '../context/NotificationsContext';
import { colors, fonts } from '../theme';

// Matches the "DOC'S FITNESS" title's own cap height, not the title plus
// subtitle block -- Bebas Neue is a tall condensed all-caps face with
// almost no descenders, so with the title's lineHeight pulled in to match
// its fontSize (stripping the font's default leading), fontSize itself is
// a close read of cap height. Fixed and independent of subtitle text, so
// it never resizes between tabs.
const TITLE_FONT_SIZE = 20;
const TOP_BAR_MARK_HEIGHT = TITLE_FONT_SIZE;

type Props = {
  subtitle?: string;
  onOpenSidebar: () => void;
  onOpenSearch: () => void;
  // Only passed in on the Community tab — every other tab leaves this
  // undefined and the icon simply doesn't render. Opens the same DOC'S
  // GROUP CHAT screen as the hamburger drawer row and the desktop sidebar.
  onOpenGroupChat?: () => void;
  // CHECKPOINT 3 TUNE UP 3, item 1 -- unlike the chat icon, the bell shows
  // on every tab (a required prop, never optional): a class reminder, a
  // reply, an announcement, and the rest can land regardless of which tab
  // a member happens to be looking at, so there's no tab it would ever be
  // correct to hide this on.
  onOpenNotifications: () => void;
  // Web-only hidden diagnostic tool (see DebugOverlay.web.tsx). Undefined
  // on native, where the wordmark press handler below simply no-ops.
  onOpenDebugOverlay?: () => void;
  // CHECKPOINT 6, item 5 -- swaps the top left hamburger icon for a back
  // arrow while true, only ever passed true on the DOC'S COWS tab and only
  // when it was reached from somewhere other than its own tab button (see
  // docsCowsBackOrigin.ts). Every other tab always leaves this false, so
  // the hamburger icon is the only thing that ever renders there.
  showBackButton?: boolean;
  onBackPress?: () => void;
};

// 5 taps on the wordmark within 2s opens the debug overlay -- deliberately
// not a visible button or gesture hint anywhere, so there's no trace of it
// in normal use. A ref (not state) for the timestamps: this is pure
// bookkeeping for a gesture detector, not something that should ever
// trigger its own re-render.
const DEBUG_TAP_COUNT = 5;
const DEBUG_TAP_WINDOW_MS = 2000;

export function AppTopBar({
  subtitle,
  onOpenSidebar,
  onOpenSearch,
  onOpenGroupChat,
  onOpenNotifications,
  onOpenDebugOverlay,
  showBackButton,
  onBackPress,
}: Props) {
  const { unreadCount } = useGroupChatUnread();
  const { unreadCount: notificationUnreadCount } = useNotifications();
  const tapTimestamps = useRef<number[]>([]);

  const handleWordmarkPress = () => {
    if (!onOpenDebugOverlay) return;
    const now = Date.now();
    tapTimestamps.current = [...tapTimestamps.current.filter((t) => now - t < DEBUG_TAP_WINDOW_MS), now];
    if (tapTimestamps.current.length >= DEBUG_TAP_COUNT) {
      tapTimestamps.current = [];
      onOpenDebugOverlay();
    }
  };

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      {/* SafeAreaView's own `edges={['top']}` inset is correct on native.
          On web it is NOT inert -- react-native-safe-area-context's web
          implementation actively measures the real env(safe-area-inset-
          top) via a hidden probe and feeds it through here live, which a
          desktop/mobile BROWSER test can't distinguish from "does
          nothing" (no notch there, so it measures 0 either way) but which
          was quietly adding the real inset a SECOND time, on top of
          SafeAreaTopFill below, in an installed standalone iPhone PWA --
          the actual cause of the "roughly double" top offset bug.
          AppSafeAreaProvider (see App.tsx) now pins useSafeAreaInsets()/
          SafeAreaView to zero on web permanently, so this edge really is
          inert here, by construction -- SafeAreaTopFill is the one actual
          source of the real inset. See AGENTS.md. */}
      <SafeAreaTopFill backgroundColor={colors.card} />
      <View style={styles.bar}>
        {/* The two sides share the space equally, so the text between them
            sits in the middle of the screen. */}
        <View style={styles.side}>
          {showBackButton && onBackPress ? (
            <AppPressable onPress={onBackPress} hitSlop={8} style={styles.iconButton} testID="docs-cows-back">
              <Ionicons name="arrow-back" size={24} color={colors.text} />
            </AppPressable>
          ) : (
            <AppPressable onPress={onOpenSidebar} hitSlop={8} style={styles.iconButton} testID="open-sidebar">
              <Ionicons name="menu-outline" size={24} color={colors.text} />
            </AppPressable>
          )}
        </View>

        <View style={styles.titleWrap}>
          <AppPressable onPress={handleWordmarkPress} testID="app-wordmark">
            {/* Hangs off the left of the text, taking up no room of its own. */}
            <View style={styles.mark}>
              <KettlewaveMark height={TOP_BAR_MARK_HEIGHT} />
            </View>
            <Text style={styles.title}>DOC'S FITNESS</Text>
          </AppPressable>
          {/* A sibling of the wordmark (not nested inside it) so its own width —
              which varies a lot by tab ("COMMUNITY" vs "DOC'S COWS + LEADERBOARD")
              — can never shift the wordmark itself; titleWrap's alignItems:'center' centers
              each of them independently. */}
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>

        <View style={[styles.side, styles.rightGroup]}>
          {onOpenGroupChat ? (
            <AppPressable onPress={onOpenGroupChat} hitSlop={8} style={styles.iconButton} testID="open-group-chat">
              <Ionicons name="chatbubbles-outline" size={22} color={colors.text} />
              <UnreadCountBadge count={unreadCount} style={styles.topBarIconBadge} />
            </AppPressable>
          ) : (
            // A same-sized, invisible stand-in for the group-chat icon that
            // only the Community tab actually shows. Without this, the
            // right side is narrower on every other tab, titleWrap's
            // centered content shifts to fill that extra space, and the
            // mark + wordmark lockup visibly moves tab to tab.
            <View style={styles.iconButton} />
          )}
          {/* CHECKPOINT 3 TUNE UP 3, item 1 -- the bell, next to chat and
              search, on every tab. */}
          <AppPressable onPress={onOpenNotifications} hitSlop={8} style={styles.iconButton} testID="open-notifications">
            <Ionicons name="notifications-outline" size={22} color={colors.text} />
            <NotificationBellBadge count={notificationUnreadCount} style={styles.topBarIconBadge} />
          </AppPressable>
          <AppPressable onPress={onOpenSearch} hitSlop={8} style={styles.iconButton} testID="open-search">
            <Ionicons name="search-outline" size={22} color={colors.text} />
          </AppPressable>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    backgroundColor: colors.card,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairline,
  },
  iconButton: {
    padding: 4,
    width: 32,
    alignItems: 'center',
  },
  topBarIconBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
  },
  titleWrap: {
    alignItems: 'center',
  },
  side: {
    flex: 1,
    flexDirection: 'row',
  },
  mark: {
    position: 'absolute',
    right: '100%',
    top: 0,
    marginRight: 6,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: TITLE_FONT_SIZE,
    // Pulled in to match fontSize exactly -- the browser/RN default
    // leading (~1.2-1.4x) would otherwise pad the text's own box well
    // past its visual cap height, throwing off alignment against the
    // mark next to it.
    lineHeight: TITLE_FONT_SIZE,
    letterSpacing: 0.8,
    // The browser adds the spacing after the last letter too.
    marginRight: -0.8,
  },
  subtitle: {
    color: colors.gold,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    letterSpacing: 1.5,
    marginRight: -1.5,
    marginTop: 1,
    textAlign: 'center',
  },
  rightGroup: {
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
});

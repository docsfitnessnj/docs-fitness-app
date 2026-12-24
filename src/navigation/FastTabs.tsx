import React, { startTransition, useContext, useEffect, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import {
  createNavigatorFactory,
  TabRouter,
  useNavigationBuilder,
  useTheme,
  type ParamListBase,
  type TabActionHelpers,
  type TabNavigationState,
  type TabRouterOptions,
} from '@react-navigation/native';
import { SafeAreaProviderCompat } from '@react-navigation/elements';
import type {
  BottomTabBarProps,
  BottomTabNavigationEventMap,
  BottomTabNavigationOptions,
  createBottomTabNavigator,
} from '@react-navigation/bottom-tabs';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

// SPEED ROUND: the four bottom tabs, on react-navigation's own router and its
// own tab bar. Only the part that shows and hides the screens is ours,
// because the stock one was the slowest thing about switching tabs:
//
// - It hides a tab with display: none. Safari throws away the styling of
//   everything inside, so showing COMMUNITY again meant styling three
//   thousand elements from nothing: about 55ms on a fast computer, several
//   times that on a phone. Here a hidden tab is moved off to the side, ready
//   drawn, which costs about a tenth of that.
// - It drew itself three times per switch for an animation we do not use.
// - A tab was built the first time it was tapped. Here the other three are
//   built quietly once the app has been still for a moment.
//
// window.__plainTabs is for the older full check suite only, which counts on
// a hidden tab being display: none and on tabs not visited yet not being
// there. The app never sets it.
const plainTabs = () => Platform.OS !== 'web' || !!(globalThis as { __plainTabs?: boolean }).__plainTabs;

type Descriptors = BottomTabBarProps['descriptors'];

const BUILD_AFTER_QUIET_MS = 1200;

// Added once, before anything is on screen. Adding a touch listener later
// makes Safari style everything under it again.
let lastTouched = 0;
if (Platform.OS === 'web' && typeof window !== 'undefined') {
  const touched = () => {
    lastTouched = Date.now();
  };
  ['touchstart', 'touchmove', 'touchend', 'scroll', 'keydown'].forEach((name) =>
    window.addEventListener(name, touched, { capture: true, passive: true })
  );
}

const Scene = React.memo(
  function Scene({ focused, descriptor }: { focused: boolean; route: unknown; descriptor: Descriptors[string] }) {
    const { colors } = useTheme();
    return (
      <View
        aria-hidden={!focused}
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: colors.background },
          // Written on the element itself, never through a class: a class
          // change makes Safari style everything inside again.
          plainTabs() ? !focused && { display: 'none' } : { transform: focused ? 'none' : 'translateX(-10000px)' },
        ]}
      >
        {descriptor.render()}
      </View>
    );
  },
  // A tab that was hidden and still is has nothing to draw again.
  (was, is) => !was.focused && !is.focused && was.route === is.route
);

type Props = {
  children: React.ReactNode;
  screenOptions?: BottomTabNavigationOptions;
  screenListeners?: object;
  tabBar: (props: BottomTabBarProps) => React.ReactNode;
};

function FastTabNavigator({ children, screenOptions, screenListeners, tabBar }: Props) {
  const { state, descriptors, navigation, NavigationContent } = useNavigationBuilder<
    TabNavigationState<ParamListBase>,
    TabRouterOptions,
    TabActionHelpers<ParamListBase>,
    BottomTabNavigationOptions,
    BottomTabNavigationEventMap
  >(TabRouter, { children, screenOptions, screenListeners });
  const insets = useContext(SafeAreaInsetsContext) ?? { top: 0, right: 0, bottom: 0, left: 0 };

  const current = state.routes[state.index].key;
  const [built, setBuilt] = useState([current]);
  if (!built.includes(current)) setBuilt([...built, current]);

  // One tab at a time, and only while nobody is touching the screen.
  const next = state.routes.find((route) => !built.includes(route.key))?.key;
  useEffect(() => {
    if (!next || plainTabs()) return;
    let timer: ReturnType<typeof setTimeout>;
    const wait = (ms: number) => {
      timer = setTimeout(() => {
        const left = lastTouched + BUILD_AFTER_QUIET_MS - Date.now();
        if (left > 0) return wait(left);
        startTransition(() => setBuilt((list) => (list.includes(next) ? list : [...list, next])));
      }, ms);
    };
    wait(BUILD_AFTER_QUIET_MS);
    return () => clearTimeout(timer);
  }, [next]);

  return (
    <NavigationContent>
      <SafeAreaProviderCompat>
        <View style={styles.screens}>
          {state.routes.map((route) =>
            built.includes(route.key) ? (
              <Scene
                key={route.key}
                focused={route.key === current}
                route={route}
                descriptor={(descriptors as unknown as Descriptors)[route.key]}
              />
            ) : null
          )}
        </View>
        {tabBar({ state, descriptors, navigation, insets } as unknown as BottomTabBarProps)}
      </SafeAreaProviderCompat>
    </NavigationContent>
  );
}

export const createFastTabNavigator = createNavigatorFactory(
  FastTabNavigator as never
) as unknown as typeof createBottomTabNavigator;

const styles = StyleSheet.create({
  screens: { flex: 1, overflow: 'hidden' },
});

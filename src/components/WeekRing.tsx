import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts } from '../theme';

const SIZE = 56;
const STROKE = 6;
const RADIUS = (SIZE - STROKE) / 2;
export const RING_FILL_MS = 600;

// How many of a scheduled week's days Doc has ticked off. A
// finished week is a solid green circle with a check. With `celebrate` the
// ring first fills to green, then the check pops in.
export function WeekRing({ ticked, total, celebrate, testID }: { ticked: number; total: number; celebrate: boolean; testID: string }) {
  const done = ticked === total;
  const pop = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!celebrate) {
      pop.setValue(0);
      return;
    }
    const anim = Animated.sequence([
      Animated.delay(RING_FILL_MS),
      Animated.timing(pop, { toValue: 1.18, duration: 200, easing: Easing.out(Easing.quad), useNativeDriver: false }),
      Animated.timing(pop, { toValue: 1, duration: 150, easing: Easing.inOut(Easing.quad), useNativeDriver: false }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [celebrate, pop]);

  return (
    <View
      style={styles.ring}
      accessibilityLabel={done ? 'Week done' : `${ticked} of ${total} days checked off`}
      testID={`${testID}-${done ? 'done' : `${ticked}-${total}`}`}
    >
      {Platform.OS === 'web' && (!done || celebrate) && <Arc progress={ticked / total} color={done ? colors.green : colors.gold} />}
      {!done && <Text style={styles.count}>{`${ticked}/${total}`}</Text>}
      {done && (
        <Animated.View style={[styles.disc, { transform: [{ scale: celebrate ? pop : 1 }] }]}>
          <Ionicons name="checkmark-sharp" size={36} color={colors.white} />
        </Animated.View>
      )}
    </View>
  );
}

// The arc grows on its own whenever the count changes.
function Arc({ progress, color }: { progress: number; color: string }) {
  const circle = { cx: SIZE / 2, cy: SIZE / 2, r: RADIUS, fill: 'none', strokeWidth: STROKE };
  return React.createElement(
    'svg',
    { width: SIZE, height: SIZE, 'aria-hidden': true, style: { position: 'absolute', top: 0, left: 0, transform: 'rotate(-90deg)' } },
    React.createElement('circle', { ...circle, key: 'track', stroke: colors.hairline }),
    React.createElement('circle', {
      ...circle,
      key: 'arc',
      pathLength: 100,
      strokeDasharray: '100 100',
      style: {
        stroke: color,
        strokeDashoffset: 100 - progress * 100,
        transition: `stroke-dashoffset ${RING_FILL_MS}ms ease-out, stroke ${RING_FILL_MS}ms ease-out`,
      },
    })
  );
}

const styles = StyleSheet.create({
  ring: {
    width: SIZE,
    height: SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  count: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 21,
    lineHeight: 24,
  },
  disc: {
    position: 'absolute',
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

import { RefObject, useEffect, useRef } from 'react';
import { Animated, Easing, Platform } from 'react-native';
import { useStable } from './afterPaint';

const SLIDE_MS = 250;
// How far a finger moves before a drag is called sideways or not.
const LOCK_DISTANCE = 6;
// How much of the screen a slow drag has to cross to change the week.
const FAR_ENOUGH = 1 / 3;
// Pixels per millisecond at the moment of letting go.
const FLICK_SPEED = 0.3;
const FLICK_DISTANCE = 20;
// Past either end the week only follows this much of the finger.
const WALL = 1 / 3;

type Drag = {
  x: number;
  y: number;
  sideways: boolean;
  // Where the slide was when the drag took hold of it, 0 to 1.
  from: number;
  width: number;
  samples: { x: number; t: number }[];
};

type Options = {
  // Where a drag can start. Its width is the width of one week.
  areaRef: RefObject<any>;
  week: number;
  // Called once a slide has come to rest on the other week.
  onLand: (week: number) => void;
  // Called when a drag takes hold, before anything moves.
  onDragStart: () => void;
};

// Two weeks side by side, slid with a finger or with `slideTo`. `position` is
// 0 on the first and 1 on the second, and only ever drives a transform, so
// nothing is drawn or laid out again while it moves.
export function useWeekSlide({ areaRef, week, onLand, onDragStart }: Options) {
  const position = useRef(new Animated.Value(week)).current;
  const at = useRef(week);
  // Where a slide is heading, or null while a finger has hold of it.
  const goingTo = useRef<number | null>(week);
  const drag = useRef<Drag | null>(null);

  const slideTo = useStable((to: number) => {
    if (goingTo.current === to) return;
    goingTo.current = to;
    Animated.timing(position, {
      toValue: to,
      duration: SLIDE_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    }).start(({ finished }) => {
      if (finished && to !== week) onLand(to);
    });
  });

  const start = useStable((e: TouchEvent) => {
    // A second finger lets go of the week.
    if (e.touches.length !== 1) return end();
    const { clientX: x, clientY: y } = e.touches[0];
    drag.current = { x, y, sideways: false, from: 0, width: 0, samples: [{ x, t: e.timeStamp }] };
  });

  const move = useStable((e: TouchEvent) => {
    const d = drag.current;
    if (!d || !e.touches.length) return;
    const { clientX: x, clientY: y } = e.touches[0];
    if (!d.sideways) {
      const dx = Math.abs(x - d.x);
      const dy = Math.abs(y - d.y);
      if (Math.max(dx, dy) < LOCK_DISTANCE) return;
      // Anything but a clearly sideways start is a scroll, to its very end.
      if (dx < dy * 1.5) {
        drag.current = null;
        return;
      }
      onDragStart();
      goingTo.current = null;
      position.stopAnimation();
      d.sideways = true;
      d.from = at.current;
      d.width = areaRef.current.clientWidth;
      d.x = x;
    }
    // Keeps the page from scrolling for the rest of a sideways drag.
    if (e.cancelable) e.preventDefault();
    d.samples = [...d.samples.filter((s) => e.timeStamp - s.t < 100), { x, t: e.timeStamp }];
    const raw = d.from - (x - d.x) / d.width;
    position.setValue(raw < 0 ? raw * WALL : raw > 1 ? 1 + (raw - 1) * WALL : raw);
  });

  const end = useStable((e?: TouchEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.sideways) return;
    const last = d.samples[d.samples.length - 1];
    const first = d.samples[0];
    // A finger that stopped before letting go is not a flick.
    const held = !e || e.timeStamp - last.t > 60;
    const speed = held || last.t === first.t ? 0 : (last.x - first.x) / (last.t - first.t);
    if (Math.abs(speed) > FLICK_SPEED && Math.abs(last.x - d.x) > FLICK_DISTANCE) slideTo(speed < 0 ? 1 : 0);
    else slideTo(Math.abs(at.current - week) > FAR_ENOUGH ? 1 - week : week);
  });

  // Attached once and left alone: adding or removing a touch listener makes
  // Safari style everything inside again. Not passive, so `move` can hold the
  // page still.
  useEffect(() => {
    const id = position.addListener(({ value }) => {
      at.current = value;
    });
    const area: HTMLElement | null = areaRef.current;
    if (Platform.OS !== 'web' || !area) return () => position.removeListener(id);
    const cancel = () => end();
    area.addEventListener('touchstart', start, { passive: true });
    area.addEventListener('touchmove', move, { passive: false });
    area.addEventListener('touchend', end);
    area.addEventListener('touchcancel', cancel);
    return () => {
      position.removeListener(id);
      position.stopAnimation();
      area.removeEventListener('touchstart', start);
      area.removeEventListener('touchmove', move);
      area.removeEventListener('touchend', end);
      area.removeEventListener('touchcancel', cancel);
    };
  }, [areaRef, position, start, move, end]);

  // `isSliding` lets the screen take a touch away from the day or class under
  // the finger, so it does not stay lit for the whole drag.
  const isSliding = useStable(() => !!drag.current?.sideways);
  return { position, slideTo, isSliding };
}

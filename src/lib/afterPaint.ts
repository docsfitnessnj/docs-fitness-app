import { startTransition, useEffect, useRef, useState } from 'react';

// SPEED ROUND. Runs `work` once the screen the member just asked for is
// actually on the glass, so nothing that can wait ever holds a tap up. The
// timer covers a page that is hidden, where animation frames never arrive.
export function afterPaint(work: () => void): () => void {
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    work();
  };
  const timer = setTimeout(run, 250);
  const frame = requestAnimationFrame(() => setTimeout(run, 0));
  return () => {
    done = true;
    clearTimeout(timer);
    cancelAnimationFrame(frame);
  };
}

// How many rows of a list to draw. A screenful comes with the tap, and the
// rest arrive a few at a time right after, below what the member can see.
export function useRowsToDraw(total: number, first: number, step = 10): number {
  const [count, setCount] = useState(first);
  useEffect(() => {
    if (count >= total) return;
    return afterPaint(() => startTransition(() => setCount(count + step)));
  }, [count, total, step]);
  return Math.min(count, total);
}

// A callback whose identity never changes but always runs the newest code, so
// a screen it is handed to is not drawn again just because its parent was.
export function useStable<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const latest = useRef(fn);
  latest.current = fn;
  return useRef((...args: A) => latest.current(...args)).current;
}

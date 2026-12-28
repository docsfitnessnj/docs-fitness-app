import { Platform } from 'react-native';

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

// Runs `work` once nobody has touched the screen for `quietMs`, so work that
// can wait never meets a tap. `capMs` is the longest it is ever put off.
export function whenQuiet(work: () => void, quietMs: number, capMs = Infinity): () => void {
  const asked = Date.now();
  let timer: ReturnType<typeof setTimeout>;
  const wait = (ms: number) => {
    timer = setTimeout(() => {
      const left = Math.min(lastTouched + quietMs, asked + capMs) - Date.now();
      if (left > 0) wait(left);
      else work();
    }, ms);
  };
  wait(quietMs);
  return () => clearTimeout(timer);
}

// Resolves the wait for rows further down a list: as soon as the member
// scrolls, or after `quietMs` without a touch, whichever is first.
export function whenScrolledOrQuiet(work: () => void, quietMs: number): () => void {
  let stop = () => {};
  const go = () => {
    stop();
    work();
  };
  const cancelWait = whenQuiet(go, quietMs);
  const web = Platform.OS === 'web';
  if (web) window.addEventListener('scroll', go, { capture: true, passive: true });
  stop = () => {
    cancelWait();
    if (web) window.removeEventListener('scroll', go, { capture: true });
  };
  return stop;
}

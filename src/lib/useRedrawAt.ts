import { useEffect, useReducer } from 'react';

// Draws the screen again once `time` arrives, so a class that starts while the
// app is open stops offering SIGN UP. The phone pauses timers while the app is
// in the background, so it looks again on every return to the front too.
export function useRedrawAt(time: number | undefined) {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (time === undefined) return;
    const check = () => {
      if (Date.now() >= time) redraw();
    };
    const timer = setTimeout(check, Math.max(0, time - Date.now()) + 50);
    if (typeof document === 'undefined') return () => clearTimeout(timer);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [time]);
}

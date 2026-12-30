// Spread onto a TextInput so a tap anywhere in it focuses it, and so opens the
// keyboard, on the first try. Safari usually does this by itself, but a real
// iPhone was seen ignoring taps in most of a large empty box. A finger that
// moved was scrolling, so it is left alone.
type Point = { clientX: number; clientY: number };
type TapEvent = { currentTarget: HTMLElement; touches: Point[]; changedTouches: Point[] };

let start: Point | null = null;

const focus = (e: { currentTarget: HTMLElement }) => {
  if (document.activeElement !== e.currentTarget) e.currentTarget.focus();
};

const handlers = {
  onTouchStart: (e: TapEvent) => {
    start = e.touches.length === 1 ? { clientX: e.touches[0].clientX, clientY: e.touches[0].clientY } : null;
  },
  onTouchEnd: (e: TapEvent) => {
    const end = e.changedTouches[0];
    if (start && end && Math.hypot(end.clientX - start.clientX, end.clientY - start.clientY) < 10) focus(e);
    start = null;
  },
  onClick: focus,
};

// Only the web build has DOM elements to focus.
export const focusOnTap = (typeof document === 'undefined' ? {} : handlers) as object;

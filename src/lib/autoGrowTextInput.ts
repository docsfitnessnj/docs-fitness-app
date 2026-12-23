// A comment/message box grows as text is typed by reading the real DOM
// textarea's own scrollHeight through react-native-web's onContentSizeChange
// callback. That works correctly while growing, but scrollHeight for a
// <textarea> is defined as at least the element's own currently applied
// height -- once the box has grown tall (a long comment, a paste, then a
// lot of deleting), the browser keeps reporting that same tall height back
// as scrollHeight forever, since the box's own stale height becomes the
// floor for the measurement. react-native-web only calls
// onContentSizeChange when the newly read height actually differs from the
// last one it saw, so once the reading is stuck at the tall value it can
// never detect that the content now needs less room, and the box never
// shrinks back down -- leaving a visible gap of empty space below the text.
//
// The standard fix for this, used by every auto-grow textarea on the web,
// is to force the box back to its true, content-only height before asking
// the browser how tall it actually needs to be: reset the real DOM
// element's own height to the minimum, read its now-honest scrollHeight,
// then apply the result straight to the DOM (so there is no visible flash
// before the next paint) and hand the same number to React state, so the
// next render's own controlled style already agrees with what is on
// screen. Call this from each composer's own onChangeText, after updating
// the text state.
export function syncAutoGrowHeight(
  nativeId: string,
  minHeight: number,
  maxHeight: number,
  setHeight: (height: number) => void
): void {
  if (typeof document === 'undefined') return;
  const el = document.getElementById(nativeId) as HTMLTextAreaElement | null;
  if (!el) return;
  // CHECKPOINT 8 TUNE UP 14, item 3: collapsing the box to measure it used
  // to resize the whole composer for an instant, so the scroll area above
  // grew, had its own scrollTop clamped by the browser, and never got that
  // offset back once the box was restored. That was the few pixel jump on
  // every keystroke. Holding the wrapper at its current height while
  // measuring keeps that resize inside the wrapper, so nothing outside the
  // box ever sees it.
  const wrapper = el.parentElement;
  const previousWrapperHeight = wrapper ? wrapper.style.height : '';
  if (wrapper) wrapper.style.height = `${wrapper.getBoundingClientRect().height}px`;
  el.style.height = `${minHeight}px`;
  // scrollHeight leaves out the box's own border, but its height includes it.
  const border = el.offsetHeight - el.clientHeight;
  const needed = Math.min(maxHeight, Math.max(minHeight, el.scrollHeight + border));
  el.style.height = `${needed}px`;
  if (wrapper) wrapper.style.height = previousWrapperHeight;
  setHeight(needed);
}

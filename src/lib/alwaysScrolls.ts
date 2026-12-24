import { Platform, StyleSheet } from 'react-native';

// iPhone only lets a finger drag a scroll area, and bounces it back, when
// there is something to scroll. A screen whose content fits has nothing, so
// it feels locked. Making the content one pixel taller than the space it sits
// in is enough for the phone's own drag and bounce, and too little to see.
//
// One rule for every up and down ScrollView and FlatList in the app, present
// and future. The class names are asked of react-native-web itself instead of
// written down, so they can never go stale. A scroll area that grows with its
// own content (a small list inside a card) has no fixed height for 100% to
// mean anything, so it is left alone.
//
// Touch screens only: with a mouse, the same pixel would leave a scroll bar on
// show for nothing.
//
// The signed out screens scroll the page itself (see webDocumentScroll.ts),
// which has its own copy of the same extra pixel.
export function injectAlwaysScrolls(): void {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  if (document.getElementById('docs-fitness-always-scrolls')) return;
  const toClassName = StyleSheet as unknown as (style: object) => [string, object | null];
  const { area } = StyleSheet.create({ area: { overflowX: 'hidden', overflowY: 'auto', WebkitOverflowScrolling: 'touch' } as object });
  const [classNames] = toClassName(area);
  const style = document.createElement('style');
  style.id = 'docs-fitness-always-scrolls';
  style.textContent = `@media (pointer: coarse) { .${classNames.trim().split(/\s+/).join('.')} > div:first-child { min-height: calc(100% + 1px); } }`;
  document.head.appendChild(style);
}

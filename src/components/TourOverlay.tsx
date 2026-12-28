import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { MeasurableNode, TourTargetKey, useTour } from '../context/TourContext';
import { navigateToTab } from '../lib/navigationRef';
import { useIsDesktop } from '../lib/responsive';
import { colors, fonts } from '../theme';

type Rect = { x: number; y: number; width: number; height: number };

// The tab-bar/wods-tab markers (App.tsx) reserve the right horizontal
// slice and the right total footprint (including the standalone-only
// home-indicator fill), but their own vertical box never lines up exactly
// with where react-navigation actually renders the real [role="tab"]
// buttons inside that footprint -- confirmed directly: in ordinary Safari
// the marker's box sits several pixels above and below the real tabs'
// own rendered top/bottom, so a spotlight padded around the marker alone
// lands visibly off the real tabs (too high, and overrunning the real
// viewport edge). Reading the real tab row's own rendered top/bottom
// directly is immune to that gap in both ordinary and standalone mode,
// since it's the real element's own position, never a synthetic proxy.
const measureRealTabRowBand = (): { top: number; bottom: number } | null => {
  if (typeof document === 'undefined') return null;
  const tabs = document.querySelectorAll('[role="tab"]');
  if (tabs.length === 0) return null;
  let top = Infinity;
  let bottom = -Infinity;
  tabs.forEach((el) => {
    const r = (el as HTMLElement).getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return;
    top = Math.min(top, r.top);
    bottom = Math.max(bottom, r.bottom);
  });
  if (!Number.isFinite(top) || !Number.isFinite(bottom)) return null;
  return { top, bottom };
};

// Cropped from the real app at phone size, with the thing to tap ringed in
// gold. If the post bar is redesigned, its picture has to be taken again.
const LOG_AND_POST = {
  source: require('../../assets/tour/log-and-post.png'),
  ratio: 900 / 407,
  label: 'The Log it Post it bar with a posted workout under it',
};
const PICTURE_GAP = 14;
// Smaller than this it stops being readable, so a very short screen goes
// without rather than covering what the stop points at.
const MIN_PICTURE_HEIGHT = 80;

type Stop = {
  key: TourTargetKey;
  // A second ring, on the tab button this room is opened from.
  alsoRing?: TourTargetKey;
  tab: string;
  title: string;
  body: string;
  // Opens with a membership, so members without one are told so.
  members?: boolean;
  radius: number;
};

const UNLOCKS = 'Unlocks with a membership.';

const TOUR_STOPS: Stop[] = [
  {
    key: 'tab-bar',
    tab: 'Community',
    title: 'THE FOUR ROOMS',
    body: "The app has four rooms, right down here: Community, Your Workouts, Doc's COWS and The Deck. Here's a quick walk through each one.",
    radius: 16,
  },
  {
    key: 'composer-bar',
    alsoRing: 'community-tab',
    tab: 'Community',
    title: 'COMMUNITY',
    body: 'This is where the crew lives. Tap LOG IT. POST IT. to share your workouts, PRs and wins, and cheer everyone else on.',
    radius: 18,
  },
  {
    key: 'date-strip',
    alsoRing: 'wods-tab',
    tab: 'DocsWods',
    title: 'YOUR WORKOUTS',
    body: "Your week of Doc's workouts lives here. Tap a day to see the workout, the video breakdown, and how the crew did. A new week drops every Sunday at 6 PM ET.",
    members: true,
    radius: 16,
  },
  {
    key: 'cows-tab',
    tab: 'DocsCows',
    title: "DOC'S COWS",
    body: "Doc's Challenge of the Week. Take on the COW, post your score, and see where you land on the leaderboard.",
    members: true,
    radius: 14,
  },
  {
    key: 'deck-tab',
    tab: 'Deck',
    title: 'THE DECK',
    body: "Doc's Digital Deck of WODs. 54 workouts, one bell, about 30 minutes each. Tap THE DECK, then shuffle for a random card or browse them all. Finish a card to collect it.",
    members: true,
    radius: 14,
  },
];
const isTabKey = (key: TourTargetKey) => key === 'tab-bar' || key.endsWith('-tab');

const SPOTLIGHT_PADDING = 10;
// How far a tab's ring stays from the edge of the screen, and its corners.
const TAB_RING_EDGE = 5;
const TAB_RING_RADIUS = 14;
const CARD_GAP = 16;
const CARD_MARGIN = 16;
const SCREEN_EDGE_MARGIN = 20;
const NAV_BUTTON_WIDTH = 88;
const NAV_BUTTON_HEIGHT = 41;
// On phone the card naturally fills the screen width minus its margins —
// on desktop's much wider main column, capping it keeps it sized like a
// tip card instead of stretching into a banner, and lets it hug the
// target horizontally instead of spanning the whole column.
const MAX_CARD_WIDTH = 420;
const MAX_CARD_WIDTH_DESKTOP = 460;
// The spotlight's glow (box-shadow blur, "0 0 22px 5px") reaches well past
// its own hard edge — pad the above/below placement math by more than that
// blur radius so the card's edge never visually touches the glow.
const GLOW_BLEED = 30;
const TRANSITION_MS = 400;

export function TourOverlay() {
  const tour = useTour();
  const isDesktop = useIsDesktop();
  const { width: winWidth, height: winHeight } = useWindowDimensions();
  // The stop's own ring, then its second one if it has one. Kept with the stop
  // they were measured for, so one stop is never drawn with another's rings.
  const [measured, setMeasured] = useState<{ key: TourTargetKey; rects: Rect[] } | null>(null);
  const [rootSize, setRootSize] = useState<{ width: number; height: number } | null>(null);
  const [mounted, setMounted] = useState(false);
  const [textHeight, setTextHeight] = useState(100);
  const overlayOpacity = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  const rootRef = useRef<View>(null);

  // tour.stops is already filtered down to the anchors this run found, so a
  // skipped stop gets no dot, no number and no place in this list.
  const STOPS = tour.stops
    .map((key) => TOUR_STOPS.find((s) => s.key === key))
    .filter((s): s is Stop => s !== undefined);
  const stop = STOPS[tour.stepIndex];
  const picture = stop?.key === 'composer-bar' ? LOG_AND_POST : null;

  useEffect(() => {
    if (tour.active) {
      setMounted(true);
      Animated.timing(overlayOpacity, { toValue: 1, duration: 220, useNativeDriver: true }).start();
    } else if (mounted) {
      Animated.timing(overlayOpacity, { toValue: 0, duration: 300, useNativeDriver: true }).start(() => setMounted(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tour.active]);

  useEffect(() => {
    if (!tour.active) return undefined;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 1100, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [tour.active, pulse]);

  // Each stop opens the tab it is about, and the tour ends back on Community.
  const stopTab = tour.active ? stop?.tab ?? null : null;
  const openedTab = useRef<string | null>(null);
  useEffect(() => {
    const tab = stopTab ?? (openedTab.current ? 'Community' : null);
    if (tab && tab !== openedTab.current) navigateToTab(tab);
    openedTab.current = stopTab;
  }, [stopTab]);

  useEffect(() => {
    // The root only exists once `mounted` has flipped true and this
    // component has actually rendered the ref'd view — without this guard,
    // the very first run (the same tick `tour.active` turns true, one
    // render before `mounted` catches up) finds rootRef.current still
    // null, bails out, and — since none of this effect's other deps
    // change once mounted does — never gets another chance to measure.
    if (!tour.active || !mounted || !stop) return undefined;
    // Round 27: never carry a previous stop's spotlight into the next one
    // while the new stop's own first measurement is still pending -- the
    // structural fix for the real-device bug where a stop with no anchor
    // (now impossible by construction, see TourContext's own skip
    // filtering) left the PRIOR stop's stale rect on screen under the
    // wrong card. Clearing here means every stop genuinely starts from
    // nothing until it has its own real measurement.
    setMeasured(null);
    let cancelled = false;
    let frameId: number | null = null;
    let lastMeasured: Rect[] | null = null;
    let attempt = 0;
    // Generous — the fonts.ready wait below already absorbs most of the
    // real settling time, so this budget only needs to cover ordinary
    // layout/paint jitter.
    const MAX_ATTEMPTS = 40;
    const MAX_WAIT_FRAMES = 600;
    let waited = 0;
    let scrolledIntoView = false;

    const ringKeys = [stop.key, ...(stop.alsoRing ? [stop.alsoRing] : [])];

    const measureOnce = (onDone: (next: Rect[] | null) => void) => {
      const root: MeasurableNode | null = rootRef.current;
      const main = tour.getTargetNode(stop.key);
      if (!root || !main) {
        onDone(null);
        return;
      }
      const nodes = ringKeys
        .map((key) => ({ key, node: tour.getTargetNode(key) }))
        .filter((n): n is { key: TourTargetKey; node: MeasurableNode } => n.node !== null);
      const found: Rect[] = [];
      // Both measurements are window-relative, but the rings and card are
      // positioned inside this overlay's own root, which on desktop's
      // centered column does not start at the window's left edge. Taking the
      // root's own place away lands the ring on the real element.
      root.measureInWindow((rx, ry) => {
        nodes.forEach(({ key, node }, i) =>
          node.measureInWindow((x, y, width, height) => {
            if (cancelled) return;
            // Tab markers: their own x and width, but the real tab row's top
            // and height (see measureRealTabRowBand).
            const band = isTabKey(key) ? measureRealTabRowBand() : null;
            found[i] = band
              ? { x: x - rx, y: band.top - ry, width, height: band.bottom - band.top }
              : { x: x - rx, y: y - ry, width, height };
            if (Object.keys(found).length === nodes.length) onDone(found);
          })
        );
      });
    };

    const sameRects = (a: Rect[], b: Rect[] | null) => JSON.stringify(a) === JSON.stringify(b);

    const tick = () => {
      if (cancelled) return;
      measureOnce((all) => {
        if (cancelled) return;
        const next = all?.[0] ?? null;
        // Its tab is still opening. Hidden tabs sit off to the side, so a
        // place outside the screen is not where it will end up.
        const middle = next ? next.x + next.width / 2 : -1;
        if (!all || !next || next.width === 0 || middle < 0 || middle > winWidth) {
          waited += 1;
          if (waited < MAX_WAIT_FRAMES) frameId = requestAnimationFrame(tick);
          return;
        }
        if (!scrolledIntoView) {
          // Lower down than the screen shows, or in a tab somebody scrolled.
          // Does nothing for the tab bar, which never scrolls.
          scrolledIntoView = true;
          const scrollable = tour.getTargetNode(stop.key) as unknown as { scrollIntoView?: (opts?: unknown) => void };
          if (typeof scrollable?.scrollIntoView === 'function') {
            // The post bar goes near the top, so its picture fits underneath
            // even on a small phone with a class card above it.
            const nearTop = stop.key === 'composer-bar';
            if (nearTop) (scrollable as unknown as HTMLElement).style.scrollMarginTop = '24px';
            scrollable.scrollIntoView({ block: nearTop ? 'start' : 'center', inline: 'nearest', behavior: 'instant' });
            frameId = requestAnimationFrame(tick);
            return;
          }
        }
        attempt += 1;
        const settled = next.height > 0 && sameRects(all, lastMeasured);
        if (settled) {
          setMeasured({ key: stop.key, rects: all });
          return;
        }
        lastMeasured = all;
        if (attempt >= MAX_ATTEMPTS) {
          // Never got two frames in a row to agree (rare) — still show the
          // last real reading instead of leaving the ring undrawn forever.
          setMeasured({ key: stop.key, rects: all });
          return;
        }
        frameId = requestAnimationFrame(tick);
      });
    };

    // On a true first fire, stop 1's row can still be mid web-font swap
    // (Barlow Condensed/Public Sans loading in) when this effect's very
    // first frame would otherwise run — a fallback-font render can settle
    // into a stable-but-shorter row height that two-consecutive-frame
    // agreement alone can't tell apart from the real, final layout, then
    // jump taller once the real font swaps in (see the bug report this
    // rebuild landed in — the previous fix only handled "still moving," not
    // "moved again after a font swap"). Waiting for the browser's own
    // document.fonts.ready before measuring at all — capped so a font load
    // failure can never hang the tour — targets that root cause directly
    // instead of polling harder for it.
    let startedMeasuring = false;
    const beginMeasuring = () => {
      if (cancelled || startedMeasuring) return;
      startedMeasuring = true;
      frameId = requestAnimationFrame(tick);
    };
    if (typeof document !== 'undefined' && 'fonts' in document) {
      Promise.race([
        (document as unknown as { fonts: { ready: Promise<unknown> } }).fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]).then(beginMeasuring, beginMeasuring);
    } else {
      beginMeasuring();
    }

    return () => {
      cancelled = true;
      if (frameId !== null) cancelAnimationFrame(frameId);
    };
  }, [tour.active, mounted, tour.stepIndex, stop?.key, winWidth, winHeight]);

  if (!mounted) return null;

  // The root (this overlay) is sized to whatever it's nested inside: the full
  // window on phone, but only the main column on desktop. Everything below
  // stays inside the root's own measured size, not the window's.
  const containerWidth = rootSize?.width ?? winWidth;
  const containerHeight = rootSize?.height ?? winHeight;
  // Tabs sit against the edges of the screen and each other, so their rings
  // hug them and stop just short of the edge, where all of it can be seen.
  const rects = stop && measured?.key === stop.key ? measured.rects : null;
  const rings = (rects ?? []).map((r, i): Rect => {
    const isTab = isTabKey(i === 0 ? stop.key : stop.alsoRing!);
    const padding = isTab ? 0 : isDesktop ? SPOTLIGHT_PADDING + 2 : SPOTLIGHT_PADDING;
    const edge = isTab ? TAB_RING_EDGE : 0;
    const left = Math.max(r.x - padding, edge);
    const top = Math.max(r.y - padding, 0);
    return {
      x: left,
      y: top,
      width: Math.min(r.x + r.width + padding, containerWidth - edge) - left,
      height: Math.min(r.y + r.height + padding, containerHeight - edge) - top,
    };
  });
  // The dark behind the tour, with a hole for each ring.
  const holes = rings.map((r, i) => {
    const q = Math.min(i === 0 ? stop.radius : TAB_RING_RADIUS, r.height / 2);
    return `M${r.x + q} ${r.y}h${r.width - 2 * q}a${q} ${q} 0 0 1 ${q} ${q}v${r.height - 2 * q}a${q} ${q} 0 0 1 ${-q} ${q}h${2 * q - r.width}a${q} ${q} 0 0 1 ${-q} ${-q}v${2 * q - r.height}a${q} ${q} 0 0 1 ${q} ${-q}z`;
  });

  let content: React.ReactNode = null;
  if (rects && rings.length > 0) {
    const [rect] = rects;
    const { y: spotTop, height: spotHeight } = rings[0];
    const maxCardWidth = isDesktop ? MAX_CARD_WIDTH_DESKTOP : MAX_CARD_WIDTH;
    const cardWidth = Math.min(containerWidth - CARD_MARGIN * 2, maxCardWidth);
    const pad = isDesktop ? 24 : 18;
    const wordsHeight = pad * 2 + textHeight + NAV_BUTTON_HEIGHT;
    const targetCenterX = rect.x + rect.width / 2;
    const cardLeft = Math.min(
      Math.max(targetCenterX - cardWidth / 2, CARD_MARGIN),
      containerWidth - CARD_MARGIN - cardWidth
    );

    // GLOW_BLEED keeps the card clear of the spotlight's own blur, not just
    // its hard edge — without it the card can read as touching or covering
    // the target even though their boxes technically don't overlap.
    // The second ring is always on the tab bar, so the card stops above it.
    const floor = rings[1] ? rings[1].y - GLOW_BLEED + SCREEN_EDGE_MARGIN : containerHeight;
    const roomBelow = floor - (spotTop + spotHeight + GLOW_BLEED);
    // The card goes where its words fit, below if it can. Its picture takes
    // the room left there, or moves the card above when only that side has
    // enough for one.
    const pictureHeightIn = (room: number) =>
      picture
        ? Math.min(room - CARD_GAP - SCREEN_EDGE_MARGIN - wordsHeight - PICTURE_GAP, (cardWidth - pad * 2) / picture.ratio)
        : 0;
    const above = pictureHeightIn(spotTop - GLOW_BLEED);
    const below = pictureHeightIn(roomBelow);
    const placeAbove =
      roomBelow < wordsHeight + CARD_GAP + SCREEN_EDGE_MARGIN ||
      (below < MIN_PICTURE_HEIGHT && above >= MIN_PICTURE_HEIGHT);
    const pictureHeight = placeAbove ? above : below;
    const showPicture = picture !== null && pictureHeight >= MIN_PICTURE_HEIGHT;
    // Above, the card hangs from its own bottom edge, so it clears the ring
    // whatever its height is, stopping short of the top of the screen.
    const cardTop = placeAbove ? spotTop - GLOW_BLEED - CARD_GAP : spotTop + spotHeight + GLOW_BLEED + CARD_GAP;
    const cardShift = placeAbove ? `translateY(max(-100%, ${SCREEN_EDGE_MARGIN - cardTop}px))` : 'translateY(0%)';

    const isLast = tour.stepIndex === STOPS.length - 1;

    content = (
      <>
        {rings.map((ring, i) => {
          const radius = i === 0 ? stop.radius : TAB_RING_RADIUS;
          return (
            <View
              key={i}
              pointerEvents="none"
              testID={i === 0 ? 'tour-spotlight' : 'tour-spotlight-tab'}
              style={{ position: 'absolute', left: ring.x, top: ring.y, width: ring.width, height: ring.height }}
            >
              <View
                style={
                  [
                    StyleSheet.absoluteFill,
                    { borderRadius: radius, boxShadow: `0 0 0 3px ${colors.goldBright}, 0 0 22px 5px rgba(255,213,32,0.55)` },
                  ] as any
                }
              />
              <Animated.View
                pointerEvents="none"
                style={[
                  StyleSheet.absoluteFill,
                  {
                    borderRadius: radius,
                    borderWidth: 2,
                    borderColor: colors.goldBright,
                    transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.045] }) }],
                    opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }),
                  },
                ]}
              />
            </View>
          );
        })}

        <View
          style={
            [
              styles.card,
              isDesktop && styles.cardDesktop,
              {
                top: cardTop,
                left: cardLeft,
                width: cardWidth,
                transform: cardShift,
                transitionProperty: 'top, left, width, transform',
                transitionDuration: `${TRANSITION_MS}ms`,
                transitionTimingFunction: 'ease',
              },
            ] as any
          }
          testID="tour-card"
        >
          <View onLayout={(e) => setTextHeight(e.nativeEvent.layout.height)}>
            <View style={styles.topRow}>
              <Text style={styles.stepLabel}>
                {tour.stepIndex + 1} OF {STOPS.length}
              </Text>
              <Pressable onPress={tour.skip} hitSlop={8} testID="tour-skip">
                <Text style={styles.skipText}>SKIP</Text>
              </Pressable>
            </View>

            <Text style={[styles.title, isDesktop && styles.titleDesktop]}>{stop.title}</Text>
            <Text style={[styles.body, isDesktop && styles.bodyDesktop]}>
              {tour.locked && stop.members ? `${stop.body} ${UNLOCKS}` : stop.body}
            </Text>
          </View>

          {showPicture && (
            <Image
              key={picture.label}
              source={picture.source}
              style={[styles.picture, { height: pictureHeight, width: pictureHeight * picture.ratio }]}
              accessibilityLabel={picture.label}
              testID="tour-picture"
            />
          )}

          <View style={styles.bottomRow}>
            <View style={styles.backSlot}>
              {tour.stepIndex > 0 && (
                <Pressable style={[styles.navButton, styles.navButtonOutline]} onPress={tour.back} testID="tour-back">
                  <Text style={styles.navButtonTextOutline}>BACK</Text>
                </Pressable>
              )}
            </View>

            <View style={styles.dotsRow} testID="tour-dots">
              {STOPS.map((s, i) => (
                <View key={s.key} style={[styles.dot, i === tour.stepIndex && styles.dotActive]} />
              ))}
            </View>

            <Pressable style={[styles.navButton, styles.navButtonSolid]} onPress={tour.next} testID="tour-next">
              <Text style={styles.navButtonTextSolid}>{isLast ? 'DONE' : 'NEXT'}</Text>
            </Pressable>
          </View>
        </View>
      </>
    );
  }

  return (
    <Animated.View
      ref={rootRef}
      style={[styles.root, { opacity: overlayOpacity }]}
      pointerEvents={tour.active ? 'auto' : 'none'}
      onLayout={(e) => setRootSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
      testID="tour-overlay"
    >
      {/* Loads the picture up front, so it does not pop in late on its stop. */}
      <View style={styles.preload} pointerEvents="none" aria-hidden>
        <Image source={LOG_AND_POST.source} style={styles.preloadImage} />
      </View>
      <View
        pointerEvents="none"
        style={
          {
            position: 'absolute',
            left: 0,
            top: 0,
            width: containerWidth,
            height: containerHeight,
            backgroundColor: 'rgba(0,0,0,0.78)',
            clipPath: `path(evenodd, "M0 0H${containerWidth}V${containerHeight}H0z${holes.join('')}")`,
          } as any
        }
      />
      {content}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    zIndex: 9999,
  },
  card: {
    position: 'absolute',
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 18,
    boxShadow: '0 12px 32px rgba(0,0,0,0.28)',
  } as any,
  cardDesktop: {
    borderRadius: 18,
    padding: 24,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  stepLabel: {
    color: colors.gold,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 1.5,
  },
  skipText: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    letterSpacing: 1.5,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 26,
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  titleDesktop: {
    fontSize: 30,
  },
  body: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 18,
  },
  bodyDesktop: {
    fontSize: 16,
    lineHeight: 23,
  },
  preload: {
    position: 'absolute',
    opacity: 0,
  },
  preloadImage: {
    width: 1,
    height: 1,
  },
  picture: {
    alignSelf: 'center',
    borderRadius: 10,
    marginBottom: PICTURE_GAP,
    boxShadow: `0 0 0 1px ${colors.hairline}`,
  } as any,
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backSlot: {
    width: NAV_BUTTON_WIDTH,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.hairline,
  },
  dotActive: {
    backgroundColor: colors.gold,
  },
  navButton: {
    width: NAV_BUTTON_WIDTH,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navButtonOutline: {
    borderWidth: 1.5,
    borderColor: colors.green,
    backgroundColor: 'transparent',
  },
  navButtonSolid: {
    backgroundColor: colors.green,
  },
  navButtonTextOutline: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 1,
  },
  navButtonTextSolid: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 1,
  },
});

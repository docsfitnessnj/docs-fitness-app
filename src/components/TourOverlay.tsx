import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { MeasurableNode, TourTargetKey, useTour } from '../context/TourContext';
import { openMemberships } from '../lib/membershipsModal';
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
// gold like the pictures in the Add To Home Screen guide. If one of these
// screens is redesigned, its picture has to be taken again.
type Picture = { source: number; ratio: number; label: string };
const PICTURES = {
  week: { source: require('../../assets/tour/week.png'), ratio: 900 / 459, label: 'The week on the Your Workouts tab with a day picked and its workout under it' },
  logAndPost: { source: require('../../assets/tour/log-and-post.png'), ratio: 900 / 407, label: 'The Log it Post it bar with a posted workout under it' },
  yourWorkouts: { source: require('../../assets/tour/your-workouts.png'), ratio: 900 / 459, label: 'The Your Workouts tab with this week locked' },
};
const PICTURE_GAP = 14;
// Smaller than this it stops being readable, so a very short screen goes
// without rather than covering what the stop points at.
const MIN_PICTURE_HEIGHT = 80;

const TABS_STOP: Stop = {
  key: 'tabs',
  title: 'YOUR FOUR TABS',
  body: "COMMUNITY is where the crew posts and talks, and YOUR WORKOUTS is this week's plan. DOC'S COWS is the Challenge of the Week and leaderboard, and THE DECK is the Deck of WODs.",
  radius: 20,
};

type Stop = {
  key: TourTargetKey;
  title: string;
  body: React.ReactNode;
  // 'circle' hugs a round element (the story ring); a number is a fixed
  // corner radius for rectangular targets.
  radius: number | 'circle';
};

// Full access members: word for word, the original 4-stop tour.
const FULL_STOPS: Stop[] = [
  {
    key: 'story-ring',
    title: "DOC'S DAILY STORY",
    body: 'Tap the gold ring any day for a quick video from Doc. New ring, new story.',
    radius: 'circle',
  },
  {
    key: 'date-strip',
    title: 'YOUR WEEK LIVES HERE',
    body: "Tap any day to see that day's workout and how the crew did.",
    radius: 16,
  },
  {
    key: 'composer-bar',
    title: 'LOG IT. POST IT.',
    body: 'Every win posted here gets celebrated. PRs, first workouts, all of it. This community board runs on your wins.',
    radius: 18,
  },
  TABS_STOP,
  {
    key: 'tab-bar',
    title: 'THE FOUR ROOMS',
    body: (
      <>
        {"Community, Your Workouts, Doc's COWS + Leaderboard and The Deck "}
        <Text style={{ color: colors.playingCardRed }}>♦</Text>
        <Text style={{ color: colors.text }}>♠</Text>
        <Text style={{ color: colors.playingCardRed }}>♥</Text>
        <Text style={{ color: colors.text }}>♣</Text>
        {'. Go explore.'}
      </>
    ),
    radius: 20,
  },
];

// Round 27: booking tier and online free members (anyone without
// fullContentAccess) get this variant instead -- pointed at what's
// actually theirs (booking, posting), never at COWs/Deck/stories/the full
// WOD week, which stay locked exactly as before. ACCESS ROUND: Dockside no
// longer has any free weekly WOD at all, so the wods-tab stop's own copy
// now points at the real, locked reality rather than a taste of it.
//
// Round 28: dropped the 4th stop ("THE COMMUNITY", the posts feed) by
// owner decision -- its spirit folded into this composer stop's own
// body copy instead. Stops 1 and 2 are untouched.
const LIMITED_STOPS: Stop[] = [
  {
    key: 'date-strip',
    title: 'YOUR WEEK LIVES HERE',
    body: "Tap any day to see which workout the crew is doing.",
    radius: 16,
  },
  {
    key: 'wods-tab',
    title: "DOC'S WODS",
    body: 'Every workout lives here, locked until you join the crew.',
    radius: 16,
  },
  TABS_STOP,
  {
    key: 'composer-bar',
    title: 'LOG IT. POST IT.',
    body: "Did one of Doc's workouts? Post it. This crew celebrates every win and shows up for each other.",
    radius: 18,
  },
];

// Members who only book classes: no workout they cannot open, just their
// classes and what joining adds. The last stop is the full tour's own.
const BOOKING_STOPS: Stop[] = [
  {
    key: 'todays-classes',
    title: 'YOUR CLASSES',
    body: "Tap SIGN UP to grab a spot in today's class.",
    radius: 20,
  },
  {
    key: 'full-schedule',
    title: 'BOOK ANY DAY',
    body: 'See every class this week and next, and book ahead.',
    radius: 16,
  },
  {
    key: 'join-crew',
    title: 'WANT MORE THAN CLASSES?',
    body: "Join the crew for Doc's weekly workouts, the Deck of WODs, COWs and the whole community.",
    radius: 16,
  },
  FULL_STOPS[FULL_STOPS.length - 1],
];
const STOPS_BY_VARIANT = { full: FULL_STOPS, limited: LIMITED_STOPS, booking: BOOKING_STOPS };

const SPOTLIGHT_PADDING = 10;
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
const CSS_TRANSITION = `left ${TRANSITION_MS}ms ease, top ${TRANSITION_MS}ms ease, width ${TRANSITION_MS}ms ease, height ${TRANSITION_MS}ms ease`;
const CSS_RADIUS_TRANSITION = `border-radius ${TRANSITION_MS}ms ease`;

export function TourOverlay() {
  const tour = useTour();
  const isDesktop = useIsDesktop();
  const { width: winWidth, height: winHeight } = useWindowDimensions();
  const [rect, setRect] = useState<Rect | null>(null);
  const [rootSize, setRootSize] = useState<{ width: number; height: number } | null>(null);
  const [mounted, setMounted] = useState(false);
  const [textHeight, setTextHeight] = useState(100);
  const overlayOpacity = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  const rootRef = useRef<View>(null);

  // tour.stops is already skip-filtered to only the anchors this run found
  // actually present (see TourContext.buildStops) -- mapping it onto the
  // variant's own content array (never the other way around) is what
  // makes a skipped stop simply not exist here: it was never in
  // tour.stops to begin with, so it never gets a dot, a number, or a
  // position in this array.
  const variantStops = STOPS_BY_VARIANT[tour.variant];
  const STOPS = tour.stops
    .map((key) => variantStops.find((s) => s.key === key))
    .filter((s): s is Stop => s !== undefined);
  const stop = STOPS[tour.stepIndex];

  const picture: Picture | null =
    stop?.key === 'date-strip'
      ? PICTURES.week
      : stop?.key === 'composer-bar'
        ? PICTURES.logAndPost
        : stop?.key === 'wods-tab'
          ? PICTURES.yourWorkouts
          : null;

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

  // Each stop shows on the tab its target lives on. The tab bar stops stay on
  // whichever tab is open, and the tour ends back on Community.
  const stopTab = !tour.active ? null : stop?.key === 'date-strip' ? 'DocsWods' : stop?.key === 'story-ring' || stop?.key === 'composer-bar' ? 'Community' : null;
  const movedTab = useRef(false);
  useEffect(() => {
    if (stopTab === 'DocsWods') {
      movedTab.current = true;
      navigateToTab('DocsWods');
    } else if (movedTab.current && (stopTab === 'Community' || !tour.active)) {
      movedTab.current = false;
      navigateToTab('Community');
    }
  }, [stopTab, tour.active]);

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
    setRect(null);
    let cancelled = false;
    let frameId: number | null = null;
    let lastMeasured: Rect | null = null;
    let attempt = 0;
    // Generous — the fonts.ready wait below already absorbs most of the
    // real settling time, so this budget only needs to cover ordinary
    // layout/paint jitter.
    const MAX_ATTEMPTS = 40;
    const MAX_WAIT_FRAMES = 600;
    let waited = 0;
    let scrolledIntoView = false;

    const measureNode = (node: MeasurableNode, rx: number, ry: number, onDone: (rect: Rect) => void) => {
      node.measureInWindow((x, y, width, height) => {
        if (cancelled) return;
        onDone({ x: x - rx, y: y - ry, width, height });
      });
    };

    const measureOnce = (onDone: (next: Rect | null) => void) => {
      const node = tour.getTargetNode(stop.key);
      const root: MeasurableNode | null = rootRef.current;
      if (!node || !root || typeof node.measureInWindow !== 'function' || typeof root.measureInWindow !== 'function') {
        onDone(null);
        return;
      }
      // Both measurements are window-relative, but the spotlight/card are
      // positioned absolute *within this overlay's own root* — which on
      // desktop's centered, narrower main column doesn't start at the
      // window's left edge. Measuring the root too and subtracting its
      // offset converts the target into root-relative coordinates, so the
      // ring lands on the real element instead of drifting by however far
      // the root itself is inset from the window (a no-op on phone, where
      // the root already fills the window).
      root.measureInWindow((rx, ry) => {
        if (cancelled) return;
        measureNode(node, rx, ry, (rect) => {
          if (cancelled) return;
          // tab-bar/wods-tab: keep the marker's own x/width (the real
          // horizontal slice is already correct) but replace y/height with
          // the real tab row's own rendered band -- see
          // measureRealTabRowBand's own comment for why the marker's box
          // alone is never trustworthy here.
          let finalRect = rect;
          if (stop.key === 'tab-bar' || stop.key === 'tabs' || stop.key === 'wods-tab') {
            const band = measureRealTabRowBand();
            if (band) {
              finalRect = { ...rect, y: band.top - ry, height: band.bottom - band.top };
            }
          }
          onDone(finalRect);
        });
      });
    };

    const sameRect = (a: Rect | null, b: Rect | null) =>
      !!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

    const tick = () => {
      if (cancelled) return;
      measureOnce((next) => {
        if (cancelled) return;
        // Its tab is still opening. Hidden tabs sit off to the side, so a
        // place outside the screen is not where it will end up.
        const middle = next ? next.x + next.width / 2 : -1;
        if (!next || next.width === 0 || middle < 0 || middle > winWidth) {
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
            const nearTop = stop.key === 'composer-bar' || stop.key === 'todays-classes';
            if (nearTop) (scrollable as unknown as HTMLElement).style.scrollMarginTop = '24px';
            scrollable.scrollIntoView({ block: nearTop ? 'start' : 'center', inline: 'nearest', behavior: 'instant' });
            frameId = requestAnimationFrame(tick);
            return;
          }
        }
        attempt += 1;
        const settled = next.height > 0 && sameRect(next, lastMeasured);
        if (settled) {
          setRect(next);
          return;
        }
        lastMeasured = next;
        if (attempt >= MAX_ATTEMPTS) {
          // Never got two frames in a row to agree (rare) — still show the
          // last real reading instead of leaving the ring undrawn forever.
          setRect(next);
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

  let content: React.ReactNode = null;
  if (rect) {
    const spotPadding = isDesktop ? SPOTLIGHT_PADDING + 2 : SPOTLIGHT_PADDING;
    const spotLeft = rect.x - spotPadding;
    const spotTop = rect.y - spotPadding;
    const spotWidth = rect.width + spotPadding * 2;
    const fullSpotHeight = rect.height + spotPadding * 2;
    const radius = stop.radius === 'circle' ? Math.min(spotWidth, fullSpotHeight) / 2 : stop.radius;

    // The root (this overlay) is sized to whatever it's nested inside —
    // the full window on phone, but only the main content column on
    // desktop, which is narrower than the window and doesn't start at its
    // left edge. Clamping the card to the root's own measured size (not
    // the window's) keeps it from spilling past the column into the
    // sidebar, or being sized for a width it doesn't actually have.
    const containerWidth = rootSize?.width ?? winWidth;
    const containerHeight = rootSize?.height ?? winHeight;
    const maxCardWidth = isDesktop ? MAX_CARD_WIDTH_DESKTOP : MAX_CARD_WIDTH;
    const cardWidth = Math.min(containerWidth - CARD_MARGIN * 2, maxCardWidth);
    const pad = isDesktop ? 24 : 18;
    const wordsHeight = pad * 2 + textHeight + NAV_BUTTON_HEIGHT;
    // A day with three classes can be taller than a small phone has room for
    // with the card under it. The ring then stops where the card needs to
    // start, still around the first classes.
    const spotHeight =
      stop.key === 'todays-classes'
        ? Math.min(
            fullSpotHeight,
            containerHeight - spotTop - GLOW_BLEED - CARD_GAP - SCREEN_EDGE_MARGIN - wordsHeight
          )
        : fullSpotHeight;
    const targetCenterX = rect.x + rect.width / 2;
    const cardLeft = Math.min(
      Math.max(targetCenterX - cardWidth / 2, CARD_MARGIN),
      containerWidth - CARD_MARGIN - cardWidth
    );

    // GLOW_BLEED keeps the card clear of the spotlight's own blur, not just
    // its hard edge — without it the card can read as touching or covering
    // the target even though their boxes technically don't overlap.
    const roomBelow = containerHeight - (spotTop + spotHeight + GLOW_BLEED);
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
        <View
          pointerEvents="none"
          testID="tour-spotlight"
          style={
            {
              position: 'absolute',
              left: spotLeft,
              top: spotTop,
              width: spotWidth,
              height: spotHeight,
              transitionProperty: 'left, top, width, height',
              transitionDuration: `${TRANSITION_MS}ms`,
              transitionTimingFunction: 'ease',
            } as any
          }
        >
          <View
            style={
              [
                StyleSheet.absoluteFill,
                {
                  borderRadius: radius,
                  boxShadow: `0 0 0 3px ${colors.goldBright}, 0 0 22px 5px rgba(255,213,32,0.55), 0 0 0 9999px rgba(0,0,0,0.78)`,
                  transitionProperty: 'border-radius',
                  transitionDuration: `${TRANSITION_MS}ms`,
                  transitionTimingFunction: 'ease',
                },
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

        {/* The ringed button works, like it does without the tour. It ends the
            tour, so nothing covers the screen it opens. */}
        {stop.key === 'join-crew' && (
          <Pressable
            style={{ position: 'absolute', left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
            onPress={() => {
              tour.skip();
              openMemberships('unlock');
            }}
            accessibilityLabel="Join the crew"
            testID="tour-join-crew"
          />
        )}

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
            <Text style={[styles.body, isDesktop && styles.bodyDesktop]}>{stop.body}</Text>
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
      {/* Loads every picture up front, so none pops in late on its stop. */}
      <View style={styles.preload} pointerEvents="none" aria-hidden>
        {Object.values(PICTURES).map((p) => (
          <Image key={p.label} source={p.source} style={styles.preloadImage} />
        ))}
      </View>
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

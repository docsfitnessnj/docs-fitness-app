// COW THUMBNAIL ROUND: the numbers and the measurement/collision logic the
// WOD thumbnail (WorkoutVideoBreakdown.tsx) and the COW thumbnail
// (ChallengeVideoCover.tsx) must now share exactly, so the two can never
// silently drift apart -- the play button, the WATCH THE BREAKDOWN tag, the
// name overlay's own fitting mechanism, and the badge's collision math are
// all defined once, here, and read by both components. Each component keeps
// its own JSX/colors/gradient -- only the shared NUMBERS and the shared
// MECHANISM live in this one file.
import { Platform } from 'react-native';

// Item 1c: unify the two play buttons to one size, then make BOTH ~20%
// bigger -- the WOD's own pre-existing 70px circle / 26px icon is the base
// this is scaled from (70 * 1.2 = 84, 26 * 1.2 = 31.2, rounded).
export const PLAY_CIRCLE_SIZE = 84;
export const PLAY_CIRCLE_RADIUS = PLAY_CIRCLE_SIZE / 2;
export const PLAY_ICON_SIZE = 31;

// Item 1d: the WATCH THE BREAKDOWN tag -- the WOD's own pre-existing exact
// size/font/padding, now shared verbatim by both thumbnails. The bottom
// inset itself is NOT the WOD's old 12px value -- confirmed directly, by
// measuring the real built app, that the bigger, now-shared 84px play
// circle (item 1c) sits close enough to dead center that its own bottom
// edge genuinely overlapped the tag's old top edge by under a pixel, on
// BOTH thumbnails, at real phone cover widths (~172-174px tall). Moving
// the tag down to a 4px inset (instead of shrinking or off-centering the
// play circle, which the brief's own "centered"/"same size on both"
// wording rules out) clears the circle with a real, measured 7-8px margin
// on both covers -- the smallest change that actually fixes the overlap,
// applied identically to both thumbnails since this constant is shared.
export const TAG_LEFT_INSET = 12;
export const TAG_BOTTOM_INSET = 4;
export const TAG_BORDER_RADIUS = 10;
export const TAG_PADDING_H = 13;
export const TAG_PADDING_V = 8;
export const TAG_FONT_SIZE = 14;
export const TAG_LETTER_SPACING = 1;

// Item 1a: the big top-left name overlay -- the WOD's own pre-existing
// measured-shrink-to-fit mechanism (never wraps, never ellipsis-truncates),
// now shared verbatim. NAME_TOP_INSET is NOT the WOD's old 14px value --
// confirmed directly, by measuring the real built app, that a SHORT title
// (rendered at the full 31px/37px-tall max font size) genuinely overlapped
// the bigger, now-shared 84px play circle's own top edge by ~5-6px on both
// thumbnails, the same "the circle grew and stayed centered, so it now
// reaches further into its neighbors' own space" cause as the tag's
// bottom-side fix above, just on the opposite edge. A real long title
// never has this problem (it shrinks to 11px/13px tall, see
// [cow-thumbnail/long-title-no-overlap]) -- only a short one, at the
// mechanism's own max font size, reaches far enough down to matter.
// Moving the name up to a 4px inset (matching TAG_BOTTOM_INSET's own new
// value, for the same reason) clears the circle with a real, measured
// 3-4px margin on both covers.
export const NAME_SIDE_INSET = 16;
export const NAME_TOP_INSET = 4;
export const NAME_MAX_FONT_RATIO = 0.1;
export const NAME_MIN_FONT_SIZE = 11;
export const NAME_LETTER_SPACING = 0.5;

// Item 2c/2d: the bottom-right circle-badge logo. BADGE_SIZE_RATIO is a
// *preferred* starting point only -- the real rendered size is governed by
// computeBadgeSize() below, which clears the tag (by real measured width)
// and the play circle (by a real point-to-rectangle distance check, not a
// flat vertical-half-of-the-cover budget) before ever reaching this ratio.
// Measured directly against the real built app, both before and after this
// round, at phone width (390px viewport, ~306-310px cover width): the OLD
// badge (the pre-existing WOD badge, ratio 0.27 under the old, far more
// conservative "clear the circle's whole horizontal band" rule) rendered at
// ~30px. At that same real cover width, this ratio's own preferred value
// (~61-62px) lands comfortably clear of both the tag's own real measured
// width and the circle-clearance ceiling (confirmed ~89px at this exact
// width, so 0.42 -- an earlier, rejected value -- was being clamped DOWN to
// that ceiling rather than reaching its own preferred size), giving a real,
// measured ~2x the old badge, "about double," rather than the ~3x an
// unclamped 0.42 actually produced.
export const BADGE_SIZE_RATIO = 0.2;
export const BADGE_CORNER_MARGIN = 12;
export const BADGE_MIN_SIZE = 26;
export const BADGE_COLLISION_GAP = 10;

let measureCtx: CanvasRenderingContext2D | null | undefined;
// Web-only -- lazily created once and reused for every measurement either
// thumbnail ever performs, never recreated per render.
export function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (Platform.OS !== 'web') return null;
  if (measureCtx !== undefined) return measureCtx;
  const canvas = document.createElement('canvas');
  measureCtx = canvas.getContext('2d');
  return measureCtx;
}

export function measureTrackedWidth(ctx: CanvasRenderingContext2D, text: string, fontPx: number, family: string, letterSpacing: number): number {
  ctx.font = `${fontPx}px ${family}`;
  if (!text.length) return 0;
  let width = 0;
  for (const ch of text) width += ctx.measureText(ch).width + letterSpacing;
  return width - letterSpacing;
}

// Shrinks from `startSize` down to `minSize`, one pixel at a time, until
// `text` -- tracked at `letterSpacing` -- measures at or under `maxWidth`
// against the real, currently-loaded font. The "measure, don't guess"
// principle shareCardRender.ts's own fitFontSize already established,
// adapted to a real rendered component instead of an exported canvas image.
export function fitTextWidth(ctx: CanvasRenderingContext2D, text: string, family: string, startSize: number, minSize: number, maxWidth: number, letterSpacing: number): number {
  let size = Math.max(Math.round(startSize), minSize);
  while (size > minSize) {
    if (measureTrackedWidth(ctx, text, size, family, letterSpacing) <= maxWidth) break;
    size -= 1;
  }
  return size;
}

// Measuring against a not-yet-loaded web font falls back to a generic
// system font's own (different) metrics -- waiting for the browser's own
// document.fonts.ready before measuring, capped so a font-load failure can
// never hang this, is the same technique TourOverlay.tsx's own measurement
// effect already established. Both thumbnails call this with their own
// `measure` closure; the returned function is the effect's own cleanup.
export function whenFontsReady(measure: () => void): () => void {
  let cancelled = false;
  const run = () => {
    if (!cancelled) measure();
  };
  if (typeof document !== 'undefined' && 'fonts' in document) {
    Promise.race([
      (document as unknown as { fonts: { ready: Promise<unknown> } }).fonts.ready,
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]).then(run, run);
  } else {
    run();
  }
  return () => {
    cancelled = true;
  };
}

// The badge is the one element allowed to shrink below its own preferred
// size -- "the badge scales down before anything else moves." Computed
// against the tag's own REAL measured width (via onLayout) and the play
// circle's own real, now-shared geometry, via a genuine point-to-rectangle
// distance check: the closest point of the badge's bottom-right box to the
// play circle's own center, clamped to the box's own bounds on each axis
// (the standard closest-point-on-rect-to-point algorithm) -- not the old
// "must clear the circle's full horizontal band across the whole cover"
// rule, which measured a flat vertical half of the cover's own height
// regardless of how far right the badge actually sits, and silently capped
// every badge at roughly the same tiny size no matter how big the preferred
// ratio was set to.
export function computeBadgeSize(params: {
  coverWidth: number;
  coverHeight: number;
  tagLeftInset: number;
  tagWidth: number;
  cornerMargin: number;
  collisionGap: number;
  preferredRatio: number;
  minSize: number;
  playCircleRadius: number;
}): number {
  const { coverWidth, coverHeight, tagLeftInset, tagWidth, cornerMargin, collisionGap, preferredRatio, minSize, playCircleRadius } = params;
  if (!coverWidth) return 0;
  const preferred = coverWidth * preferredRatio;
  const tagRightEdge = tagLeftInset + tagWidth;
  const widthBudget = coverWidth - cornerMargin - tagRightEdge - collisionGap;
  let size = Math.min(preferred, widthBudget > 0 ? widthBudget : minSize);

  const cx = coverWidth / 2;
  const cy = coverHeight / 2;
  const clearsPlayCircle = (s: number): boolean => {
    const left = coverWidth - cornerMargin - s;
    const right = coverWidth - cornerMargin;
    const top = coverHeight - cornerMargin - s;
    const bottom = coverHeight - cornerMargin;
    const clampedX = Math.min(Math.max(cx, left), right);
    const clampedY = Math.min(Math.max(cy, top), bottom);
    const dx = cx - clampedX;
    const dy = cy - clampedY;
    return Math.sqrt(dx * dx + dy * dy) >= playCircleRadius + collisionGap;
  };
  while (size > minSize && !clearsPlayCircle(size)) {
    size -= 1;
  }
  return Math.max(minSize, size);
}

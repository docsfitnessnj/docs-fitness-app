import { Image as RNImage } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { BADGE_MAP, BadgeId } from '../data/badges';
import { HORIZON_LINES, HORIZON_STROKE, HORIZON_SUN } from '../components/icons/horizonGlyph';
import { DeckCardData, isRedSuit } from '../data/deckCards';
import { colors, fonts } from '../theme';
import { HUNDRED_DOWN_TARGET } from '../context/BadgeContext';

// Round 33 polish: THE COMPLETION SHARE CARD's renderer, rebuilt to match
// the owner's seven committed reference renders pixel-for-pixel (see
// design-references/ at the repo root -- never shipped in the app bundle).
// Every constant below (ink-band positions, gaps, font sizes, colors) was
// measured directly off those PNGs (Python/PIL row-band + pixel-color
// scans), then cross-checked against the written "exact spec" prose in the
// round's own brief -- the two agreed almost exactly everywhere except the
// deck card's own aspect ratio (the written spec implied it shared the
// standard card's 4:5 canvas; the real exported deck references are a true
// 5:7 playing-card ratio, confirmed on both samples) and the written
// "flexible stretch zone between the date and the No. line" (empirically,
// both a 1-line-title standard sample and a 2-line-title deck sample
// produce the EXACT SAME date-to-No. gap, 26px -- meaning a plain,
// uniform, top-down additive layout using identical gap constants for both
// variants already reproduces both references exactly, with no special
// flex-grow case needed at all; see AGENTS.md for the full writeup). Where
// the images and the prose disagreed, the images were treated as
// authoritative, per this round's own explicit instruction.
export const CARD_WIDTH = 1080;
// The heights of the whole images, app footer included.
export const CARD_HEIGHT = 1584;
export const DECK_CARD_HEIGHT = 1837;
// The playing card itself, a true 5:7, above its footer.
const DECK_FACE_HEIGHT = 1512;

const FOOTER_LOGO = require('../../assets/brand/badge-black-384.png');
const KETTLEWAVE_SOURCE = require('../../assets/brand/kettlewave-green.png');
// The real committed ink's own color (confirmed directly against the PNG's
// own pixel data: solid #076652 everywhere alpha > 0, and the source PNG's
// own ink fills its canvas edge-to-edge with zero internal padding -- also
// confirmed directly) -- the one case that never needs a recolor pass.
const KETTLEWAVE_NATIVE_HEX = colors.green;

export type StandardColorwayId = 'augusta-green' | 'bright-yellow' | 'black' | 'green-yellow-wave' | 'black-yellow-wave';

export type StandardColorway = {
  id: StandardColorwayId;
  background: string;
  wave: string; // hex the kettlewave mark is mechanically recolored to for this colorway
  border: string;
  eyebrow: string;
  name: string; // workout title color
  date: string;
  no: string; // "WORKOUT No. X" color
  barTrack: string;
  barFill: string;
  road: string; // "N OF 100 · ROAD TO HUNDRED DOWN" color
};

// THE FIVE COLORWAYS, exact hexes measured off the five committed
// reference PNGs (design-references/reference-card-{a..e}-*.png) and
// cross-confirmed against the brief's own color table. Order here is also
// draw/display order wherever all five are shown together (this round's
// own screenshot sweep) -- which one a given completion gets is
// colorwayForKey() below, not this array's own order.
export const STANDARD_COLORWAYS: StandardColorway[] = [
  {
    id: 'augusta-green',
    background: colors.green, // #076652
    wave: colors.white,
    border: colors.gold, // #E5B80B
    eyebrow: colors.gold,
    name: colors.white,
    date: '#BFD6CF',
    no: colors.goldBright, // #FFD520
    barTrack: colors.greenDeep, // #054C3D
    barFill: colors.gold,
    road: '#BFD6CF',
  },
  {
    id: 'bright-yellow',
    background: colors.goldBright, // #FFD520
    wave: KETTLEWAVE_NATIVE_HEX, // #076652
    border: colors.greenDeep, // #054C3D
    eyebrow: colors.green,
    name: colors.text, // #12211C
    date: '#6B5E00',
    no: colors.greenDeep,
    barTrack: '#E3BC0E',
    barFill: colors.greenDeep,
    road: '#6B5E00',
  },
  {
    id: 'black',
    background: '#0B0B0B',
    wave: colors.white,
    border: colors.gold,
    eyebrow: colors.gold,
    name: colors.white,
    date: '#9a9a93',
    no: colors.goldBright,
    barTrack: '#2a2a28',
    barFill: colors.gold,
    road: '#9a9a93',
  },
  {
    // Same as augusta-green but border + wave + eyebrow go bright gold.
    id: 'green-yellow-wave',
    background: colors.green,
    wave: colors.goldBright,
    border: colors.goldBright,
    eyebrow: colors.goldBright,
    name: colors.white,
    date: '#BFD6CF',
    no: colors.goldBright,
    barTrack: colors.greenDeep,
    barFill: colors.gold,
    road: '#BFD6CF',
  },
  {
    // Same as black but border + wave + bar fill go bright gold (one more
    // override than green-yellow-wave gets -- per spec, verbatim).
    id: 'black-yellow-wave',
    background: '#0B0B0B',
    wave: colors.goldBright,
    border: colors.goldBright,
    eyebrow: colors.gold,
    name: colors.white,
    date: '#9a9a93',
    no: colors.goldBright,
    barTrack: '#2a2a28',
    barFill: colors.goldBright,
    road: '#9a9a93',
  },
];

// CHECKPOINT 7 TUNE UP 1, item 4 (owner decision, final -- supersedes
// Round 33's own "randomized per completion" design): a completed
// workout's own card must keep ONE color forever, not a fresh one every
// time it's opened. The real bug this replaces lived in
// CompletionCardPreview.tsx: a plain `useRef(pickRandomColorway())`
// reruns its own initializer on every real mount, and the MY COMPLETED
// WORKOUTS detail panel fully unmounts (its own `if (!source) return
// null` guard) every time it closes -- so reopening the SAME completion
// genuinely rolled the dice again. The fix is deterministic, not just
// cached: the colorway is derived from a plain string hash of something
// FIXED about the real completion -- its own `day_key` for a WOD
// (wod_completions' own primary key, propagated unchanged from
// toggleCompleted()'s own trigger-site `dayKey` all the way through to
// MyWorkoutsScreen.tsx's own panel-source `dayKey` field, confirmed
// directly rather than assumed, so the key is byte-identical whichever of
// the two call sites computes it), or its own deck-card id for a Deck
// card (DECK_CARDS' own `id`, deck_completions' own primary key the
// identical way) -- never a per-render Math.random() call. A COW score
// has no completion-card mechanism of any kind to fix (confirmed
// directly: Round 36 already removed the one trigger that used to exist
// for it, and nothing in this app has ever opened one for a COW score
// since). A Deck card's own ink was already fully deterministic before
// this round (drawDeckCard() derives it from the card's own fixed
// suit/joker via deckInkColor(), never from this function at all) -- this
// fix only changes real behavior for the standard (WOD) card's own
// background colorway, the one place randomness ever lived.
//
// Test-only override: `window.__shareCardForceColorwayIndex` -- the same
// "force what the real mechanism would produce" technique
// scripts/verify-standalone-safe-area.js already uses throughout
// (window.__tourTestForceMissing, forceVisualViewportShrink) -- still
// wins over the real key-derived choice, unchanged, so the suite's own
// five-colorway sweep can still force each one deterministically by
// index. Real app code never reads or writes this override.
function hashKeyToIndex(key: string, mod: number): number {
  // A plain, deterministic string hash (djb2-style) -- the exact same
  // value in, same index out, every time, on every real device, with no
  // crypto/async step needed for a choice this low-stakes.
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (Math.imul(hash, 31) + key.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % mod;
}

export function colorwayForKey(key: string): StandardColorway {
  if (typeof window !== 'undefined') {
    const forced = (window as unknown as { __shareCardForceColorwayIndex?: number }).__shareCardForceColorwayIndex;
    if (typeof forced === 'number' && STANDARD_COLORWAYS[forced]) return STANDARD_COLORWAYS[forced];
  }
  return STANDARD_COLORWAYS[hashKeyToIndex(key, STANDARD_COLORWAYS.length)];
}

// "Fri · Dec 5 · '26" -- weekday abbr, month abbr + day, two-digit year
// with a leading apostrophe. Deliberately its own formatter (every other
// date format in this app is either longer or has no year at all) so a
// future change to those doesn't silently reformat the share card too.
const WEEKDAY_ABBR = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function formatShareCardDate(date: Date): string {
  const weekday = WEEKDAY_ABBR[date.getDay()];
  const month = MONTH_ABBR[date.getMonth()];
  const day = date.getDate();
  const year = String(date.getFullYear()).slice(-2);
  return `${weekday} · ${month} ${day} · '${year}`;
}

// Resolves a `require(...)`'d image to a real URI. This feature is web-only
// (a real DOM <canvas>, document.getElementById -- no native rendering path
// exists for it), and on web the Metro web bundler's asset registry already
// hands `require(...)` back as a plain {uri, width, height} object directly
// -- confirmed by reading the built bundle's own asset-registry entry for
// this exact file. Read `.uri` straight off that shape first; only fall
// back to RNImage.resolveAssetSource() for the numeric-asset-id shape native
// platforms use, which this web-only file should never actually see. This
// is the fix for a real production bug caught directly (not guessed) in the
// round that first built this feature: calling RNImage.resolveAssetSource()
// unconditionally threw `o.default.resolveAssetSource is not a function` in
// the real production bundle (tree-shaken away in this chunk), silently
// stalling the card's own async draw forever behind an uncaught promise
// rejection.
function resolveUri(source: unknown): string {
  if (typeof source === 'string') return source;
  if (source && typeof source === 'object' && 'uri' in source) {
    return (source as { uri: string }).uri;
  }
  const resolved = RNImage.resolveAssetSource(source as number);
  return resolved.uri;
}

export function loadImage(uri: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Couldn't load image: ${uri}`));
    img.src = uri;
  });
}

// Mechanically recolors the real committed kettlewave ink -- never
// redrawn -- by compositing a solid fill with `source-in`, which only
// paints where the source image's own alpha is already nonzero. The
// source PNG's shape (and only its shape) survives; the color is
// whatever this call asks for. Cached per hex so five colorways opening
// in a row (e.g. this round's own screenshot sweep) only ever decode and
// tint the source image once per distinct color.
const tintCache = new Map<string, Promise<HTMLCanvasElement>>();
function getTintedKettlewave(hex: string): Promise<HTMLCanvasElement> {
  const cached = tintCache.get(hex);
  if (cached) return cached;
  const promise = (async () => {
    const img = await loadImage(resolveUri(KETTLEWAVE_SOURCE));
    const off = document.createElement('canvas');
    off.width = img.naturalWidth;
    off.height = img.naturalHeight;
    const ctx = off.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    if (hex.toLowerCase() !== KETTLEWAVE_NATIVE_HEX.toLowerCase()) {
      ctx.globalCompositeOperation = 'source-in';
      ctx.fillStyle = hex;
      ctx.fillRect(0, 0, off.width, off.height);
    }
    return off;
  })();
  tintCache.set(hex, promise);
  return promise;
}

// ---------------------------------------------------------------------
// Ink-top-anchored text drawing. Every Y position used by this file is
// measured from the reference PNGs as the TOP of a glyph's visible ink
// (cap-height, since every font used here -- Bebas Neue, Barlow Condensed
// -- is set in all-caps with no descenders in practice). Canvas has no
// native "position by ink top" mode, so this helper measures the real,
// currently-set font's own actualBoundingBoxAscent (the live distance from
// baseline to the top of THIS string's own ink, for whatever font actually
// loaded) and computes the baseline from it -- immune to font-metric
// differences between fonts/fallbacks, unlike a hardcoded baseline offset.
// ---------------------------------------------------------------------
function measureAscent(ctx: CanvasRenderingContext2D, text: string): number {
  const m = ctx.measureText(text || 'M');
  // Some engines report 0 for an empty/space-only string's bounding box;
  // fall back to the font's own nominal ascent so a blank line still
  // advances the cursor sensibly instead of collapsing to zero height.
  return m.actualBoundingBoxAscent || m.fontBoundingBoxAscent || 0;
}

// Draws `text` centered horizontally at `centerX`, with its own ink-top at
// `inkTopY`, returns the Y of the ink's own bottom edge (for chaining the
// next element's own margin off of).
// How wide spaced out text comes out, in the font that is set.
export function spacedWidth(ctx: CanvasRenderingContext2D, text: string, letterSpacing: number): number {
  return [...text].reduce((sum, ch) => sum + ctx.measureText(ch).width + letterSpacing, -letterSpacing);
}

export function drawCenteredInkTop(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  inkTopY: number,
  font: string,
  color: string,
  letterSpacing = 0
): number {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textBaseline = 'alphabetic';
  const ascent = measureAscent(ctx, text);
  const baselineY = inkTopY + ascent;
  if (letterSpacing === 0) {
    ctx.textAlign = 'center';
    ctx.fillText(text, centerX, baselineY);
    ctx.textAlign = 'left';
  } else {
    // Canvas text has no native letter-spacing -- measured and drawn
    // character by character, centered as a whole block, so condensed-caps
    // eyebrows/footers read with the same deliberate tracking the rest of
    // the app's Barlow Condensed labels use.
    let totalWidth = 0;
    for (const ch of text) totalWidth += ctx.measureText(ch).width + letterSpacing;
    totalWidth -= letterSpacing;
    let x = centerX - totalWidth / 2;
    ctx.textAlign = 'left';
    for (const ch of text) {
      ctx.fillText(ch, x, baselineY);
      x += ctx.measureText(ch).width + letterSpacing;
    }
  }
  return baselineY;
}

// Shrinks the font size until `text` fits within `maxWidth` -- a defensive
// fallback only, for a single "word" too wide to wrap (see wrapTitle()
// below); never engaged by any real workout/deck-card title in this app's
// own content today (checked directly).
function fitFontSize(ctx: CanvasRenderingContext2D, text: string, family: string, startSize: number, minSize: number, maxWidth: number): number {
  let size = startSize;
  while (size > minSize) {
    ctx.font = `${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 2;
  }
  return size;
}

// Greedy word-wrap to AT MOST 2 lines, matching the real reference images
// (both committed deck samples, "PRACTICE MAKES PROGRESS" and "SAMPLE
// HEARTS CARD", wrap their own titles onto exactly two lines rather than
// shrinking to fit one -- confirmed directly by measuring the reference
// PNGs' own ink bands). If the first word alone is already too wide (an
// edge case with no real content example today), it's placed on its own
// line rather than split mid-word; fitFontSize() is the final line of
// defense against an unreasonably long single token.
function wrapTitle(ctx: CanvasRenderingContext2D, text: string, family: string, fontSize: number, maxWidth: number): string[] {
  ctx.font = `${fontSize}px ${family}`;
  if (ctx.measureText(text).width <= maxWidth) return [text];
  const words = text.split(' ');
  let line1 = '';
  let i = 0;
  for (; i < words.length; i++) {
    const candidate = line1 ? `${line1} ${words[i]}` : words[i];
    if (line1 && ctx.measureText(candidate).width > maxWidth) break;
    line1 = candidate;
  }
  const line2 = words.slice(i).join(' ');
  if (!line2) return [line1];
  return [line1, line2];
}

// The whole text on one line, or on two of about the same length, at the
// largest size that fits. Never cut off.
function fitTwoLines(ctx: CanvasRenderingContext2D, text: string, family: string, startSize: number, maxWidth: number) {
  const words = text.split(' ');
  for (let fontSize = startSize; ; fontSize -= 1) {
    ctx.font = `${fontSize}px ${family}`;
    const width = (s: string) => ctx.measureText(s).width;
    if (width(text) <= maxWidth || words.length < 2) return { lines: [text], fontSize };
    const splits = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')]);
    const widest = (pair: string[]) => Math.max(width(pair[0]), width(pair[1]));
    const lines = splits.reduce((best, pair) => (widest(pair) < widest(best) ? pair : best));
    if (widest(lines) <= maxWidth || fontSize <= 12) return { lines, fontSize };
  }
}

export type LifetimeProgress = {
  // The member's lifetime completed-workout count AFTER this completion --
  // the same number HUNDRED_DOWN_TARGET/the badge compares against, so the
  // card and the Trophy Case can never disagree.
  workoutNumber: number;
};

export type StandardCardPayload = {
  variant: 'standard';
  colorway: StandardColorway;
  title: string;
  date: Date;
} & LifetimeProgress;

export type DeckCardPayload = {
  variant: 'deck';
  card: DeckCardData;
  date: Date;
  // The member's completed-deck-card count (non-Joker cards only -- see
  // AGENTS.md: "Out of 52, not 54, the Jokers are a hidden bonus").
  deckCardNumber: number;
} & LifetimeProgress;

export type BadgeCardPayload = {
  variant: 'badge';
  badgeId: BadgeId;
  memberName: string;
  line: string;
  legacyMilestone: number;
  cowChampCount?: number;
  date: Date;
};

export type ShareCardPayload = StandardCardPayload | DeckCardPayload | BadgeCardPayload;

// ---------------------------------------------------------------------
// Shared layout constants -- every one of these was measured directly off
// the committed reference PNGs (design-references/) via row-band pixel
// scans, cross-checked against the round's own written "multiply by 3.6"
// spec (which matched almost everywhere; see this file's own top comment
// for the two places the images won out). They are IDENTICAL between the
// standard and deck card -- confirmed directly: every single gap measured
// off the deck references (a 2-line-title case) matches its standard-card
// counterpart (a 1-line-title case) within 1px, which is what makes a
// single, uniform, top-down additive layout correct for both variants with
// no special-cased "flex" branch anywhere in this file.
// ---------------------------------------------------------------------
const BORDER_WIDTH = 7;
const CONTENT_INSET = 93; // card edge to content edge, padding(86) + border(7)
const CONTENT_WIDTH = CARD_WIDTH - CONTENT_INSET * 2; // 894 -- matches the measured progress-bar width exactly

const EYEBROW_INK_TOP = 121;
const GAP_EYEBROW_WAVE = 71;
const WAVE_HEIGHT = 332;
const GAP_WAVE_TITLE = 67;
const TITLE_FONT_SIZE = 158;
const TITLE_LINE_ADVANCE = 148; // ink-top of line 2 minus ink-top of line 1, measured directly off a wrapped deck reference
const GAP_TITLE_DATE = 60; // from the LAST title line's own ink bottom
const GAP_DATE_NO = 26; // "the No. line" -- WORKOUT No. X on the standard card, CARD X OF 52 on the deck card
const GAP_NO_BAR = 67;
const BAR_HEIGHT = 18;
const GAP_BAR_ROAD = 35;

const EYEBROW_FONT = 40;
const EYEBROW_LETTER_SPACING = 8; // 0.2em of 40px
const DATE_FONT = 40;
const DATE_LETTER_SPACING = 6.4; // 0.16em of 40px
const NO_FONT = 108;
const ROAD_FONT = 36;
const ROAD_LETTER_SPACING = 5; // 0.14em of 36px

// Converts a plain "#rrggbb" hex to "rgba(r,g,b,alpha)" -- used to derive
// the Joker cards' own translucent progress-bar track color from their ink
// (the same shape the five standard colorways already hand-pick per
// background, e.g. 'rgba(7,102,82,0.16)' for the green track), rather than
// hardcoding two more literal rgba strings that could drift from the ink
// constants above if either one ever changes.
function hexToRgba(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawProgressBar(ctx: CanvasRenderingContext2D, topY: number, fraction: number, track: string, fill: string, width: number = CONTENT_WIDTH): number {
  const left = (CARD_WIDTH - width) / 2;
  const pct = Math.max(0, Math.min(1, fraction));
  ctx.fillStyle = track;
  roundRect(ctx, left, topY, width, BAR_HEIGHT, BAR_HEIGHT / 2);
  ctx.fill();
  ctx.fillStyle = fill;
  roundRect(ctx, left, topY, Math.max(BAR_HEIGHT, width * pct), BAR_HEIGHT, BAR_HEIGHT / 2);
  ctx.fill();
  return topY + BAR_HEIGHT;
}

// The "No." line: "WORKOUT No. X" on a standard card, "CARD X OF 52" on a
// deck card -- both pass their own already-formatted text in. Past 100,
// restyled to the same type scale as this line itself (per spec: "the
// counter shows the raw number... restyled to the same type scale as the
// WORKOUT No. line") plus a small outlined HUNDRED DOWN mark beside/below
// it, instead of the progress bar.
function drawNoAndProgress(
  ctx: CanvasRenderingContext2D,
  noText: string,
  workoutNumber: number,
  topY: number,
  centerX: number,
  noColor: string,
  accent: string,
  track: string,
  fill: string,
  roadColor: string,
  roadPrefix: string,
  barWidth: number = CONTENT_WIDTH,
  roadFontSize: number = ROAD_FONT
): number {
  const y = drawCenteredInkTop(ctx, noText, centerX, topY, `${NO_FONT}px ${fonts.headline}`, noColor);
  const cleared = workoutNumber >= HUNDRED_DOWN_TARGET;
  if (!cleared) {
    const barY = y + GAP_NO_BAR;
    const barBottom = drawProgressBar(ctx, barY, workoutNumber / HUNDRED_DOWN_TARGET, track, fill, barWidth);
    const roadText = `${roadPrefix}${workoutNumber} OF ${HUNDRED_DOWN_TARGET} · ROAD TO HUNDRED DOWN`;
    // roadFontSize defaults to ROAD_FONT (36), in which case this ratio
    // resolves to exactly ROAD_LETTER_SPACING (5) -- a standard card's own
    // road line is byte-for-byte unchanged. A Joker's own shrunk size
    // keeps the same proportional (em-based) tracking instead of the flat
    // standard-card px value looking comparatively loose at a smaller size.
    const roadLetterSpacing = roadFontSize * (ROAD_LETTER_SPACING / ROAD_FONT);
    return drawCenteredInkTop(ctx, roadText, centerX, barBottom + GAP_BAR_ROAD, `${roadFontSize}px ${fonts.labelSemiBold}`, roadColor, roadLetterSpacing);
  }
  // Cleared: a small outlined HUNDRED DOWN pill sits where the bar would
  // have been, same vertical rhythm (GAP_NO_BAR then GAP_BAR_ROAD-ish
  // spacing before whatever follows).
  const pillTop = y + GAP_NO_BAR;
  const pillH = 48;
  const pillW = 260;
  const pillX = centerX - pillW / 2;
  ctx.save();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  roundRect(ctx, pillX, pillTop, pillW, pillH, pillH / 2);
  ctx.stroke();
  ctx.restore();
  drawCenteredInkTop(ctx, 'HUNDRED DOWN', centerX, pillTop + 15, `${ROAD_FONT}px ${fonts.labelBold}`, accent, ROAD_LETTER_SPACING);
  return pillTop + pillH;
}

// The bottom of every image the app makes to share: the round badge in white,
// then centered lines. `drawAppFooter` is the only place it is drawn.
export type FooterLine = { text: string; size: number; spacing: number; color: string; semiBold?: boolean };

const FOOTER_LOGO_SIZE = 104;
const FOOTER_LOGO_GAP = 26;
const FOOTER_LINE_GAP = 26;
// The inked height of these capitals, as a share of their size.
const FOOTER_CAP = 0.7;

export const APP_FOOTER: FooterLine[] = [
  { text: "DOC'S FITNESS APP", size: 60, spacing: 7, color: colors.white },
  { text: '@DOCSFITNESS_NJ', size: 44, spacing: 6, color: colors.gold },
];

export const appFooterHeight = (lines: FooterLine[]) =>
  FOOTER_LOGO_SIZE + FOOTER_LOGO_GAP + lines.reduce((sum, line) => sum + line.size * FOOTER_CAP, 0) + FOOTER_LINE_GAP * (lines.length - 1);

export async function drawAppFooter(ctx: CanvasRenderingContext2D, topY: number, centerX: number, lines: FooterLine[] = APP_FOOTER) {
  // Named for the dark surface it goes on: this file's own ink is white.
  const logo = await loadImage(resolveUri(FOOTER_LOGO)).catch(() => null);
  if (logo) ctx.drawImage(logo, centerX - FOOTER_LOGO_SIZE / 2, topY, FOOTER_LOGO_SIZE, FOOTER_LOGO_SIZE);
  let y = topY + FOOTER_LOGO_SIZE + FOOTER_LOGO_GAP;
  for (const line of lines) {
    drawCenteredInkTop(ctx, line.text, centerX, y, `${line.size}px ${line.semiBold ? fonts.labelSemiBold : fonts.labelBold}`, line.color, line.spacing);
    y += line.size * FOOTER_CAP + FOOTER_LINE_GAP;
  }
}

// White and gold only read on dark, so under a light card the footer sits on
// the app's deep green.
const FOOTER_AREA = appFooterHeight(APP_FOOTER) + 96;
async function drawCardFooter(ctx: CanvasRenderingContext2D, height: number, onLight: boolean) {
  if (onLight) {
    ctx.fillStyle = colors.greenDeep;
    ctx.fillRect(0, height - FOOTER_AREA, CARD_WIDTH, FOOTER_AREA);
  }
  await drawAppFooter(ctx, height - FOOTER_AREA + (onLight ? 44 : 30), CARD_WIDTH / 2);
}

// Round 33 corners: the exported canvas is a plain, full-bleed rectangle
// filled edge-to-edge with the card's own background color -- no clip, no
// separate backdrop fill. The corners beyond the border stroke below
// simply continue in that same background color, for every variant.

// Round 33 "final touch" (owner decision, final): the border is now a
// plain SQUARE frame, not a rounded-rect path -- same stroke width, same
// inset, same colors, only the corner geometry changed. With the
// background already filling the canvas edge to edge (see above), a
// square frame leaves no corner region outside the border at all, which
// is the point: the saved/shared image reads as a clean framed card with
// nothing stray in the corners, and there's no rounded-vs-square seam to
// keep in sync between the canvas and anything else.
function strokeBorder(ctx: CanvasRenderingContext2D, color: string, height: number) {
  ctx.strokeStyle = color;
  ctx.lineWidth = BORDER_WIDTH;
  ctx.strokeRect(BORDER_WIDTH / 2, BORDER_WIDTH / 2, CARD_WIDTH - BORDER_WIDTH, height - BORDER_WIDTH);
}

async function drawStandardCard(ctx: CanvasRenderingContext2D, payload: StandardCardPayload) {
  const { colorway, title, date, workoutNumber } = payload;
  const centerX = CARD_WIDTH / 2;

  ctx.fillStyle = colorway.background;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  const onLight = colorway.id === 'bright-yellow';
  strokeBorder(ctx, colorway.border, onLight ? CARD_HEIGHT - FOOTER_AREA : CARD_HEIGHT);

  // A name on one line leaves room below, shared out above and below.
  const titleMaxWidth = CONTENT_WIDTH - 40;
  const titleLines = wrapTitle(ctx, title.toUpperCase(), fonts.headline, TITLE_FONT_SIZE, titleMaxWidth);
  let y = EYEBROW_INK_TOP + (titleLines.length === 1 ? TITLE_LINE_ADVANCE / 2 : 0);
  y = drawCenteredInkTop(ctx, 'WORKOUT COMPLETE', centerX, y, `${EYEBROW_FONT}px ${fonts.labelSemiBold}`, colorway.eyebrow, EYEBROW_LETTER_SPACING);

  const waveTop = y + GAP_EYEBROW_WAVE;
  const wave = await getTintedKettlewave(colorway.wave);
  const waveWidth = WAVE_HEIGHT * (wave.width / wave.height);
  ctx.drawImage(wave, centerX - waveWidth / 2, waveTop, waveWidth, WAVE_HEIGHT);
  y = waveTop + WAVE_HEIGHT;

  const titleTop = y + GAP_WAVE_TITLE;
  let titleFont = TITLE_FONT_SIZE;
  if (titleLines.length === 1) {
    titleFont = fitFontSize(ctx, titleLines[0], fonts.headline, TITLE_FONT_SIZE, 72, titleMaxWidth);
  } else {
    for (const line of titleLines) titleFont = Math.min(titleFont, fitFontSize(ctx, line, fonts.headline, titleFont, 72, titleMaxWidth));
  }
  let titleY = titleTop;
  titleLines.forEach((line, i) => {
    const bottom = drawCenteredInkTop(ctx, line, centerX, titleY, `${titleFont}px ${fonts.headline}`, colorway.name);
    if (i < titleLines.length - 1) titleY = titleTop + TITLE_LINE_ADVANCE;
    else y = bottom;
  });

  const dateTop = y + GAP_TITLE_DATE;
  y = drawCenteredInkTop(ctx, formatShareCardDate(date), centerX, dateTop, `${DATE_FONT}px ${fonts.labelSemiBold}`, colorway.date, DATE_LETTER_SPACING);

  const noTop = y + GAP_DATE_NO;
  y = drawNoAndProgress(
    ctx,
    `WORKOUT No. ${workoutNumber}`.toUpperCase(),
    workoutNumber,
    noTop,
    centerX,
    colorway.no,
    colorway.border,
    colorway.barTrack,
    colorway.barFill,
    colorway.road,
    ''
  );

  await drawCardFooter(ctx, CARD_HEIGHT, onLight);
}

// Shared by the renderer and the overlay's own hidden test-readable debug
// text (see CompletionShareCardOverlay.tsx) -- one source of truth for
// "which ink color does this card use," so the suit-color assertion the
// suite makes is checking the exact value the canvas was actually drawn
// with, never a second, possibly-drifted copy of the same logic.
export function deckInkColor(card: DeckCardData): string {
  if (card.joker) return card.joker === 'red' ? colors.playingCardRed : colors.text;
  return isRedSuit(card.suit) ? colors.playingCardRed : colors.text;
}

// Round 42, item 3: same "one source of truth" convention as deckInkColor
// above -- the exact "No." line text drawDeckCard() actually draws onto
// the canvas (which a Playwright locator can't read directly), shared with
// the overlay's own hidden debug mirror so the suite's own
// shows-the-right-line / never-shows-the-old-line assertions check the
// real string the renderer used, not a second, possibly-drifted copy of
// the same branch.
export function deckNoLineText(card: DeckCardData, deckCardNumber: number): string {
  return card.joker ? 'JOKER · BONUS CARD' : `CARD ${deckCardNumber} OF 52`;
}

const CORNER_INSET_LEFT = 58;
const CORNER_INSET_TOP = 50;
const CORNER_RANK_FONT = 144;
const CORNER_SUIT_FONT = 101;
const CORNER_GAP = 101;

function drawCornerIndex(ctx: CanvasRenderingContext2D, rank: string, suit: string, ink: string, cardWidth: number, cardHeight: number) {
  const draw = () => {
    ctx.textAlign = 'left';
    ctx.fillStyle = ink;
    ctx.textBaseline = 'alphabetic';
    ctx.font = `${CORNER_RANK_FONT}px ${fonts.headline}`;
    const rankAscent = measureAscent(ctx, rank);
    ctx.fillText(rank, 0, rankAscent);
    if (suit) {
      ctx.font = `${CORNER_SUIT_FONT}px ${fonts.headline}`;
      const suitAscent = measureAscent(ctx, suit);
      ctx.fillText(suit, 0, rankAscent + CORNER_GAP + suitAscent);
    }
  };
  ctx.save();
  ctx.translate(CORNER_INSET_LEFT, CORNER_INSET_TOP);
  draw();
  ctx.restore();

  ctx.save();
  ctx.translate(cardWidth - CORNER_INSET_LEFT, cardHeight - CORNER_INSET_TOP);
  ctx.rotate(Math.PI);
  draw();
  ctx.restore();
}

// Round 42 follow-up (owner decision, final, approved from a rendered
// draft): the Round 42 original-figure design is rejected and removed
// entirely -- the jester-lifting-a-kettlebell mark (14 iterations, see
// AGENTS.md's Round 42 section for that whole story) is gone. The two
// Jokers now use the real kettlewave brand mark, mechanically recolored to
// the card's own ink (see KETTLEWAVE_NATIVE_HEX / getTintedKettlewave
// above -- the exact same recolor path the five standard colorways
// already use, just with `ink` instead of a colorway's own `wave` hex),
// same size and position as every standard deck card. No separate drawing
// function is needed for this any more: drawDeckCard() below simply calls
// getTintedKettlewave(ink) instead of getTintedKettlewave(KETTLEWAVE_NATIVE_HEX)
// for a Joker.

// Corner proportions, from the owner's own approved rendered draft: the
// cap mark is ~12% of the card's own width wide; each letter of the
// vertical JOKER word is ~6.5% of the card's own width tall (ink height,
// not raw font size -- divided by ~0.73, the same measured
// ink-height/fontSize ratio Round 33's polish round established for this
// app's own display fonts set in all-caps).
const JOKER_CORNER_CAP_WIDTH = Math.round(CARD_WIDTH * 0.12); // 130
const JOKER_CORNER_LETTER_FONT = Math.round((CARD_WIDTH * 0.065) / 0.73); // 96
const JOKER_CORNER_GAP_CAP_WORD = 20;
const JOKER_CORNER_LETTER_GAP = 12;

// Round 43 (owner decision, final): on a Joker card only, the progress bar
// and the Road to Hundred Down line both run close enough to the bottom-
// right corner's own vertical JOKER stack to collide with it -- confirmed
// directly via ctx.measureText() against the real rendered text (not by
// scanning the exported PNG's own pixels, which reads as contaminated
// wherever an element shares the corner stack's own ink color, since
// drawNoAndProgress's own noColor/track/fill are the card's ink for a
// Joker). The bar's own full CONTENT_WIDTH (894px, right edge x=987) and
// the road line's own natural width (up to ~764px for a real 2-digit
// workout number, right edge ~x=922) both land well past the corner
// stack's real measured left edge (x=893, matching
// CARD_WIDTH-CORNER_INSET_LEFT-JOKER_CORNER_CAP_WIDTH=892 almost exactly)
// -- the bar collides outright (it's drawn AFTER the corner mark, so it
// visibly paints over part of a letter), the road line's own trailing
// characters overlap by a smaller but still real ~25-30px. JOKER_SAFE_LEFT
// derives a centered, symmetric zone directly from the corner geometry
// constants above (never a bare hardcoded pixel guess, so it stays
// correct if those constants ever change) plus a small, deliberate
// clearance margin. JOKER_ROAD_FONT is the largest size, in the same -2px
// steps fitFontSize() already uses elsewhere in this file, whose worst
// real case ("WORKOUT 99 OF 100 · ROAD TO HUNDRED DOWN" -- the bar retires
// into the HUNDRED DOWN pill at workoutNumber 100, so a 2-digit number is
// the real ceiling) fits inside JOKER_SAFE_WIDTH with real margin to
// spare (confirmed directly: 610px at size 28, against a 644px budget).
// Every other deck card (and every other element on a Joker card --
// eyebrow, date, the JOKER · BONUS CARD counter line, the footer -- all
// independently confirmed to already clear the stack with real margin)
// is completely untouched.
const JOKER_BAR_MARGIN = 30;
const JOKER_SAFE_LEFT = CORNER_INSET_LEFT + JOKER_CORNER_CAP_WIDTH + JOKER_BAR_MARGIN; // 218
const JOKER_SAFE_WIDTH = CARD_WIDTH - JOKER_SAFE_LEFT * 2; // 644
const JOKER_ROAD_FONT = 28;

// A small, filled, three-point jester-cap silhouette -- band at the base,
// three triangular points each tipped with a small filled bell. Drawn as
// a set of solid, same-color fills (never stroked), so adjoining shapes
// merge seamlessly into one silhouette with no visible seam. Returns the
// Y of the mark's own bottom edge, for stacking the vertical word below it.
function drawJokerCapSilhouette(ctx: CanvasRenderingContext2D, ink: string): number {
  const capW = JOKER_CORNER_CAP_WIDTH;
  const bandH = capW * 0.16;
  const pointBaseY = capW * 0.62;
  const ballR = capW * 0.065;

  ctx.fillStyle = ink;

  roundRect(ctx, 0, pointBaseY, capW, bandH, bandH / 2);
  ctx.fill();

  const points = [
    { apexX: capW * 0.17, apexY: capW * 0.06, baseL: 0, baseR: capW * 0.36 },
    { apexX: capW * 0.5, apexY: -capW * 0.02, baseL: capW * 0.32, baseR: capW * 0.68 },
    { apexX: capW * 0.83, apexY: capW * 0.06, baseL: capW * 0.64, baseR: capW },
  ];
  for (const p of points) {
    ctx.beginPath();
    ctx.moveTo(p.baseL, pointBaseY);
    ctx.lineTo(p.apexX, p.apexY);
    ctx.lineTo(p.baseR, pointBaseY);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(p.apexX, p.apexY, ballR, 0, Math.PI * 2);
    ctx.fill();
  }
  return pointBaseY + bandH;
}

// "JOKER", one letter per line, centered, ink-top-anchored (reusing
// drawCenteredInkTop -- the same house convention every other text
// element in this file already uses, so a capital letter's own near-zero
// descent is treated the same "baseline as ink bottom" way Round 33's
// polish round already established).
function drawVerticalJokerWord(ctx: CanvasRenderingContext2D, centerX: number, topY: number, ink: string): number {
  let y = topY;
  for (const ch of 'JOKER') {
    y = drawCenteredInkTop(ctx, ch, centerX, y, `${JOKER_CORNER_LETTER_FONT}px ${fonts.headline}`, ink) + JOKER_CORNER_LETTER_GAP;
  }
  return y - JOKER_CORNER_LETTER_GAP;
}

// Round 42 follow-up, item 2: a Joker card's corner carries the small
// filled cap mark stacked directly above the word JOKER written
// vertically, one letter per line -- replacing both the original "JOKER"
// horizontal rank text AND Round 42's own single spike-and-bell mark.
// Top-left draws upright; bottom-right reuses the same draw() closure
// rotated 180° about its own anchor point, the identical pattern
// drawCornerIndex() already established for the 52 standard cards.
function drawJokerCornerMark(ctx: CanvasRenderingContext2D, ink: string, cardWidth: number, cardHeight: number) {
  const draw = () => {
    const capBottom = drawJokerCapSilhouette(ctx, ink);
    drawVerticalJokerWord(ctx, JOKER_CORNER_CAP_WIDTH / 2, capBottom + JOKER_CORNER_GAP_CAP_WORD, ink);
  };
  ctx.save();
  ctx.translate(CORNER_INSET_LEFT, CORNER_INSET_TOP);
  draw();
  ctx.restore();

  ctx.save();
  ctx.translate(cardWidth - CORNER_INSET_LEFT, cardHeight - CORNER_INSET_TOP);
  ctx.rotate(Math.PI);
  draw();
  ctx.restore();
}

async function drawDeckCard(ctx: CanvasRenderingContext2D, payload: DeckCardPayload) {
  const { card, date, workoutNumber, deckCardNumber } = payload;
  const centerX = CARD_WIDTH / 2;
  const ink = deckInkColor(card);
  const isJoker = !!card.joker;
  const rank = card.joker ? 'JOKER' : card.rank;
  const suit = card.joker ? '' : card.suit ?? '';

  ctx.fillStyle = colors.white;
  ctx.fillRect(0, 0, CARD_WIDTH, DECK_FACE_HEIGHT);

  strokeBorder(ctx, ink, DECK_FACE_HEIGHT);

  // Round 42: the two Jokers get their own costume -- no "JOKER" corner
  // text (a small mark derived from the center figure instead, see
  // drawJokerCornerMark) and their own eyebrow/figure/counter/bar-fill ink
  // theming below. Every other deck card (the 52 standard ones) is
  // completely untouched.
  if (isJoker) {
    drawJokerCornerMark(ctx, ink, CARD_WIDTH, DECK_FACE_HEIGHT);
  } else {
    drawCornerIndex(ctx, rank, suit, ink, CARD_WIDTH, DECK_FACE_HEIGHT);
  }

  // Round 42 follow-up, SPACING RULE: for the two Joker cards only, the
  // title's own line count (1 vs 2) decides how much "flexible vertical
  // slack" exists -- exactly TITLE_LINE_ADVANCE (the height a second title
  // line would have occupied) whenever the title fits on one line, zero
  // otherwise. That slack is split evenly between the eyebrow-to-wave gap
  // and the date-to-counter-line gap (never pooled in one spot), so a
  // one-line title's card ends up the SAME total content height as a
  // two-line title's would -- no hole under the date, no shorter card.
  // The title has to be wrapped here, before the eyebrow is even drawn, to
  // know its line count in time; titleLines is reused below rather than
  // wrapping a second time.
  const titleMaxWidth = CONTENT_WIDTH - 160; // extra clearance so the title never collides with the corner indices
  // Test-only override: `window.__shareCardForceJokerTitle` -- the same
  // "force what the real mechanism would produce" technique
  // colorwayForKey() above already established. Both real Jokers'
  // own titles ("THE CLOWN PRINCE OF CRIME", "WHY SO SERIOUS?") wrap to
  // two lines at full size under this file's own established "wrap, don't
  // shrink to one line" rule (Round 33 polish), so the suite's own
  // one-line-title balance check needs a way to drive the real,
  // unmodified layout with a title short enough to actually fit on one
  // line -- real app code never reads or writes this.
  const forcedJokerTitle =
    isJoker && typeof window !== 'undefined' ? (window as unknown as { __shareCardForceJokerTitle?: string }).__shareCardForceJokerTitle : undefined;
  const titleSource = (forcedJokerTitle ?? card.title).toUpperCase();
  const titleLines = wrapTitle(ctx, titleSource, fonts.headline, TITLE_FONT_SIZE, titleMaxWidth);
  let gapEyebrowWave = GAP_EYEBROW_WAVE;
  let gapDateNo = GAP_DATE_NO;
  if (isJoker) {
    const slack = titleLines.length === 1 ? TITLE_LINE_ADVANCE : 0;
    gapEyebrowWave = GAP_EYEBROW_WAVE + slack / 2;
    gapDateNo = GAP_DATE_NO + slack / 2;
  }

  // Centered on the card now that the footer has its own place below it.
  let y = EYEBROW_INK_TOP + 70 + (titleLines.length === 1 && !isJoker ? TITLE_LINE_ADVANCE / 2 : 0);
  y = drawCenteredInkTop(ctx, "DOC'S DECK OF WODS", centerX, y, `${EYEBROW_FONT}px ${fonts.labelSemiBold}`, isJoker ? ink : colors.green, EYEBROW_LETTER_SPACING);

  const waveTop = y + gapEyebrowWave;
  // The kettlewave mark, mechanically recolored -- the card's own ink for
  // a Joker, the real native green for every standard card, per spec.
  const wave = await getTintedKettlewave(isJoker ? ink : KETTLEWAVE_NATIVE_HEX);
  const waveWidth = WAVE_HEIGHT * (wave.width / wave.height);
  ctx.drawImage(wave, centerX - waveWidth / 2, waveTop, waveWidth, WAVE_HEIGHT);
  y = waveTop + WAVE_HEIGHT;

  const titleTop = y + GAP_WAVE_TITLE;
  let titleFont = TITLE_FONT_SIZE;
  if (titleLines.length === 1) {
    titleFont = fitFontSize(ctx, titleLines[0], fonts.headline, TITLE_FONT_SIZE, 72, titleMaxWidth);
  } else {
    for (const line of titleLines) titleFont = Math.min(titleFont, fitFontSize(ctx, line, fonts.headline, titleFont, 72, titleMaxWidth));
  }
  let titleY = titleTop;
  titleLines.forEach((line, i) => {
    const bottom = drawCenteredInkTop(ctx, line, centerX, titleY, `${titleFont}px ${fonts.headline}`, colors.text);
    if (i < titleLines.length - 1) titleY = titleTop + TITLE_LINE_ADVANCE;
    else y = bottom;
  });

  const dateTop = y + GAP_TITLE_DATE;
  y = drawCenteredInkTop(ctx, formatShareCardDate(date), centerX, dateTop, `${DATE_FONT}px ${fonts.labelSemiBold}`, colors.textMuted, DATE_LETTER_SPACING);

  // Round 42, item 3: the Jokers don't count toward "out of 52" at all
  // (the counter line is this round's own replacement, see below), but
  // they still count in the member's lifetime workoutNumber/Road to
  // Hundred Down line exactly as every other completion does -- nothing
  // about that threshold or bar changes here, only the "No." line's own
  // text and ink. gapDateNo is GAP_DATE_NO unchanged for a standard card,
  // and GAP_DATE_NO plus half the Joker-only flexible slack for a Joker.
  const noTop = y + gapDateNo;
  y = drawNoAndProgress(
    ctx,
    deckNoLineText(card, deckCardNumber),
    workoutNumber,
    noTop,
    centerX,
    isJoker ? ink : colors.green,
    isJoker ? ink : colors.green,
    isJoker ? hexToRgba(ink, 0.16) : 'rgba(7,102,82,0.16)',
    isJoker ? ink : colors.green,
    colors.textMuted,
    'WORKOUT ',
    // Short enough to stay clear of the bottom corner.
    isJoker ? JOKER_SAFE_WIDTH : 750,
    isJoker ? JOKER_ROAD_FONT : 32
  );

  await drawCardFooter(ctx, DECK_CARD_HEIGHT, true);
}

// One icon font glyph, centered on its real ink rather than its line box.
function drawIcon(ctx: CanvasRenderingContext2D, font: string, glyph: number | string, cx: number, cy: number, size: number, color: string) {
  const ch = typeof glyph === 'number' ? String.fromCodePoint(glyph) : glyph;
  ctx.font = `${size}px "${font}"`;
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const m = ctx.measureText(ch);
  ctx.fillText(ch, cx + (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2, cy + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
}

function drawMiddle(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number, font: string, color: string) {
  ctx.font = font;
  drawCenteredInkTop(ctx, text, cx, cy - measureAscent(ctx, text) / 2, font, color);
}

// BadgeIcon.tsx's earned badge, drawn large on the card's canvas. A change to
// a glyph there needs the same change here.
function drawBadge(ctx: CanvasRenderingContext2D, id: BadgeId, legacyMilestone: number, cx: number, cy: number, diameter: number) {
  ctx.fillStyle = colors.gold;
  ctx.beginPath();
  ctx.arc(cx, cy, diameter / 2, 0, Math.PI * 2);
  ctx.fill();
  const size = diameter * 0.72;
  const ink = colors.greenDeep;
  const ion = (name: keyof typeof Ionicons.glyphMap, x = cx, y = cy, s = size) => drawIcon(ctx, 'ionicons', Ionicons.glyphMap[name], x, y, s, ink);
  const mci = (name: keyof typeof MaterialCommunityIcons.glyphMap, x = cx, y = cy, s = size) =>
    drawIcon(ctx, 'material-community', MaterialCommunityIcons.glyphMap[name], x, y, s, ink);
  switch (id) {
    case 'crew':
      return ion('boat-outline');
    case 'founding_50':
      mci('crown-outline', cx, cy - size * 0.32, size * 0.4);
      return drawMiddle(ctx, '50', cx, cy + size * 0.12, `${size * 0.5}px ${fonts.headline}`, ink);
    case 'og':
      drawMiddle(ctx, 'THE', cx, cy - size * 0.29, `${size * 0.24}px ${fonts.labelBold}`, ink);
      return drawMiddle(ctx, 'OG', cx, cy + size * 0.16, `${size * 0.62}px ${fonts.headline}`, ink);
    case 'horizon':
      ctx.save();
      ctx.translate(cx - size / 2, cy - size / 2);
      ctx.scale(size / 100, size / 100);
      ctx.fillStyle = ink;
      ctx.fill(new Path2D(HORIZON_SUN));
      ctx.strokeStyle = ink;
      ctx.lineWidth = HORIZON_STROKE;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke(new Path2D(HORIZON_LINES));
      ctx.restore();
      return;
    case 'joker':
      return mci('cards-playing-outline');
    case 'cow_champ':
      return mci('crown');
    case 'on_fire':
      return ion('flame-outline');
    case 'cow_killer':
      return mci('cow');
    case 'the_regular': {
      const w = size * 0.12;
      const h = size * 0.62;
      const step = w + size * 0.13;
      const half = (step * 3 + w) / 2;
      ctx.strokeStyle = ink;
      ctx.lineWidth = w;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const x = cx - half + w / 2 + i * step;
        ctx.moveTo(x, cy - h / 2 + w / 2);
        ctx.lineTo(x, cy + h / 2 - w / 2);
      }
      ctx.moveTo(cx - half, cy - h / 2);
      ctx.lineTo(cx + half, cy + h / 2);
      ctx.stroke();
      ctx.lineCap = 'butt';
      return;
    }
    case 'day_one_doug':
      return drawMiddle(ctx, 'D1D', cx, cy, `${size * 0.58}px ${fonts.headline}`, ink);
    case 'upstairs':
      return mci('stairs');
    case 'legacy':
      if (legacyMilestone < 250) return mci('anchor');
      return drawMiddle(ctx, String(legacyMilestone), cx, cy, `${size * (legacyMilestone >= 1000 ? 0.46 : 0.58)}px ${fonts.headline}`, ink);
    case 'hundred_down':
      mci('kettlebell');
      return drawMiddle(ctx, '100', cx, cy + size * 0.18, `${size * 0.24}px ${fonts.labelBold}`, colors.gold);
  }
}

// BadgeIcon's own "x2" pill, for COW CHAMP won more than once.
function drawCountPill(ctx: CanvasRenderingContext2D, text: string, right: number, bottom: number, diameter: number) {
  const font = `${diameter * 0.2}px ${fonts.labelBold}`;
  ctx.font = font;
  const w = ctx.measureText(text).width + diameter * 0.16;
  const h = diameter * 0.26;
  roundRect(ctx, right - w, bottom - h, w, h, diameter * 0.09);
  ctx.fillStyle = colors.greenDeep;
  ctx.fill();
  ctx.strokeStyle = colors.gold;
  ctx.lineWidth = 5;
  ctx.stroke();
  drawMiddle(ctx, text, right - w / 2, bottom - h / 2, font, colors.gold);
}

// A badge on the workout card's own green and gold: same border, eyebrow,
// title, date, rule and footer, with the badge where the kettlewave goes.
async function drawBadgeCard(ctx: CanvasRenderingContext2D, payload: BadgeCardPayload) {
  const c = STANDARD_COLORWAYS[0];
  const centerX = CARD_WIDTH / 2;
  ctx.fillStyle = c.background;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  strokeBorder(ctx, c.border, CARD_HEIGHT);

  let y = drawCenteredInkTop(ctx, 'BADGE EARNED', centerX, EYEBROW_INK_TOP, `${EYEBROW_FONT}px ${fonts.labelSemiBold}`, c.eyebrow, EYEBROW_LETTER_SPACING);
  const diameter = 400;
  drawBadge(ctx, payload.badgeId, payload.legacyMilestone, centerX, y + 64 + diameter / 2, diameter);
  if (payload.badgeId === 'cow_champ' && (payload.cowChampCount ?? 0) > 1) {
    drawCountPill(ctx, `x${payload.cowChampCount}`, centerX + diameter / 2, y + 64 + diameter, diameter);
  }
  y += 64 + diameter;

  const name = BADGE_MAP[payload.badgeId].name;
  const nameFont = fitFontSize(ctx, name, fonts.headline, TITLE_FONT_SIZE, 72, CONTENT_WIDTH - 40);
  y = drawCenteredInkTop(ctx, name, centerX, y + GAP_WAVE_TITLE, `${nameFont}px ${fonts.headline}`, c.name);

  const { lines, fontSize } = fitTwoLines(ctx, payload.line, fonts.labelSemiBold, 50, CONTENT_WIDTH);
  y += 44;
  for (const text of lines) y = drawCenteredInkTop(ctx, text, centerX, y, `${fontSize}px ${fonts.labelSemiBold}`, c.name) + fontSize * 0.5;
  y -= fontSize * 0.5;

  ctx.fillStyle = c.barFill;
  roundRect(ctx, centerX - 60, y + 58, 120, 8, 4);
  ctx.fill();

  const member = payload.memberName.toUpperCase();
  const memberFont = fitFontSize(ctx, member, fonts.headline, NO_FONT, 48, CONTENT_WIDTH);
  y = drawCenteredInkTop(ctx, member, centerX, y + 116, `${memberFont}px ${fonts.headline}`, c.no);
  drawCenteredInkTop(ctx, formatShareCardDate(payload.date), centerX, y + 40, `${DATE_FONT}px ${fonts.labelSemiBold}`, c.date, DATE_LETTER_SPACING);

  await drawCardFooter(ctx, CARD_HEIGHT, false);
}

export async function drawShareCard(canvas: HTMLCanvasElement, payload: ShareCardPayload): Promise<void> {
  const height = payload.variant === 'deck' ? DECK_CARD_HEIGHT : CARD_HEIGHT;
  canvas.width = CARD_WIDTH;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Fonts not ready isn't fatal -- the canvas falls back to the
      // platform default and still renders something, never a blank card.
    }
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (payload.variant === 'badge') {
    await drawBadgeCard(ctx, payload);
  } else if (payload.variant === 'deck') {
    await drawDeckCard(ctx, payload);
  } else {
    await drawStandardCard(ctx, payload);
  }
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'));
}

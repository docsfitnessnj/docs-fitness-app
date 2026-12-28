import { faceSizes, FORMAT_COLOR, ghostSvg, inkOf, ladderFontSize, splitLadder, SUIT_SHAPES } from '../components/DeckCardFace';
import { DeckCardData, deckCardWords } from '../data/deckCards';
import { colors, fonts } from '../theme';
import { appFooterHeight, drawAppFooter, drawCenteredInkTop, FooterLine, loadImage, roundRect, spacedWidth } from './shareCardRender';

// The CARD COLLECTED share image: one phone story, 1080 by 1920.
const WIDTH = 1080;
const HEIGHT = 1920;
const CARD_WIDTH = 724;
const CARD_TILT = -3;

const LIGHT_GREEN = '#BFD6CF';
export const CONFETTI_COLORS = [colors.gold, colors.goldBright, colors.white, '#8FD3BD', LIGHT_GREEN];

const FOOTER: FooterLine[] = [
  { text: 'THE DIGITAL DECK OF WODS', size: 62, spacing: 6, color: colors.white },
  { text: "ONLY ON THE DOC'S FITNESS APP", size: 38, spacing: 6, color: LIGHT_GREEN, semiBold: true },
  { text: '@DOCSFITNESS_NJ', size: 46, spacing: 6, color: colors.gold },
];

// Greedy lines, then the narrowest width that still gives as many, so the
// lines come out about the same length, as they do on screen.
function evenLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(' ');
  const wrap = (limit: number) => {
    const lines: string[] = [];
    for (const word of words) {
      const last = lines[lines.length - 1];
      if (last !== undefined && ctx.measureText(`${last} ${word}`).width <= limit) lines[lines.length - 1] = `${last} ${word}`;
      else lines.push(word);
    }
    return lines;
  };
  const count = wrap(maxWidth).length;
  let width = Math.max(...words.map((word) => ctx.measureText(word).width));
  while (width < maxWidth && wrap(width).length > count) width += 4;
  return wrap(Math.min(width, maxWidth));
}

// One line of text in a box `height` tall, placed the way a web page does it.
function drawLine(ctx: CanvasRenderingContext2D, text: string, centerX: number, top: number, height: number) {
  const m = ctx.measureText(text);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, centerX, top + height / 2 + (m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2);
}

// DeckCardFace, drawn on a canvas with its top left corner at 0, 0.
async function drawFace(ctx: CanvasRenderingContext2D, card: DeckCardData, width: number) {
  const height = width * 1.4;
  const sizes = faceSizes(card, width);
  const art = await loadImage(`data:image/svg+xml,${encodeURIComponent(ghostSvg(card))}`);

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 50;
  ctx.shadowOffsetY = 18;
  ctx.fillStyle = colors.white;
  roundRect(ctx, 0, 0, width, height, width * 0.055);
  ctx.fill();
  ctx.restore();
  ctx.drawImage(art, 0, 0, width, height);

  const corner = () => {
    ctx.fillStyle = inkOf(card);
    if (card.joker || !card.suit) {
      ctx.font = `${sizes.joker}px ${fonts.bodyBold}`;
      const line = sizes.joker * 1.08;
      [...'JOKER'].forEach((letter, i) => drawLine(ctx, letter, sizes.inset + sizes.joker * 0.36, sizes.inset + i * line, line));
      return;
    }
    ctx.font = `${sizes.rank}px ${fonts.bodyBold}`;
    const middle = sizes.inset + Math.max(sizes.rank, ctx.measureText(card.rank).width) / 2;
    drawLine(ctx, card.rank, middle, sizes.inset, sizes.rank * 1.05);
    ctx.save();
    ctx.translate(middle - sizes.suit / 2, sizes.inset + sizes.rank * 1.08);
    ctx.scale(sizes.suit / 24, sizes.suit / 24);
    ctx.fill(new Path2D(SUIT_SHAPES[card.suit].match(/ d="([^"]+)"/)![1]));
    ctx.restore();
  };
  corner();
  ctx.save();
  ctx.translate(width, height);
  ctx.rotate(Math.PI);
  corner();
  ctx.restore();

  const room = width - sizes.side * 2;
  const [format, ladder] = splitLadder(card.format);
  const titleFont = `${sizes.title}px ${fonts.headline}`;
  const formatFont = `${sizes.format}px ${fonts.labelBold}`;
  const titleLine = sizes.title * 0.98;
  ctx.font = titleFont;
  const titleLines = evenLines(ctx, card.title.toUpperCase(), room);
  ctx.font = formatFont;
  const formatLines = format ? evenLines(ctx, format, room) : [];
  const total =
    titleLines.length * titleLine +
    (format ? sizes.formatGap + formatLines.length * sizes.formatLine : 0) +
    (ladder ? sizes.ladderLine : 0);
  let y = (height - total) / 2;
  const write = (lines: string[], font: string, color: string, line: number) => {
    ctx.font = font;
    ctx.fillStyle = color;
    for (const text of lines) {
      drawLine(ctx, text, width / 2, y, line);
      y += line;
    }
  };
  write(titleLines, titleFont, colors.text, titleLine);
  if (format) {
    y += sizes.formatGap;
    write(formatLines, formatFont, FORMAT_COLOR, sizes.formatLine);
  }
  if (ladder) write([ladder], `${ladderFontSize(ladder, width)}px ${fonts.labelBold}`, colors.text, sizes.ladderLine);

  // The DONE tag, with its check drawn rather than typed.
  ctx.font = `${sizes.done}px ${fonts.labelBold}`;
  const check = sizes.done * 0.62;
  const gap = sizes.done * 0.24;
  const word = ctx.measureText('DONE').width;
  const tagWidth = check + gap + word + sizes.donePadding * 2;
  const left = (width - tagWidth) / 2;
  const top = height - sizes.inset - sizes.doneLine;
  ctx.fillStyle = colors.gold;
  roundRect(ctx, left, top, tagWidth, sizes.doneLine, width * 0.02);
  ctx.fill();
  ctx.fillStyle = colors.greenDeep;
  drawLine(ctx, 'DONE', left + sizes.donePadding + check + gap + word / 2, top, sizes.doneLine);
  const [cx, cy] = [left + sizes.donePadding, top + sizes.doneLine / 2];
  ctx.strokeStyle = colors.greenDeep;
  ctx.lineWidth = sizes.done * 0.14;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx + check * 0.06, cy + check * 0.05);
  ctx.lineTo(cx + check * 0.36, cy + check * 0.36);
  ctx.lineTo(cx + check * 0.94, cy - check * 0.38);
  ctx.stroke();
}

type Box = { left: number; right: number; top: number; bottom: number };

// Confetti caught mid fall. Never in one of the boxes the words are in.
function drawConfetti(ctx: CanvasRenderingContext2D, bottom: number, words: Box[]) {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 150; i++) {
    const [x, y, size, turn, color] = [random() * WIDTH, random() * bottom, 13 + random() * 15, random() * Math.PI, random()];
    if (words.some((b) => x > b.left - 34 && x < b.right + 34 && y > b.top - 34 && y < b.bottom + 34)) continue;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(turn);
    ctx.fillStyle = CONFETTI_COLORS[Math.floor(color * CONFETTI_COLORS.length)];
    ctx.fillRect(-size / 2, -size / 4, size, size / 2);
    ctx.restore();
  }
}

export async function drawCardCollected(card: DeckCardData, count: number, total: number): Promise<HTMLCanvasElement> {
  await document.fonts?.ready.catch(() => {});
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = colors.greenDeep;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const title = deckCardWords(card);
  let titleSize = 170;
  do ctx.font = `${(titleSize -= 2)}px ${fonts.headline}`;
  while (spacedWidth(ctx, title, 3) > 940);
  const header = [
    { text: 'CARD COLLECTED', font: `46px ${fonts.labelBold}`, color: colors.gold, spacing: 11, gap: 0 },
    { text: title, font: `${titleSize}px ${fonts.headline}`, color: colors.white, spacing: 3, gap: 40 },
    { text: `${count} OF ${total} IN MY DECK`, font: `46px ${fonts.labelBold}`, color: LIGHT_GREEN, spacing: 6, gap: 38 },
  ];
  const words: Box[] = [];
  let y = 104;
  for (const line of header) {
    ctx.font = line.font;
    const half = spacedWidth(ctx, line.text, line.spacing) / 2;
    const top = y + line.gap;
    y = drawCenteredInkTop(ctx, line.text, WIDTH / 2, top, line.font, line.color, line.spacing);
    words.push({ left: WIDTH / 2 - half, right: WIDTH / 2 + half, top, bottom: y });
  }

  const footerTop = HEIGHT - 76 - appFooterHeight(FOOTER);
  drawConfetti(ctx, footerTop - 30, words);
  ctx.save();
  ctx.translate(WIDTH / 2, (y + footerTop) / 2);
  ctx.rotate((CARD_TILT * Math.PI) / 180);
  ctx.translate(-CARD_WIDTH / 2, -CARD_WIDTH * 0.7);
  await drawFace(ctx, card, CARD_WIDTH);
  ctx.restore();

  await drawAppFooter(ctx, footerTop, WIDTH / 2, FOOTER);
  return canvas;
}

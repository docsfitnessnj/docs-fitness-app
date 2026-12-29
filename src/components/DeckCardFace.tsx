import React from 'react';
import { Platform, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { DeckCardData, DeckSuit, isRedSuit } from '../data/deckCards';
import { colors, fonts } from '../theme';

// The face of one Deck of WODs card, drawn like a real playing card. The
// caller owns the outer box (shape, rounding, border). `width` is the card's
// width in pixels, and every size in here is a share of it.
//
// The ghosted art is drawn into the page itself. As a background picture per
// card it made BROWSE DECK half again as slow to open. It uses real shapes, not
// text symbols, because iPhones can swap a typed heart for a colored emoji.

const GHOST_OPACITY = 0.13;

// The format line: softer than the name, but easy to read.
export const FORMAT_COLOR = '#36433E';

export const inkOf = (card: DeckCardData) =>
  card.joker === 'red' || isRedSuit(card.suit) ? colors.playingCardRed : colors.text;

// Each suit is drawn inside a 24 by 24 box.
export const SUIT_SHAPES: Record<DeckSuit, string> = {
  '♥': '<path d="M12 22C5 16 2 12.7 2 8.3 2 4.9 4.5 2.5 7.4 2.5 9.3 2.5 11 3.5 12 5.2 13 3.5 14.7 2.5 16.6 2.5 19.5 2.5 22 4.9 22 8.3 22 12.7 19 16 12 22Z"/>',
  '♦': '<path d="M12 1.5Q15.4 7.2 20.5 12 15.4 16.8 12 22.5 8.6 16.8 3.5 12 8.6 7.2 12 1.5Z"/>',
  '♠': '<path d="M12 1.5C15 6.5 21.5 9.6 21.5 14.3A4.7 4.7 0 0 1 12.9 16.8C13 19.2 14 21 15.8 22.5H8.2C10 21 11 19.2 11.1 16.8A4.7 4.7 0 0 1 2.5 14.3C2.5 9.6 9 6.5 12 1.5Z"/>',
  '♣': '<path d="M12 1.5A4.9 4.9 0 0 1 15.5 9.8 4.9 4.9 0 1 1 12.9 16.5C13 19 14 21 15.8 22.5H8.2C10 21 11 19 11.1 16.5A4.9 4.9 0 1 1 8.5 9.8 4.9 4.9 0 0 1 12 1.5Z"/>',
};

// J, Q and K from Bebas Neue, the app's headline font, with their widths.
const LETTER_SHAPES: Record<string, { width: number; d: string }> = {
  J: {
    width: 211,
    d: 'M0 700V600Q16 604 36 604Q69 604 85 588Q101 571 101 537V0H211V534Q211 620 172 662Q132 704 51 704Q21 704 0 700Z',
  },
  Q: {
    width: 361,
    d: 'M240 698Q209 710 167 710Q86 710 43 664Q0 618 0 534V166Q0 82 43 36Q86 -10 167 -10Q248 -10 291 36Q334 82 334 166V534Q334 604 303 649Q309 659 318 662Q327 665 344 665H361V765H332Q257 765 240 698ZM224 541V159Q224 90 167 90Q110 90 110 159V541Q110 610 167 610Q224 610 224 541Z',
  },
  K: { width: 362, d: 'M0 0H110V295L250 0H360L229 257L362 700H247L154 388L110 477V700H0Z' },
};

const STAR = '<path d="M12 1 14.7 9H23L16.4 14 18.8 22 12 17.2 5.2 22 7.6 14 1 9H9.3Z"/>';

// Where the pips sit on a 250 by 350 card, the way real cards lay them out.
const [LEFT, MIDDLE, RIGHT] = [84, 125, 166];
const [TOP, CENTER, BOTTOM] = [70, 175, 280];
const [UPPER, LOWER] = [140, 210];
const pair = (y: number) => [[LEFT, y], [RIGHT, y]];
const CORNERS = [...pair(TOP), ...pair(BOTTOM)];
const PIPS: Record<string, number[][]> = {
  '2': [[MIDDLE, TOP], [MIDDLE, BOTTOM]],
  '3': [[MIDDLE, TOP], [MIDDLE, CENTER], [MIDDLE, BOTTOM]],
  '4': CORNERS,
  '5': [...CORNERS, [MIDDLE, CENTER]],
  '6': [...CORNERS, ...pair(CENTER)],
  '7': [...CORNERS, ...pair(CENTER), [MIDDLE, 120]],
  '8': [...CORNERS, ...pair(CENTER), [MIDDLE, 120], [MIDDLE, 230]],
  '9': [...CORNERS, ...pair(UPPER), ...pair(LOWER), [MIDDLE, CENTER]],
  '10': [...CORNERS, ...pair(UPPER), ...pair(LOWER), [MIDDLE, 105], [MIDDLE, 245]],
};

// One 24 by 24 shape, centered at x and y, `size` wide.
const place = (shape: string, x: number, y: number, size: number, flipped = false) =>
  `<g transform="translate(${x} ${y})${flipped ? ' rotate(180)' : ''} scale(${size / 24}) translate(-12 -12)">${shape}</g>`;

function ghostArt(card: DeckCardData): string {
  if (card.joker || !card.suit) return place(STAR, 125, 175, 225);
  const suit = SUIT_SHAPES[card.suit];
  if (card.rank === 'A') return place(suit, 125, 175, 245);
  const letter = LETTER_SHAPES[card.rank];
  if (letter) {
    // The letters are 700 tall, so 350 is their middle.
    const scale = 0.33;
    return `<path transform="translate(${125 - (letter.width * scale) / 2} ${175 - 350 * scale}) scale(${scale})" d="${letter.d}"/>`;
  }
  return PIPS[card.rank].map(([x, y]) => place(suit, x, y, 44, y > CENTER)).join('');
}

// The same art as a picture, for the share image. See deckFaceCanvas.ts.
export const ghostSvg = (card: DeckCardData) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1400" viewBox="0 0 250 350" fill="${inkOf(card)}" fill-opacity="${GHOST_OPACITY}">${ghostArt(card)}</svg>`;

const Ghost = React.memo(function Ghost({ card }: { card: DeckCardData }) {
  if (Platform.OS !== 'web') return null;
  return React.createElement('svg', {
    viewBox: '0 0 250 350',
    fill: inkOf(card),
    fillOpacity: GHOST_OPACITY,
    'aria-hidden': true,
    style: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', pointerEvents: 'none' },
    dangerouslySetInnerHTML: { __html: ghostArt(card) },
  });
});

// The small suit in the corners: one picture per suit, shared by its cards.
const cornerSuit = (suit: DeckSuit) => ({
  backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><g fill="${isRedSuit(suit) ? colors.playingCardRed : colors.text}">${SUIT_SHAPES[suit]}</g></svg>`
  )}")`,
  backgroundPosition: 'center bottom',
  backgroundRepeat: 'no-repeat',
});
const CORNER_SUITS: Record<DeckSuit, object> = {
  '♠': cornerSuit('♠'),
  '♥': cornerSuit('♥'),
  '♣': cornerSuit('♣'),
  '♦': cornerSuit('♦'),
};

// The same small suit for a line of text.
export const CornerSuit = ({ suit, style }: { suit: DeckSuit; style: ViewStyle }) => <View style={[style, CORNER_SUITS[suit]]} />;

// A rep ladder at the end of the format gets its own line.
export const splitLadder = (format: string): [string, string] => {
  const found = format.match(/^(.*?)\s*(\d+(?:-\d+)+)$/);
  return found ? [found[1], found[2]] : [format, ''];
};

// How wide each character of the ladder's font is, as a share of its size, so
// a long ladder can be set just small enough to stay on one line.
const LADDER_CHAR_WIDTH: Record<string, number> = { '-': 0.331, '0': 0.453, '1': 0.284, '4': 0.484 };
export const ladderFontSize = (ladder: string, width: number) => {
  const length = [...ladder].reduce((sum, char) => sum + (LADDER_CHAR_WIDTH[char] ?? 0.44), 0);
  // A long one is slightly smaller, so its ends stay clear of the corner.
  return Math.min(width * (ladder.length > 16 ? 0.098 : 0.106), (width * 0.93) / length);
};

// Splits text over lines of about the same length, so no word is left alone.
const EVEN_LINES = { textWrap: 'balance' } as object;

// Every size on the face, as pixels for a card this wide.
export const faceSizes = (card: DeckCardData, width: number) => ({
  // The longest names are set a touch smaller, so they clear the corners.
  title: width * (card.title.length > 20 ? 0.16 : 0.176),
  rank: width * 0.135,
  suit: width * 0.11,
  joker: width * 0.09,
  format: width * 0.103,
  formatLine: width * 0.12,
  formatGap: width * 0.02,
  ladderLine: width * 0.115,
  done: width * 0.085,
  doneLine: width * 0.12,
  donePadding: width * 0.05,
  inset: width * 0.04,
  side: width * (card.joker ? 0.13 : 0.03),
});

type Props = { card: DeckCardData; width: number; completed: boolean };

export const DeckCardFace = React.memo(function DeckCardFace({ card, width, completed }: Props) {
  const [format, ladder] = splitLadder(card.format);
  const sizes = faceSizes(card, width);
  const { title: titleSize, rank: rankSize, suit: suitSize, joker: jokerSize, inset } = sizes;
  const corner = [
    styles.corner,
    { color: inkOf(card) },
    card.joker
      ? { fontSize: jokerSize, lineHeight: jokerSize * 1.08 }
      : [
          {
            minWidth: rankSize,
            height: rankSize * 1.08 + suitSize,
            fontSize: rankSize,
            lineHeight: rankSize * 1.05,
          },
          !!card.suit && CORNER_SUITS[card.suit],
          { backgroundSize: `${suitSize}px ${suitSize}px` } as object,
        ],
  ];
  const cornerText = card.joker ? 'J\nO\nK\nE\nR' : card.rank;

  return (
    <View style={[StyleSheet.absoluteFill, styles.face]}>
      <Ghost card={card} />
      <Text style={[corner, { top: inset, left: inset }]}>{cornerText}</Text>
      <Text style={[corner, styles.upsideDown, { bottom: inset, right: inset }]} aria-hidden>
        {cornerText}
      </Text>
      <View style={{ paddingHorizontal: sizes.side }}>
        <Text style={[styles.title, EVEN_LINES, { fontSize: titleSize, lineHeight: titleSize * 0.98 }]}>{card.title}</Text>
        {!!format && (
          <Text
            style={[styles.format, EVEN_LINES, { fontSize: sizes.format, lineHeight: sizes.formatLine, marginTop: sizes.formatGap }]}
            numberOfLines={3}
          >
            {format}
          </Text>
        )}
        {!!ladder && (
          <Text style={[styles.ladder, { fontSize: ladderFontSize(ladder, width), lineHeight: sizes.ladderLine }]}>{ladder}</Text>
        )}
      </View>
      {completed && (
        <View style={[styles.doneRow, { bottom: inset }]}>
          <Text style={[styles.done, { fontSize: sizes.done, lineHeight: sizes.doneLine, paddingHorizontal: sizes.donePadding }]}>
            ✓ DONE
          </Text>
        </View>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  face: {
    justifyContent: 'center',
  },
  corner: {
    position: 'absolute',
    fontFamily: fonts.bodyBold,
    textAlign: 'center',
    letterSpacing: -0.5,
  },
  upsideDown: {
    transform: [{ rotate: '180deg' }],
  },
  title: {
    color: colors.text,
    fontFamily: fonts.headline,
    letterSpacing: 0.2,
    textAlign: 'center',
    textTransform: 'uppercase',
  },
  format: {
    color: FORMAT_COLOR,
    fontFamily: fonts.labelBold,
    textAlign: 'center',
  },
  ladder: {
    color: colors.text,
    fontFamily: fonts.labelBold,
    textAlign: 'center',
    marginHorizontal: -4,
  },
  doneRow: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  done: {
    color: colors.greenDeep,
    backgroundColor: colors.gold,
    fontFamily: fonts.labelBold,
    letterSpacing: 0.6,
    borderRadius: 4,
    overflow: 'hidden',
  },
});

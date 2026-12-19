import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppPressable } from './AppPressable';
import { colors, fonts } from '../theme';
import { fitTextWidth, getMeasureCtx, whenFontsReady } from '../lib/videoThumbnailShared';

// CHECKPOINT 8 TUNE UP 5, item 6 -- a long title ("MY COMPLETED WORKOUTS",
// "SETTINGS & NOTIFICATIONS", "IMPORT SCHEDULED WEEKS") used to truncate
// with "..." at narrow phone widths, since the space left for the title
// between the back button and the right-side spacer is genuinely too
// narrow for it at the fixed 20px size. Rather than guess at a breakpoint,
// this reuses the exact "measure the real rendered width, shrink the font
// one pixel at a time until it fits" mechanism the WOD/COW video thumbnails
// already established (videoThumbnailShared.ts) -- the title only ever
// shrinks when it genuinely doesn't fit the real, measured space, so a
// short title, or any title on a wider screen with real room to spare,
// renders at the exact same 20px it always has.
const TITLE_DEFAULT_FONT_SIZE = 20;
const TITLE_MIN_FONT_SIZE = 13;
const TITLE_LETTER_SPACING = 1;
// A small safety margin below the real measured available width -- canvas
// measureText and the browser's own text layout can disagree by a pixel or
// two for this condensed, all-caps font, and a title that "just barely
// fits" by measurement alone was confirmed, directly, to still truncate by
// a hair in the real, rendered header without this margin.
const TITLE_FIT_SAFETY_MARGIN = 6;

type Props = {
  title: string;
  onBack: () => void;
  backTestID?: string;
  // Overrides the "BACK" text — used where a screen can be reached from more
  // than one place and it's worth naming the specific destination (e.g. a
  // movement opened from a workout shows "BACK TO WORKOUT" instead of a
  // plain "BACK" that doesn't say where it's actually going).
  backLabel?: string;
  // A small line under the title, same gold/condensed-caps treatment as
  // AppTopBar's own subtitle — e.g. Doc's Group Chat's "X IN THE CHAT"
  // presence line. Omit for the plain single-line header every other screen
  // uses.
  subtitle?: string;
  // Replaces the header's fixed right-side spacer with a real control (e.g.
  // an admin-only ellipsis) — same width footprint either way, so the title
  // stays centered whether or not this is passed.
  rightElement?: React.ReactNode;
};

// Standard header for every full-screen modal that isn't a main tab: a clear
// chevron + "BACK" control (top left) instead of a bare X, per the app-wide
// rule that nothing should be closeable only by an ambiguous discard tap.
export function ModalHeader({ title, onBack, backTestID, backLabel, subtitle, rightElement }: Props) {
  const [titleWrapWidth, setTitleWrapWidth] = useState(0);
  const [titleFontSize, setTitleFontSize] = useState(TITLE_DEFAULT_FONT_SIZE);

  useEffect(() => {
    if (!titleWrapWidth || !title) {
      setTitleFontSize(TITLE_DEFAULT_FONT_SIZE);
      return undefined;
    }
    return whenFontsReady(() => {
      const ctx = getMeasureCtx();
      if (!ctx) {
        // No DOM canvas to measure against (native) -- this app's own real
        // target, and the only platform this house's suite ever verifies,
        // is web, where the measured path below always runs instead.
        setTitleFontSize(TITLE_DEFAULT_FONT_SIZE);
        return;
      }
      const maxWidth = titleWrapWidth - TITLE_FIT_SAFETY_MARGIN;
      setTitleFontSize(
        fitTextWidth(ctx, title, fonts.headline, TITLE_DEFAULT_FONT_SIZE, TITLE_MIN_FONT_SIZE, maxWidth, TITLE_LETTER_SPACING)
      );
    });
  }, [titleWrapWidth, title]);

  return (
    <View style={styles.header}>
      <AppPressable onPress={onBack} hitSlop={8} style={styles.backButton} testID={backTestID ?? 'modal-back'}>
        <Ionicons name="chevron-back" size={22} color={colors.text} />
        <Text style={styles.backText} numberOfLines={1}>
          {backLabel ?? 'BACK'}
        </Text>
      </AppPressable>
      <View style={styles.titleWrap} onLayout={(e) => setTitleWrapWidth(e.nativeEvent.layout.width)}>
        <Text
          style={[styles.title, { fontSize: titleFontSize }]}
          numberOfLines={1}
          ellipsizeMode="clip"
          testID="modal-header-title"
        >
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      <View style={styles.spacer}>{rightElement}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    marginBottom: 16,
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 84,
  },
  backText: {
    color: colors.text,
    fontFamily: fonts.labelSemiBold,
    fontSize: 13,
    letterSpacing: 0.5,
    marginLeft: 2,
  },
  titleWrap: {
    flex: 1,
    alignItems: 'center',
  },
  title: {
    textAlign: 'center',
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 20,
    letterSpacing: 1,
  },
  subtitle: {
    color: colors.gold,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    letterSpacing: 1.5,
    marginTop: 2,
  },
  spacer: {
    width: 84,
    alignItems: 'flex-end',
  },
});

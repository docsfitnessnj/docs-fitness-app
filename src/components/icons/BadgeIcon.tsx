import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { BadgeId } from '../../data/badges';
import { colors, fonts } from '../../theme';

// SMALL ROUND -- the real Doc's Fitness kettlewave mark, never a generic
// icon-font kettlebell, for LEGACY's own icon face. kettlewave-filled.png
// (not kettlewave-green.png) by design: both are the identical 219x311
// shape, but the FILLED silhouette reads clearly at every badge size this
// app actually renders (44px profile/Trophy Case, 18px inline next to a
// post author's name), confirmed directly by rendering both at real size
// before picking -- the thin-stroke outline blurs into an illegible blob
// at 18px, the solid silhouette doesn't. Its own real ink is pure white
// (confirmed by direct pixel sample, the same "check the pixels, don't
// assume from the filename" lesson this house already learned from
// badge-black.png/badge-white.png) -- irrelevant here, since `tintColor`
// floods every non-transparent pixel to the given color regardless of the
// asset's own native ink, the exact same two-state (earned/unearned)
// recolor every OTHER badge glyph already gets for free via an icon
// font's own `color` prop.
const LEGACY_MARK_SOURCE = require('../../../assets/brand/kettlewave-filled.png');
// The real committed asset's own aspect ratio (cropped tight to its
// bounding box, 219x311 -- the same ratio KettlewaveMark.tsx's own
// ASPECT_RATIO constant already uses for the outline variant) -- used to
// size the width from a given height without distorting the mark.
const LEGACY_MARK_ASPECT_RATIO = 219 / 311;

type Props = {
  id: BadgeId;
  // Earned badges render gold; unearned render as flat gray silhouettes.
  earned: boolean;
  size?: number;
  // COW CHAMP only — total wins, for the "x2"/"x3" stack count. One win
  // shows no count at all, just the badge, same as every other permanent.
  count?: number;
  // LEGACY only — the member's current milestone (50/100/250/500/750/1000).
  // The number itself IS the glyph (Round 45), the same text-glyph pattern
  // DAY ONE DOUG already uses, just dynamic instead of a fixed "D1D".
  legacyMilestone?: number;
};

// Thin tally marks (four uprights + a diagonal strike) drawn from plain
// Views — matches the app's line-art icon language without needing an
// icon-font glyph that doesn't exist for "chalk tally marks."
//
// Round 42: the strike now runs a true corner-to-corner diagonal across
// the whole tally span (top-left of the first upright to bottom-right of
// the last) instead of a short bar through the center, which read like
// letters. A bar sized to exactly the bounding box's own diagonal length
// and centered inside that box reaches both corners by construction once
// rotated by the box's own diagonal angle — rotating about an element's
// center never moves the center, so there's nothing to hand-tune per
// size; the geometry is exact at any `size`.
function TallyMarks({ color, size }: { color: string; size: number }) {
  const strokeW = Math.max(2, size * 0.12);
  const strokeH = size * 0.62;
  const gap = size * 0.13;
  const totalW = 4 * strokeW + 3 * gap;
  const diagonalLength = Math.sqrt(totalW * totalW + strokeH * strokeH);
  const angleDeg = (Math.atan2(strokeH, totalW) * 180) / Math.PI;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: totalW, height: strokeH }} testID="tally-marks-box">
        <View style={{ flexDirection: 'row', alignItems: 'center', height: strokeH }}>
          {[0, 1, 2, 3].map((i) => (
            <View
              key={i}
              testID={`tally-upright-${i}`}
              style={{
                width: strokeW,
                height: strokeH,
                backgroundColor: color,
                borderRadius: strokeW / 2,
                marginLeft: i === 0 ? 0 : gap,
              }}
            />
          ))}
        </View>
        <View
          testID="tally-strike"
          style={{
            position: 'absolute',
            top: (strokeH - strokeW) / 2,
            left: (totalW - diagonalLength) / 2,
            width: diagonalLength,
            height: strokeW,
            backgroundColor: color,
            borderRadius: strokeW / 2,
            transform: [{ rotate: `${angleDeg}deg` }],
          }}
        />
      </View>
    </View>
  );
}

function BadgeGlyph({
  id,
  color,
  size,
  legacyMilestone,
}: {
  id: BadgeId;
  color: string;
  size: number;
  legacyMilestone?: number;
}) {
  switch (id) {
    case 'crew':
      return <Ionicons name="boat-outline" size={size} color={color} />;
    case 'founding_50':
      return (
        <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
          <MaterialCommunityIcons
            name="crown-outline"
            size={size * 0.4}
            color={color}
            style={{ position: 'absolute', top: -size * 0.08 }}
          />
          <Text
            style={{
              position: 'absolute',
              top: size * 0.34,
              fontFamily: fonts.headline,
              fontSize: size * 0.44,
              color,
              letterSpacing: 0.5,
            }}
          >
            50
          </Text>
        </View>
      );
    case 'joker':
      return <MaterialCommunityIcons name="cards-playing-outline" size={size} color={color} />;
    case 'cow_champ':
      return <MaterialCommunityIcons name="crown" size={size} color={color} />;
    case 'on_fire':
      return <Ionicons name="flame-outline" size={size} color={color} />;
    case 'cow_killer':
      return <MaterialCommunityIcons name="cow" size={size} color={color} />;
    case 'the_regular':
      return <TallyMarks color={color} size={size} />;
    case 'day_one_doug':
      return (
        <Text style={{ fontFamily: fonts.headline, fontSize: size * 0.58, color, letterSpacing: 0.5 }}>D1D</Text>
      );
    case 'upstairs':
      return <MaterialCommunityIcons name="stairs" size={size} color={color} />;
    case 'legacy': {
      const markHeight = size * 0.38;
      return (
        <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
          <Image
            testID="badge-legacy-icon"
            source={LEGACY_MARK_SOURCE}
            resizeMode="contain"
            tintColor={color}
            style={{
              position: 'absolute',
              top: -size * 0.06,
              width: markHeight * LEGACY_MARK_ASPECT_RATIO,
              height: markHeight,
            }}
          />
          <Text
            testID="badge-legacy-glyph"
            style={{
              position: 'absolute',
              top: size * 0.4,
              fontFamily: fonts.headline,
              fontSize: size * (legacyMilestone && legacyMilestone >= 1000 ? 0.32 : 0.42),
              color,
              letterSpacing: 0.5,
            }}
          >
            {legacyMilestone ? String(legacyMilestone) : ''}
          </Text>
        </View>
      );
    }
    case 'hundred_down':
      return (
        <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
          <MaterialCommunityIcons name="kettlebell" size={size} color={color} />
          <Text
            style={{
              position: 'absolute',
              top: size * 0.34,
              fontFamily: fonts.labelBold,
              fontSize: size * 0.24,
              color,
            }}
          >
            100
          </Text>
        </View>
      );
    default:
      return null;
  }
}

// A badge glyph inside its circular frame — gold fill/border when earned,
// gray hairline silhouette when not. Used both inline (small, next to a
// name) and large (profile grid, Trophy Case, detail modal).
export function BadgeIcon({ id, earned, size = 36, count, legacyMilestone }: Props) {
  const showCount = earned && !!count && count > 1;
  return (
    <View style={{ width: size, height: size }}>
      <View
        style={[
          styles.frame,
          { width: size, height: size, borderRadius: size / 2 },
          earned ? styles.frameEarned : styles.frameUnearned,
        ]}
      >
        <BadgeGlyph
          id={id}
          color={earned ? colors.greenDeep : colors.textMuted}
          size={size * 0.72}
          legacyMilestone={legacyMilestone}
        />
      </View>
      {showCount && (
        <View
          style={[
            styles.countPill,
            { paddingHorizontal: Math.max(3, size * 0.1), paddingVertical: Math.max(1, size * 0.02) },
          ]}
        >
          <Text style={[styles.countPillText, { fontSize: Math.max(8, size * 0.24) }]}>x{count}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  frameEarned: {
    backgroundColor: colors.gold,
    borderColor: colors.gold,
  },
  frameUnearned: {
    backgroundColor: colors.background,
    borderColor: colors.hairline,
  },
  countPill: {
    position: 'absolute',
    right: -4,
    bottom: -4,
    backgroundColor: colors.greenDeep,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.gold,
  },
  countPillText: {
    color: colors.gold,
    fontFamily: fonts.labelBold,
    letterSpacing: 0.3,
  },
});

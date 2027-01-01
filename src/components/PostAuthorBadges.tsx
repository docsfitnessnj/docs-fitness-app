import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppPressable } from './AppPressable';
import { BadgeIcon } from './icons/BadgeIcon';
import { BadgeId, INLINE_BADGE_CAP } from '../data/badges';
import { useBadges } from '../context/BadgeContext';
import { openBadgeBubble } from '../lib/badgeBubble';
import { preventBlurOnPress } from '../lib/preventBlurOnPress';
import { colors, fonts } from '../theme';

const INLINE_SIZE = 18;
const INLINE_GAP = 3;
const FITTED_GAP = 2;
const SMALLEST_SIZE = 13;
const OVERFLOW_WIDTH = 20;
// The row is small, so it takes taps a little above and below itself too.
const TAP_ROOM = 9;

// The biggest badges that fit in `width`, and how many of them. Badges get a
// little smaller first; only when that is not enough do some move into "+N".
function fitBadges(count: number, width: number): { size: number; shown: number } {
  for (let shown = Math.min(count, INLINE_BADGE_CAP); shown > 0; shown--) {
    const more = count > shown ? OVERFLOW_WIDTH + FITTED_GAP : 0;
    const size = Math.min(INLINE_SIZE, Math.floor((width - more - FITTED_GAP * (shown - 1)) / shown));
    if (size >= SMALLEST_SIZE) return { size, shown };
  }
  return { size: INLINE_SIZE, shown: 0 };
}

// Small badge row next to an author's name on a post or comment — earned
// badges only (never unearned/gray here), THE JOKER first, then currently-
// held weeklies, then permanent milestones, capped with a +N overflow.
//
// A tap opens BadgeBubble with every badge this person holds.
//
// `exclude` lets a specific display context drop a badge from just its own
// row (e.g. the status banner hiding Day One Doug, which assumes a first
// workout that a brand-new Crew member hasn't necessarily logged yet) —
// the badge itself stays fully earned and still shows everywhere else this
// component is used unfiltered.
//
// `authorId` — CHECKPOINT 8 TUNE UP 8, item 10. Pass the author's real
// account id whenever the caller has one (every post/comment/chat message
// does) so CREW and FOUNDING 50 resolve from the real, shared server facts
// for THIS author specifically, not just for the signed-in member. Safe
// to omit (an older render that genuinely has no id yet), it just means
// those two badges can't show for someone else in that one render.
//
// `fitWidth` is the room there is, in px, for a place that must stay on one
// line (the status banner). Left out, the row is as wide as it needs to be.
export function PostAuthorBadges({
  author,
  authorId,
  exclude,
  fitWidth,
}: {
  author: string;
  authorId?: string;
  exclude?: BadgeId[];
  fitWidth?: number;
}) {
  const { getBadgesForAuthor, getCowChampCount, getLegacyMilestone, ensureAuthorAccessKnown } = useBadges();

  useEffect(() => {
    if (authorId) ensureAuthorAccessKnown(authorId);
  }, [authorId, ensureAuthorAccessKnown]);

  const ids = exclude
    ? getBadgesForAuthor(author, authorId).filter((id) => !exclude.includes(id))
    : getBadgesForAuthor(author, authorId);

  if (ids.length === 0) return null;

  const fit = fitWidth === undefined ? null : fitBadges(ids.length, fitWidth);
  const size = fit?.size ?? INLINE_SIZE;
  const shown = ids.slice(0, fit?.shown ?? INLINE_BADGE_CAP);
  const overflow = ids.length - shown.length;

  return (
    <AppPressable
      style={[styles.row, fit && styles.rowFitted]}
      onPress={(e) => {
        e.stopPropagation();
        const { left, right, top, bottom } = (e.currentTarget as any).getBoundingClientRect();
        openBadgeBubble({ author, authorId, row: { left, right, top: top + TAP_ROOM, bottom: bottom - TAP_ROOM } });
      }}
      {...preventBlurOnPress}
      accessibilityRole="button"
      accessibilityLabel={`See every badge ${author} holds`}
      testID="author-badges"
    >
      {shown.map((id: BadgeId) => (
        <BadgeIcon
          key={id}
          id={id}
          earned
          size={size}
          count={id === 'cow_champ' ? getCowChampCount(author) : undefined}
          legacyMilestone={id === 'legacy' ? getLegacyMilestone(author) : undefined}
        />
      ))}
      {overflow > 0 && (
        <View style={[styles.overflow, fit && styles.overflowFitted]}>
          <Text style={styles.overflowText}>+{overflow}</Text>
        </View>
      )}
    </AppPressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: INLINE_GAP,
    marginLeft: 6,
    paddingVertical: TAP_ROOM,
    marginVertical: -TAP_ROOM,
  },
  rowFitted: {
    gap: FITTED_GAP,
    marginLeft: 0,
  },
  overflowFitted: {
    width: OVERFLOW_WIDTH,
    paddingHorizontal: 0,
  },
  overflow: {
    backgroundColor: colors.background,
    borderRadius: 9,
    paddingHorizontal: 5,
    height: INLINE_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overflowText: {
    color: colors.textMuted,
    fontFamily: fonts.labelBold,
    fontSize: 10,
  },
});

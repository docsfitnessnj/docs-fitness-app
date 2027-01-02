import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppModal } from './AppModal';
import { AppPressable } from './AppPressable';
import { BadgeDetailModal } from './BadgeDetailModal';
import { BadgeIcon } from './icons/BadgeIcon';
import { useAuth } from '../context/AuthContext';
import { useBadges } from '../context/BadgeContext';
import { useDisplayName } from '../context/ProfileContext';
import { BADGE_MAP, BadgeId, MEMBERSHIP_DISPLAY_ORDER, PERMANENT_DISPLAY_ORDER, WEEKLY_DISPLAY_ORDER } from '../data/badges';
import { BadgeBubbleTarget, useBadgeBubbleState } from '../lib/badgeBubble';
import { preventBlurOnPress } from '../lib/preventBlurOnPress';
import { useClosePostDetail } from '../lib/postDetailModal';
import { colors, fonts } from '../theme';

const TROPHY_CASE_ORDER = [...MEMBERSHIP_DISPLAY_ORDER, ...PERMANENT_DISPLAY_ORDER, ...WEEKLY_DISPLAY_ORDER];
const EDGE = 10; // closest the bubble comes to the side of the screen
const GAP = 9; // between the bubble and the badges, where the pointer is
const POINTER = 14;
// A finger that moved further than this was scrolling, not tapping.
const TAP_SLOP = 10;

type Detail = { badgeId: BadgeId; author: string; authorId?: string };

// One for the whole app, so a badge row carries none of this.
export function BadgeBubble() {
  const [target, setTarget] = useBadgeBubbleState();
  const [detail, setDetail] = useState<Detail | null>(null);
  const bubble = useRef<any>(null);
  const isOpen = useRef(false);
  isOpen.current = !!target;
  // A tapped notification's screen must not open behind it.
  useClosePostDetail(() => {
    setTarget(null);
    setDetail(null);
  });

  // There is no cover behind the bubble, so the page under it still scrolls.
  // A tap anywhere else only closes it. Attached once: adding a touch
  // listener makes Safari restyle the whole page.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const start = { x: 0, y: 0 };
    const close = () => {
      isOpen.current = false;
      setTarget(null);
    };
    const outside = (e: Event) => isOpen.current && !bubble.current?.contains(e.target as Node);
    const onTouchStart = (e: TouchEvent) => {
      start.x = e.touches[0].clientX;
      start.y = e.touches[0].clientY;
    };
    const onTouchEnd = (e: TouchEvent) => {
      const end = e.changedTouches[0];
      if (!outside(e) || Math.hypot(end.clientX - start.x, end.clientY - start.y) > TAP_SLOP) return;
      // No click follows, so what is under the finger is not tapped.
      if (e.cancelable) e.preventDefault();
      close();
    };
    const onClick = (e: MouseEvent) => {
      if (!outside(e)) return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    const onMove = () => isOpen.current && close();
    document.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
    document.addEventListener('touchend', onTouchEnd, { capture: true, passive: false });
    document.addEventListener('click', onClick, true);
    document.addEventListener('scroll', onMove, { capture: true, passive: true });
    window.addEventListener('resize', onMove);
    return () => {
      document.removeEventListener('touchstart', onTouchStart, true);
      document.removeEventListener('touchend', onTouchEnd, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
    };
  }, [setTarget]);

  return (
    <>
      {target && (
        <OpenBubble
          target={target}
          bubble={bubble}
          onPick={(badgeId) => {
            setDetail({ badgeId, author: target.author, authorId: target.authorId });
            setTarget(null);
          }}
        />
      )}
      {detail && <Detail {...detail} onClose={() => setDetail(null)} />}
    </>
  );
}

function OpenBubble({
  target,
  bubble,
  onPick,
}: {
  target: BadgeBubbleTarget;
  bubble: React.RefObject<any>;
  onPick: (id: BadgeId) => void;
}) {
  const { author, authorId, row } = target;
  const { getBadgesForAuthor, getCowChampCount, getLegacyMilestone } = useBadges();
  const [place, setPlace] = useState<{ left: number; top: number; pointer: number; below: boolean } | null>(null);
  const held = getBadgesForAuthor(author, authorId);
  const ids = TROPHY_CASE_ORDER.filter((id) => held.includes(id));

  useLayoutEffect(() => {
    const box = bubble.current?.getBoundingClientRect();
    const layer = bubble.current?.parentElement?.getBoundingClientRect();
    if (!box || !layer) return;
    const middle = (row.left + row.right) / 2 - layer.left;
    const left = Math.max(EDGE, Math.min(middle - box.width / 2, layer.width - EDGE - box.width));
    const above = row.top - layer.top - GAP - box.height;
    const below = above < EDGE;
    const top = below ? row.bottom - layer.top + GAP : above;
    setPlace({
      left,
      // Only matters on a screen too short for either side.
      top: Math.max(EDGE, Math.min(top, layer.height - EDGE - box.height)),
      pointer: Math.max(18, Math.min(middle - left, box.width - 18)) - POINTER / 2,
      below,
    });
  }, [bubble, row, ids.length]);

  return (
    <AppModal visible transparent animationType="none" passTouches>
      <View
        ref={bubble}
        style={[styles.bubble, place ? { left: place.left, top: place.top } : styles.measuring]}
        testID="badge-bubble"
      >
        {place && (
          <View
            style={[styles.pointer, { left: place.pointer }, place.below ? styles.pointerUp : styles.pointerDown]}
            testID="badge-bubble-pointer"
          />
        )}
        {ids.map((id) => (
          <AppPressable
            key={id}
            style={styles.badge}
            onPress={() => onPick(id)}
            {...preventBlurOnPress}
            accessibilityRole="button"
            testID={`badge-bubble-${id}`}
          >
            <BadgeIcon
              id={id}
              earned
              size={26}
              count={id === 'cow_champ' ? getCowChampCount(author) : undefined}
              legacyMilestone={id === 'legacy' ? getLegacyMilestone(author) : undefined}
            />
            <Text style={styles.badgeName}>{BADGE_MAP[id].name}</Text>
          </AppPressable>
        ))}
      </View>
    </AppModal>
  );
}

function Detail({ badgeId, author, authorId, onClose }: Detail & { onClose: () => void }) {
  const { getLegacyMilestone } = useBadges();
  const { user } = useAuth();
  const displayName = useDisplayName();
  return (
    <BadgeDetailModal
      badgeId={badgeId}
      earned
      onClose={onClose}
      legacyMilestone={badgeId === 'legacy' ? getLegacyMilestone(author) : undefined}
      mine={authorId ? authorId === user?.id : author === displayName}
    />
  );
}

const styles = StyleSheet.create({
  bubble: {
    position: 'absolute',
    maxWidth: 340,
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.gold,
    borderRadius: 14,
    padding: 6,
    boxShadow: '0px 6px 20px rgba(18,33,28,0.28)',
  },
  measuring: {
    left: EDGE,
    top: 0,
    // Leaves the other side its margin too, so the width does not change.
    marginRight: EDGE,
    opacity: 0,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 7,
    paddingVertical: 7,
  },
  badgeName: {
    color: colors.text,
    fontFamily: fonts.labelSemiBold,
    fontSize: 14,
    letterSpacing: 0.5,
  },
  pointer: {
    position: 'absolute',
    width: POINTER,
    height: POINTER,
    backgroundColor: colors.card,
    borderColor: colors.gold,
    transform: [{ rotate: '45deg' }],
  },
  pointerDown: {
    bottom: -POINTER / 2 - 0.5,
    borderRightWidth: 1,
    borderBottomWidth: 1,
  },
  pointerUp: {
    top: -POINTER / 2 - 0.5,
    borderLeftWidth: 1,
    borderTopWidth: 1,
  },
});

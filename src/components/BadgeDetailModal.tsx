import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppModal } from './AppModal';
import { AppPressable } from './AppPressable';
import { BadgeIcon } from './icons/BadgeIcon';
import { ExternalLinkPressable } from './ExternalLinkPressable';
import { BadgeId, BADGE_MAP } from '../data/badges';
import { DECK_JOKER_BUTTON_LABEL, DECK_PHONE_BREAK_LINE, DECK_STORE_URL } from '../data/deckPricing';
import { useBadges } from '../context/BadgeContext';
import { useDisplayName } from '../context/ProfileContext';
import { openCompletionShareCard } from '../lib/completionShareCard';
import { colors, fonts } from '../theme';

type Props = {
  badgeId: BadgeId | null;
  earned: boolean;
  onClose: () => void;
  // Only wired up when this modal can actually route to Message Doc (i.e.
  // from the Trophy Case) — omit it (e.g. from the Profile grid) and the
  // Joker's verify button just isn't shown.
  onVerifyJoker?: () => void;
  // LEGACY only — see BadgeIcon.tsx's own Props comment.
  legacyMilestone?: number;
  // The signed in member's own badges. Only then can an earned one be shared.
  mine: boolean;
};

// Tap-to-inspect for any badge, earned or not — the whole reason the unearned
// ones render as gray silhouettes instead of disappearing: this modal is
// what tells you how to go earn one.
export function BadgeDetailModal({ badgeId, earned, onClose, onVerifyJoker, legacyMilestone, mine }: Props) {
  const badges = useBadges();
  const displayName = useDisplayName();
  if (!badgeId) return null;
  const def = BADGE_MAP[badgeId];

  return (
    <AppModal visible transparent animationType="fade" onRequestClose={onClose}>
      {/* Round 25: escape-hatch audit — tapping the dimmed backdrop
          dismisses too, same as every other small popup in the app now.
          The X already existed; this just adds the second path. */}
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.card} onPress={() => {}}>
          <Pressable onPress={onClose} hitSlop={8} style={styles.closeButton} testID="badge-detail-close">
            <Text style={styles.closeText}>✕</Text>
          </Pressable>

          <BadgeIcon id={badgeId} earned={earned} size={72} legacyMilestone={legacyMilestone} />
          <Text style={styles.name}>{def.name}</Text>
          <Text style={styles.kindLabel}>{def.kind === 'permanent' ? 'PERMANENT BADGE' : 'WEEKLY BADGE'}</Text>
          <Text style={styles.description}>{def.description}</Text>

          {mine && earned && (
            <AppPressable
              style={styles.shareButton}
              onPress={() =>
                openCompletionShareCard({
                  kind: 'badge',
                  badgeId,
                  memberName: displayName,
                  legacyMilestone: badges.legacyMilestone,
                  cowChampCount: badges.cowChampCount,
                  date: new Date(badges.getMyBadgeEarnedAt(badgeId) ?? Date.now()),
                })
              }
              testID="badge-detail-share"
            >
              <Text style={styles.shareButtonText}>SHARE</Text>
            </AppPressable>
          )}

          {badgeId === 'joker' && (
            <View style={styles.jokerBlock}>
              <Text style={styles.jokerPrompt}>Own the physical Deck of WODs? Send Doc a photo to verify.</Text>
              {onVerifyJoker && (
                <Pressable style={styles.verifyButton} onPress={onVerifyJoker} testID="verify-ownership-button">
                  <Text style={styles.verifyButtonText}>VERIFY OWNERSHIP</Text>
                </Pressable>
              )}
              {/* STABILITY ROUND, owner decision: the price is gone, and
                  the button now comes first -- the supporting line
                  (reworded in parentheses) sits directly below it
                  instead of above a price that no longer shows -- see
                  deckPricing.ts. */}
              <ExternalLinkPressable
                href={DECK_STORE_URL}
                style={styles.getDeckButton}
                testID="get-the-deck-button"
              >
                <Text style={styles.getDeckButtonText}>{DECK_JOKER_BUTTON_LABEL}</Text>
              </ExternalLinkPressable>
              <Text style={styles.phoneBreakLine} testID="deck-phone-break-line">
                {DECK_PHONE_BREAK_LINE}
              </Text>
            </View>
          )}
        </Pressable>
      </Pressable>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(18,33,28,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: colors.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.hairline,
    paddingVertical: 28,
    paddingHorizontal: 24,
    alignItems: 'center',
  },
  closeButton: {
    position: 'absolute',
    top: 14,
    right: 16,
  },
  closeText: {
    color: colors.textMuted,
    fontSize: 16,
  },
  name: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 26,
    letterSpacing: 0.5,
    marginTop: 14,
    textAlign: 'center',
  },
  kindLabel: {
    color: colors.gold,
    fontFamily: fonts.labelBold,
    fontSize: 11,
    letterSpacing: 1.5,
    marginTop: 4,
  },
  description: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginTop: 12,
  },
  // The celebration pop up's own SHARE button.
  shareButton: {
    alignSelf: 'stretch',
    alignItems: 'center',
    backgroundColor: colors.gold,
    borderColor: colors.gold,
    borderWidth: 1.5,
    borderRadius: 10,
    paddingVertical: 14,
    marginTop: 22,
  },
  shareButtonText: {
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 15,
    letterSpacing: 1.5,
  },
  jokerBlock: {
    width: '100%',
    marginTop: 20,
    paddingTop: 18,
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
    alignItems: 'center',
  },
  jokerPrompt: {
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
    marginBottom: 14,
  },
  verifyButton: {
    width: '100%',
    backgroundColor: colors.green,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 10,
  },
  verifyButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  // STABILITY ROUND: now the line BELOW the button -- same muted body
  // style, same gap it already carried (this file's own convention
  // already matched the other three).
  phoneBreakLine: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
    textAlign: 'center',
    marginTop: 10,
  },
  // STABILITY ROUND: this button directly follows verifyButton now
  // (whose own marginBottom:10 already provides part of the gap) -- the
  // added marginTop here replicates the price block's own old
  // marginTop:4 plus the breathing room it used to sit in.
  getDeckButton: {
    width: '100%',
    borderWidth: 1.5,
    borderColor: colors.gold,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 10,
  },
  getDeckButtonText: {
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
});

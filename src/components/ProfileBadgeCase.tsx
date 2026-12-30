import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BadgeDetailModal } from './BadgeDetailModal';
import { BadgeIcon } from './icons/BadgeIcon';
import { BADGE_MAP, BadgeId, permanentDisplayOrder, WEEKLY_DISPLAY_ORDER } from '../data/badges';
import { useBadges } from '../context/BadgeContext';
import { useFoundingFifty } from '../context/FoundingFiftyContext';
import { useDisplayName } from '../context/ProfileContext';
import { colors, fonts } from '../theme';

// All badges, earned in gold, unearned as gray silhouettes — tapping any of
// them (earned or not) opens the name + description, so the grays double as
// an ad for how to earn them.
//
// `authorName`, when passed, renders another member's own Trophy Case
// instead of the signed-in member's own (ProfileScreen's read-only "viewing
// member X" mode, reached from a search MEMBERS result) — `getBadgesForAuthor`
// already supports any display name, not just the current member's, since
// `grants` is a single app-wide query, not a per-member one. `authorId` goes
// with it: CREW and FOUNDING 50 can only be looked up by account.
export function ProfileBadgeCase({ authorName, authorId }: { authorName?: string; authorId?: string } = {}) {
  const { myBadgeIds, getBadgesForAuthor, getLegacyMilestone, ensureAuthorAccessKnown } = useBadges();
  const founding50 = useFoundingFifty();
  const displayName = useDisplayName();
  const [selected, setSelected] = useState<BadgeId | null>(null);
  useEffect(() => {
    if (authorId) ensureAuthorAccessKnown(authorId);
  }, [authorId, ensureAuthorAccessKnown]);
  const earnedSet = new Set(authorName ? getBadgesForAuthor(authorName, authorId) : myBadgeIds);
  const nameForBadges = authorName ?? displayName;
  const permanentIds = permanentDisplayOrder(founding50.isLive || earnedSet.has('founding_50'), earnedSet.has('og'));

  return (
    <View style={styles.wrap}>
      <Text style={styles.heading}>TROPHY CASE</Text>
      <View style={styles.grid}>
        {[...permanentIds, ...WEEKLY_DISPLAY_ORDER].map((id) => {
          const def = BADGE_MAP[id];
          const earned = earnedSet.has(def.id);
          return (
            <Pressable
              key={def.id}
              style={styles.cell}
              onPress={() => setSelected(def.id)}
              testID={`profile-badge-${def.id}`}
            >
              <BadgeIcon
                id={def.id}
                earned={earned}
                size={62}
                legacyMilestone={def.id === 'legacy' ? getLegacyMilestone(nameForBadges) : undefined}
              />
              <Text style={[styles.cellLabel, !earned && styles.cellLabelUnearned]} numberOfLines={2}>
                {def.name}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <BadgeDetailModal
        badgeId={selected}
        earned={selected ? earnedSet.has(selected) : false}
        onClose={() => setSelected(null)}
        legacyMilestone={selected === 'legacy' ? getLegacyMilestone(nameForBadges) : undefined}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    marginTop: 8,
    marginBottom: 24,
  },
  heading: {
    alignSelf: 'flex-start',
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 1,
    marginBottom: 12,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  cell: {
    width: '31%',
    alignItems: 'center',
    marginBottom: 16,
  },
  cellLabel: {
    color: colors.text,
    fontFamily: fonts.labelSemiBold,
    fontSize: 10,
    letterSpacing: 0.5,
    textAlign: 'center',
    marginTop: 6,
  },
  cellLabelUnearned: {
    color: colors.textMuted,
  },
});

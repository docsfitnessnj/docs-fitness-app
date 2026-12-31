import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ModalHeader } from '../components/ModalHeader';
import { BackendErrorNotice } from '../components/BackendErrorNotice';
import { AppPressable } from '../components/AppPressable';
import { BadgeDetailModal } from '../components/BadgeDetailModal';
import { BadgeIcon } from '../components/icons/BadgeIcon';
import { ExternalLinkPressable } from '../components/ExternalLinkPressable';
import { BADGE_MAP, BadgeId, MEMBERSHIP_DISPLAY_ORDER, permanentDisplayOrder, WEEKLY_DISPLAY_ORDER } from '../data/badges';
import { DECK_JOKER_BUTTON_LABEL, DECK_PHONE_BREAK_LINE, DECK_STORE_URL } from '../data/deckPricing';
import { HUNDRED_DOWN_TARGET, useBadges } from '../context/BadgeContext';
import { useFoundingFifty } from '../context/FoundingFiftyContext';
import { useMembership } from '../context/MembershipContext';
import { useDisplayName } from '../context/ProfileContext';
import { colors, fonts } from '../theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  onVerifyJoker: () => void;
};

const COUNT_WORDS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

function formatEarnedDate(ts: number): string {
  return new Date(ts)
    .toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    .toUpperCase();
}

export function TrophyCaseScreen({ visible, onClose, onVerifyJoker }: Props) {
  const badges = useBadges();
  const founding50 = useFoundingFifty();
  const { isAdmin } = useMembership();
  const displayName = useDisplayName();
  const earnedSet = new Set(badges.myBadgeIds);
  const [selected, setSelected] = useState<BadgeId | null>(null);

  if (!visible) return null;

  if (badges.error) {
    return (
      <View style={styles.container}>
        <ModalHeader title="THE TROPHY CASE" onBack={onClose} backTestID="close-trophy-case" />
        <BackendErrorNotice message={badges.error} />
      </View>
    );
  }

  const permanentIds = permanentDisplayOrder(founding50.isLive || earnedSet.has('founding_50'), earnedSet.has('og'));

  const permanentStatus = (id: BadgeId): string => {
    switch (id) {
      case 'founding_50': {
        const grantedAt = badges.getFoundingFiftyGrantedAt(displayName);
        return badges.foundingFiftyEarned && grantedAt ? `EARNED ${formatEarnedDate(grantedAt)}` : 'NOT YET EARNED';
      }
      case 'og':
        return badges.ogEarnedAt ? `EARNED ${formatEarnedDate(badges.ogEarnedAt)}` : 'NOT YET EARNED';
      case 'horizon':
        return badges.horizonEarnedAt ? `EARNED ${formatEarnedDate(badges.horizonEarnedAt)}` : 'NOT YET EARNED';
      case 'joker': {
        const grantedAt = badges.getJokerGrantedAt(displayName);
        return badges.jokerEarned && grantedAt ? `EARNED ${formatEarnedDate(grantedAt)}` : 'NOT YET EARNED';
      }
      case 'day_one_doug':
        return badges.dayOneDougEarned && badges.dayOneDougEarnedAt
          ? `EARNED ${formatEarnedDate(badges.dayOneDougEarnedAt)}`
          : 'LOG YOUR FIRST WORKOUT TO EARN THIS';
      case 'hundred_down':
        return badges.hundredDownEarned && badges.hundredDownEarnedAt
          ? `EARNED ${formatEarnedDate(badges.hundredDownEarnedAt)}`
          : `${badges.hundredDownCount} of ${HUNDRED_DOWN_TARGET} workouts`;
      case 'cow_champ': {
        if (!badges.cowChampEarned || !badges.cowChampEarnedAt) return 'NOT YET EARNED';
        const first = `EARNED ${formatEarnedDate(badges.cowChampEarnedAt)}`;
        return badges.cowChampCount > 1 ? `${first} · WON ${badges.cowChampCount} TIMES` : first;
      }
      case 'legacy':
        return badges.legacyEarned
          ? `LEGACY ${badges.legacyMilestone} · ${badges.legacyLifetimeCount} lifetime classes`
          : `${badges.legacyLifetimeCount} of 50 lifetime classes`;
      default:
        return '';
    }
  };

  const crewStatus = (): string =>
    badges.crewEarned ? "ACTIVE · YOU'RE ON THE BOAT" : 'JOIN THE CREW TO EARN THIS';

  const weeklyStatus = (id: BadgeId): string => {
    switch (id) {
      case 'on_fire':
        return `${badges.onFireProgress.count} of ${badges.onFireProgress.target} WODs this week`;
      case 'cow_killer':
        return badges.cowKillerEarned ? 'EARNED THIS WEEK' : 'NOT YET THIS WEEK';
      case 'the_regular':
        return `${badges.regularProgress.count} of ${badges.regularProgress.target} results posted this week`;
      case 'upstairs':
        return `${badges.upstairsProgress.count} of ${badges.upstairsProgress.target} classes booked this week`;
      default:
        return '';
    }
  };

  const renderCard = (id: BadgeId, status: string) => {
    const def = BADGE_MAP[id];
    const earned = earnedSet.has(id);
    return (
      <View key={id} style={styles.card} testID={`trophy-case-badge-${id}`}>
        <AppPressable style={styles.cardTopRow} onPress={() => setSelected(id)} testID={`trophy-case-open-${id}`}>
          <BadgeIcon
            id={id}
            earned={earned}
            size={60}
            count={id === 'cow_champ' ? badges.cowChampCount : undefined}
            legacyMilestone={id === 'legacy' ? badges.legacyMilestone : undefined}
          />
          <View style={styles.cardMain}>
            <Text style={styles.cardName}>{def.name}</Text>
            <Text style={styles.cardDescription}>{def.description}</Text>
            <Text style={[styles.cardStatus, earned && styles.cardStatusEarned]}>{status}</Text>
          </View>
        </AppPressable>

        {id === 'joker' && (
          <>
            {/* STABILITY ROUND, owner decision: the price block above this
                row is gone -- the divider that used to sit above IT now
                sits above this button row instead (jokerButtonRow, below),
                and the supporting line (reworded in parentheses) moves to
                directly below the row -- see deckPricing.ts. */}
            <View style={styles.jokerButtonRow}>
              <Pressable style={styles.verifyButton} onPress={onVerifyJoker} testID="verify-ownership-button">
                <Text style={styles.verifyButtonText}>VERIFY OWNERSHIP</Text>
              </Pressable>
              <ExternalLinkPressable
                href={DECK_STORE_URL}
                style={styles.getDeckButton}
                testID="get-the-deck-button"
              >
                <Text style={styles.getDeckButtonText}>{DECK_JOKER_BUTTON_LABEL}</Text>
              </ExternalLinkPressable>
            </View>
            <Text style={styles.jokerPhoneBreakLine} testID="deck-phone-break-line">
              {DECK_PHONE_BREAK_LINE}
            </Text>
          </>
        )}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <ModalHeader title="THE TROPHY CASE" onBack={onClose} backTestID="close-trophy-case" />

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Text style={styles.headline}>THE TROPHY CASE</Text>
        <Text style={styles.subtitle}>
          {COUNT_WORDS[MEMBERSHIP_DISPLAY_ORDER.length + permanentIds.length + WEEKLY_DISPLAY_ORDER.length] ??
            MEMBERSHIP_DISPLAY_ORDER.length + permanentIds.length + WEEKLY_DISPLAY_ORDER.length}{' '}
          badges. Earn them, wear them.
        </Text>

        <Text style={styles.sectionHeading}>MEMBERSHIP</Text>
        <Text style={styles.sectionNote}>Reflects your active membership. On while you have full access, off the moment you don't.</Text>
        {MEMBERSHIP_DISPLAY_ORDER.map((id) => renderCard(id, crewStatus()))}

        <Text style={[styles.sectionHeading, styles.sectionHeadingSpaced]}>PERMANENT</Text>
        {permanentIds.map((id) => renderCard(id, permanentStatus(id)))}

        <Text style={[styles.sectionHeading, styles.sectionHeadingSpaced]}>THIS WEEK</Text>
        <Text style={styles.sectionNote}>Weekly badges reset every Monday.</Text>
        {WEEKLY_DISPLAY_ORDER.map((id) => renderCard(id, weeklyStatus(id)))}

        {isAdmin && (
          <Pressable
            style={styles.devRecapButton}
            onPress={badges.previewMonthlyRecap}
            testID="preview-monthly-recap"
          >
            <Text style={styles.devRecapButtonText}>PREVIEW THIS MONTH'S RECAP (DEV)</Text>
          </Pressable>
        )}
      </ScrollView>

      <BadgeDetailModal
        badgeId={selected}
        earned={selected ? earnedSet.has(selected) : false}
        onClose={() => setSelected(null)}
        legacyMilestone={selected === 'legacy' ? badges.legacyMilestone : undefined}
        mine
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // No paddingTop here -- ScreenOverlay's own fill (topBasePadding={60})
  // provides it as a single additive source with the real top inset. See
  // AGENTS.md's "Web safe-area insets always report zero" writeup.
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  body: {
    paddingHorizontal: 20,
    paddingBottom: 40,
  },
  headline: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 30,
    letterSpacing: 0.5,
  },
  subtitle: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 14,
    marginTop: 3,
    marginBottom: 22,
  },
  sectionHeading: {
    color: colors.green,
    fontFamily: fonts.headline,
    fontSize: 18,
    letterSpacing: 1,
    marginBottom: 4,
  },
  sectionHeadingSpaced: {
    marginTop: 28,
  },
  sectionNote: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 12,
    marginBottom: 14,
  },
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
  },
  cardMain: {
    flex: 1,
  },
  cardName: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 18,
    letterSpacing: 0.5,
  },
  cardDescription: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
  cardStatus: {
    color: colors.textMuted,
    fontFamily: fonts.labelBold,
    fontSize: 11,
    letterSpacing: 0.5,
    marginTop: 6,
  },
  cardStatusEarned: {
    color: colors.gold,
  },
  // STABILITY ROUND: now the line BELOW the button row -- same muted
  // body style as every other entry point, a modest top gap under the
  // row it now follows.
  jokerPhoneBreakLine: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
    textAlign: 'center',
    marginTop: 10,
  },
  // STABILITY ROUND: the divider that used to sit above the (now-removed)
  // price block moves here instead, directly above this button row --
  // the one thing above these two buttons in this card now.
  jokerButtonRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
  },
  verifyButton: {
    flex: 1,
    backgroundColor: colors.green,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
  },
  verifyButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.8,
  },
  getDeckButton: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: colors.gold,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  getDeckButtonText: {
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.8,
  },
  devRecapButton: {
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.hairline,
    borderStyle: 'dashed',
    borderRadius: 10,
    paddingVertical: 12,
    marginTop: 16,
  },
  devRecapButtonText: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    letterSpacing: 1,
  },
});

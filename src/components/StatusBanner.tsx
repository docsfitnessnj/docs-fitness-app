import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { PostAuthorBadges } from './PostAuthorBadges';
import { StoryRing, useHasStoryRing } from './StoryRing';
import { useClassBookingData } from '../context/ClassBookingContext';
import { useMembership } from '../context/MembershipContext';
import { useDisplayName, useProfile } from '../context/ProfileContext';
import { useTour } from '../context/TourContext';
import { useSeesClassCard } from '../lib/useSeesClassCard';
import { openFullSchedule } from '../lib/scheduleModal';
import { openMemberships } from '../lib/membershipsModal';
import { colors, fonts } from '../theme';

// Pure display language layered on top of the existing access model — no
// new status concept, no new access rule. membership.fullContentAccess
// already IS the crew/dockside line (trial, online_paid, founding_50,
// in_person_unlimited, admin get it; online_free, ten_pack, drop_in don't),
// so this just reads that existing flag and gives it a name. There's no
// anonymous/guest state — everyone Dockside got there with an email.
//
// ACCESS ROUND follow-up, owner's own correction, final: the unified
// "CLASS BOOKING ONLY · NO DOC'S WODS" subtitle was wrong for a genuine
// online free member, who trains online and may never book a class at
// all — "class booking only" describes a Boathouse-door account, not
// someone training through the app. Split back into two real variants:
// 'online_free' (trained online, no active plan — "NO DOC'S WODS" alone)
// and 'booking_only' (a 10 Class Pack, a Drop In, or a guest who came in
// through BOOK YOUR CLASS — "CLASS BOOKING ONLY · NO DOC'S WODS"). A real
// Drop In purchase and a plain Boathouse guest both leave no persistent
// flag of their own (see MembershipContext's own tier-derivation comment)
// — both collapse to tier === 'online_free' exactly like a lapsed online
// member would, so `tier` alone can never tell them apart. `howTrain` is
// the one signal that still can — the identical disambiguator
// CommunityScreen's own isOnlineTier already established for this exact
// tier/howTrain ambiguity. "First time visitor" is the one variant kept
// separate from both — it's not a workout promise at all, just the real,
// unrelated "your first class is free" in-person offer.
type DocksideVariant = 'first_time' | 'online_free' | 'booking_only';

// "First time visitor" isn't its own tier — it's the same online_free tier
// as every other Dockside plan, told apart only by whether this account
// has ever actually trained here (started a trial) or booked/attended a
// class. That's deliberate: someone who lands from Instagram to book a
// class shouldn't see a membership pitch before they've ever set foot at
// the boathouse — see membership.hasEverTrialed and
// ClassBookingContext.hasEverBooked, which (unlike the live sessions
// map) keeps every booking ever made even after it's later cancelled.
function useDocksideVariant(): DocksideVariant {
  const { hasEverTrialed, hasActivePack, tier } = useMembership();
  const { hasEverBooked } = useClassBookingData();
  const { howTrain } = useProfile();

  // CHECKPOINT 8 TUNE UP 5, item 5 -- a member who already paid for a real
  // 10 Class Pack is never "first time," even before they've had an online
  // trial or booked their first class through the app: "your first class is
  // free" directly contradicts the real "X of 10 classes left" this same
  // screen already shows below it. A class pack always routes straight to
  // 'booking_only', the variant this file's own top comment already names
  // a class pack for.
  if (!hasEverTrialed && !hasEverBooked && !hasActivePack) return 'first_time';
  if (tier === 'online_free' && howTrain === 'online') return 'online_free';
  return 'booking_only';
}

export function StatusBanner() {
  const { fullContentAccess } = useMembership();
  const displayName = useDisplayName();
  const docksideVariant = useDocksideVariant();
  const seesClassCard = useSeesClassCard();
  const { registerTarget } = useTour();
  // The story ring sits beside the card, outside its border. The card gives
  // up some padding, and on a small phone a little type size, so it all stays
  // on one line.
  const hasRing = useHasStoryRing();
  const tight = useWindowDimensions().width < 400 && hasRing;
  const [badgeRoom, setBadgeRoom] = useState(0);

  if (fullContentAccess) {
    return (
      <View style={[styles.ringRow, styles.crewRow]}>
        <StoryRing />
        <View testID="crew-card" style={[styles.card, styles.crewCard, hasRing && styles.cardBesideRing]}>
          <Ionicons name="boat-outline" size={20} color={colors.green} />
          <View style={styles.textCol}>
            <Text style={[styles.crewTitle, tight && styles.titleTight]}>YOU'RE PART OF THE CREW</Text>
            <Text style={styles.crewSubtitle}>FULL ACCESS</Text>
          </View>
          <View style={styles.badgesWrap} onLayout={(e) => setBadgeRoom(e.nativeEvent.layout.width)}>
            {/* Day One Doug assumes a first workout already logged, which
                isn't true for someone who just joined — hidden from the
                banner only; it still earns and shows normally everywhere
                else (Trophy Case, profile, posts/comments). */}
            {badgeRoom > 0 && <PostAuthorBadges author={displayName} exclude={['day_one_doug']} fitWidth={badgeRoom} />}
          </View>
        </View>
      </View>
    );
  }

  const isFirstTime = docksideVariant === 'first_time';
  const subtitle = isFirstTime
    ? "YOUR FIRST CLASS AT DOC'S FITNESS IS FREE"
    : docksideVariant === 'online_free'
      ? "NO DOC'S WODS"
      : "CLASS BOOKING ONLY · NO DOC'S WODS";

  return (
    <View style={styles.docksideWrap}>
      <View style={[styles.ringRow, styles.docksideRow]}>
        <StoryRing />
        <View testID="dockside-card" style={[styles.card, styles.docksideCard, hasRing && styles.cardBesideRing]}>
          <Ionicons name="help-buoy-outline" size={20} color={colors.textMuted} />
          <View style={styles.docksideTextCol}>
            <Text style={[styles.docksideTitle, tight && styles.titleTight]}>YOU'RE DOCKSIDE</Text>
            <Text style={[styles.docksideSubtitle, tight && styles.docksideSubtitleTight]}>{subtitle}</Text>
          </View>
        </View>
      </View>
      {/* The class card right below has its own way to the full schedule, so
          a first time visitor who sees it gets the same button as everybody
          else here. */}
      {isFirstTime && !seesClassCard ? (
        <Pressable style={styles.joinButton} onPress={openFullSchedule} testID="status-banner-see-schedule">
          <Text style={styles.joinButtonText}>SEE SCHEDULE</Text>
        </Pressable>
      ) : (
        <Pressable
          ref={registerTarget('join-crew')}
          style={styles.joinButton}
          onPress={() => openMemberships('unlock')}
          testID="status-banner-join-crew"
        >
          <Text style={styles.joinButtonText}>JOIN THE CREW · GET FULL ACCESS TO THE APP</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  docksideWrap: {
    marginBottom: 16,
  },
  ringRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  crewRow: {
    marginBottom: 16,
  },
  docksideRow: {
    marginBottom: 10,
  },
  card: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    padding: 14,
    gap: 12,
  },
  docksideCard: {
    backgroundColor: colors.card,
    borderColor: colors.hairline,
  },
  crewCard: {
    backgroundColor: colors.card,
    borderColor: colors.green,
  },
  cardBesideRing: {
    paddingHorizontal: 10,
    gap: 7,
  },
  titleTight: {
    fontSize: 18,
  },
  docksideSubtitleTight: {
    fontSize: 12,
    letterSpacing: 0.4,
  },
  textCol: {
    flexShrink: 0,
  },
  docksideTextCol: {
    flex: 1,
  },
  docksideTitle: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 20,
    letterSpacing: 0.5,
  },
  docksideSubtitle: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 13,
    letterSpacing: 0.8,
    marginTop: 2,
  },
  crewTitle: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 20,
    letterSpacing: 0.5,
  },
  crewSubtitle: {
    color: colors.green,
    fontFamily: fonts.labelSemiBold,
    fontSize: 13,
    letterSpacing: 0.8,
    marginTop: 2,
  },
  badgesWrap: {
    flex: 1,
    alignItems: 'flex-end',
  },
  // No fixed/max height and no numberOfLines — the longer "JOIN THE CREW ·
  // GET FULL ACCESS TO THE APP" label wraps to a second line at phone width
  // instead of the button ever shrinking its type to fit one line.
  joinButton: {
    backgroundColor: colors.green,
    borderRadius: 10,
    paddingVertical: 14,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  joinButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 14,
    letterSpacing: 1,
    textAlign: 'center',
  },
});

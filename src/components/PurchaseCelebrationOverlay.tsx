import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ConfettiBurst } from './ConfettiBurst';
import { useMembership } from '../context/MembershipContext';
import { useSubscription } from '../context/SubscriptionContext';
import { useTour } from '../context/TourContext';
import { clearCheckoutRedirectPending } from '../lib/checkoutRedirectGate';
import { switchoverWelcomeLine } from '../lib/switchoverCheck';
import { colors, fonts } from '../theme';

type Props = {
  // Closes any nested screen/drawer still open behind the celebration and
  // jumps to the Community tab, so GET STARTED always lands there — even
  // when the purchase happened from deep inside the hamburger menu
  // (Memberships), not just fresh out of onboarding.
  onGetStarted?: () => void;
};

// Shown once, right after a real paid purchase (never the free trial, never
// Drop In — see MembershipContext's justPurchased flag). Blocks the app
// underneath until GET STARTED is tapped, so the spotlight tour (which
// starts as soon as the Community tab mounts) is only ever seen after this
// celebration is dismissed.
export function PurchaseCelebrationOverlay({ onGetStarted }: Props) {
  const { justPurchased, clearJustPurchased } = useMembership();
  const subscription = useSubscription();
  const tour = useTour();

  if (!justPurchased) return null;

  // SOMBLE SWITCHOVER ROUND: by the moment this celebration shows,
  // notifyCheckoutSuccess() has already confirmed the real subscription
  // row is fresh (checkoutRedirect.ts polls for exactly that before
  // calling it) -- so subscription.isSwitchover/trialEnd here are the
  // real, just-written values, not a stale read. switchoverWelcomeLine
  // returns null for a switchover member whose own paid_through was
  // already today/past (charged immediately, same as a plain signup), in
  // which case this correctly falls through to the ordinary subtitle.
  const switchoverLine = subscription.isSwitchover ? switchoverWelcomeLine(subscription.trialEnd?.toISOString() ?? null) : null;
  const subtitle = switchoverLine ?? "You're in. Time to get to work.";

  const handleGetStarted = () => {
    clearJustPurchased();
    // The one correct moment to lift the tour's checkout-redirect gate: the
    // celebration is being dismissed right now, by the member's own tap —
    // never earlier. tour.start() is the tour's single gated entry point;
    // clearing here (a plain synchronous module variable, not React state)
    // means the very next line already sees the gate open, no stale-closure
    // risk the way a React state update would have.
    clearCheckoutRedirectPending();
    onGetStarted?.();
    // CHECKPOINT 8 TUNE UP 8: calling this unconditionally is safe even
    // when the Add To Home Screen guide is still showing full screen
    // underneath this celebration (its own `showFull` state never
    // changes just because this overlay closes) -- start() itself now
    // re-checks that same block before ever setting active, so a call
    // here while the guide is still up is a correct, silent no-op, never
    // a spotlight painting over a still-visible guide. CommunityScreen's
    // own mount effect is what actually starts the tour once the guide is
    // genuinely dismissed afterward, not this call.
    tour.start();
  };

  return (
    <View style={styles.root} testID="purchase-celebration">
      <ConfettiBurst />
      <View style={styles.card}>
        <Text style={styles.title}>WELCOME TO DOC'S FITNESS</Text>
        <Text style={styles.subtitle}>{subtitle}</Text>
        <Pressable style={styles.button} onPress={handleGetStarted} testID="celebration-get-started">
          <Text style={styles.buttonText}>GET STARTED</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 10000,
    backgroundColor: colors.greenDeep,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  card: {
    backgroundColor: colors.white,
    borderRadius: 20,
    paddingVertical: 36,
    paddingHorizontal: 28,
    alignItems: 'center',
    width: '100%',
    maxWidth: 340,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 30,
    letterSpacing: 0.5,
    textAlign: 'center',
    marginBottom: 10,
  },
  subtitle: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 15,
    textAlign: 'center',
    marginBottom: 26,
  },
  button: {
    backgroundColor: colors.gold,
    borderRadius: 10,
    paddingHorizontal: 40,
    paddingVertical: 15,
  },
  buttonText: {
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 15,
    letterSpacing: 1.5,
  },
});

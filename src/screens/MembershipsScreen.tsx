import React, { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppPressable } from '../components/AppPressable';
import { ModalHeader } from '../components/ModalHeader';
import { PlanSectionHeader } from '../components/PlanSectionHeader';
import { FOUNDING_FIFTY_PRICE, useFoundingFifty } from '../context/FoundingFiftyContext';
import { MembershipTier, useMembership } from '../context/MembershipContext';
import { useProfile } from '../context/ProfileContext';
import { useSubscription } from '../context/SubscriptionContext';
import {
  ALREADY_COVERED_POPUP,
  ALREADY_HAVE_MEMBERSHIP_POPUP,
  FOUNDING_FIFTY_BANNER,
  FOUNDING_NO_TRIAL_SENTENCE,
  FOUNDING_VALUE_LINE,
  IN_PERSON_PLANS,
  IN_PERSON_SECTION_HEADER,
  InPersonPlanCard,
  ONLINE_PLANS,
  ONLINE_PLAN_BULLETS,
  ONLINE_SECTION_HEADER,
  OnlinePlan,
  OnlinePlanKey,
  foundingDeadlineLabel,
  foundingSpotsLeftLabel,
} from '../data/plans';
import { showAlert } from '../lib/alert';
import { openBillingPortal, startInPersonCheckout, startOnlineCheckout } from '../lib/stripeCheckout';
import { checkSwitchoverMatch, switchoverWelcomeLine } from '../lib/switchoverCheck';
import { colors, fonts } from '../theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  // True whenever this screen was opened from a locked-state prompt (a
  // gated tab, a locked WOD day, a locked story) rather than browsed to
  // directly — narrows the in-person section to Monthly Unlimited, the only
  // in-person plan that unlocks app features, so 10 Class Pack and Drop In
  // (which don't) can't muddy a decision that's specifically about unlocking.
  onlyFullAccess?: boolean;
  // TUNE UP ROUND: opens the existing INVITE A FRIEND screen — the one
  // button on the "You're already covered" pop up below that isn't a plain
  // dismiss or a billing-portal redirect.
  onOpenInvite: () => void;
};

function priceNumber(price: string): number {
  return parseInt(price.replace(/[^0-9]/g, ''), 10) || 0;
}

// The plan card price that corresponds to the account's current tier, so a
// switch confirmation can note the price difference — null for tiers with
// no comparable card price (admin, expired free).
function currentTierPrice(tier: MembershipTier): number | null {
  switch (tier) {
    case 'online_paid':
      return priceNumber(ONLINE_PLANS.find((p) => p.key === 'monthly')!.price);
    case 'founding_50':
      return FOUNDING_FIFTY_PRICE;
    case 'in_person_unlimited':
      return priceNumber(IN_PERSON_PLANS.find((p) => p.key === 'monthly_unlimited')!.price);
    case 'ten_pack':
      return priceNumber(IN_PERSON_PLANS.find((p) => p.key === 'ten_pack')!.price);
    case 'drop_in':
      return priceNumber(IN_PERSON_PLANS.find((p) => p.key === 'drop_in')!.price);
    default:
      return null;
  }
}

function priceDifferenceLine(currentTier: MembershipTier, nextPrice: number): string {
  const current = currentTierPrice(currentTier);
  if (current === null) return '';
  const diff = nextPrice - current;
  if (diff === 0) return ' Same price as your current plan.';
  return diff > 0
    ? ` That's $${diff} more than your current plan.`
    : ` That's $${Math.abs(diff)} less than your current plan.`;
}

export function MembershipsScreen({ visible, onClose, onlyFullAccess = false, onOpenInvite }: Props) {
  const { tier, daysLeftInTrial, hasActivePack, tenPackClassesRemaining } = useMembership();
  const founding50 = useFoundingFifty();
  const subscription = useSubscription();
  const profile = useProfile();
  const scrollRef = useRef<ScrollView>(null);
  const onlineRef = useRef<View>(null);
  const inPersonRef = useRef<View>(null);
  // Measured on the tap, since what sits above a section can still change.
  const jumpTo = (section: View | null) => {
    const content = (scrollRef.current as any)?.getInnerViewRef() as View | null;
    if (!section || !content) return;
    section.measureLayout(content, (_x, y) => scrollRef.current?.scrollTo({ y, animated: true }));
  };
  const [checkoutPendingKey, setCheckoutPendingKey] = useState<string | null>(null);

  if (!visible) return null;

  // TUNE UP ROUND: real Supabase subscription state only -- same
  // "never the admin dev-preview simulated tier" rule isCurrentOnlinePlan
  // already follows just above, so these two checks can never misfire
  // based on whatever tier Doc happens to be previewing. `past_due` counts
  // as a real, live recurring plan here too, matching create-checkout's
  // own server-side guard exactly -- a failed renewal hasn't actually
  // ended the Stripe subscription yet, so a second one still must not be
  // started on top of it.
  const hasLiveRecurringSub =
    subscription.status === 'active' || subscription.status === 'trialing' || subscription.status === 'past_due';
  const isInPersonUnlimitedMember = hasLiveRecurringSub && subscription.plan === 'in_person_monthly';
  const isOnAnyOtherRecurringPlan = hasLiveRecurringSub && subscription.plan !== 'in_person_monthly';

  // PR #221 follow-up: one trial per account, ever. subscriptions.trial_end
  // alone is NOT reliable for this -- the Stripe webhook's own upsert
  // (onConflict: 'user_id') genuinely overwrites it to null the moment a
  // later, trial-less resubscribe lands on the same row, which would
  // silently re-show this banner and let create-checkout grant a second
  // trial after a trial -> cancel -> resubscribe paid -> cancel cycle.
  // profiles.has_used_trial (migration_043) is the real, permanent record
  // -- set once, the first time any trial ever starts, and never cleared
  // by anything after that, by a database trigger. subscription.trialEnd
  // is kept in the OR purely as extra margin (it can only make this MORE
  // restrictive, never less, since both reads before this checkout could
  // overwrite anything), exactly mirroring create-checkout's own gate.
  //
  // SOMBLE SWITCHOVER ROUND: `&& !subscription.isSwitchover` on the second
  // half -- a switchover member's own CURRENT subscription row (in-person
  // Monthly Unlimited) genuinely carries a real trial_end (the deferred-
  // charge mechanism itself), but this check exists purely for the ONLINE
  // Monthly plan card's own trial eligibility right below. Without this
  // exclusion, a switchover member looking at this screen would wrongly
  // read as "already trialed" for a completely unrelated online trial
  // they've never actually had.
  const hasEverTrialed = profile.hasUsedTrial || (subscription.trialEnd !== null && !subscription.isSwitchover);

  // Real Supabase subscription state only — not the admin dev-preview
  // simulated tier — so this tag can never show something that isn't
  // actually true of the account. 'founding' is a locked-in rate on the
  // Monthly card, not a separate card, so it counts as "on monthly" here.
  const isCurrentOnlinePlan = (planKey: OnlinePlanKey) => {
    if (subscription.status !== 'trialing' && subscription.status !== 'active') return false;
    if (subscription.plan === planKey) return true;
    return planKey === 'monthly' && subscription.plan === 'founding';
  };

  const inPersonPlans = onlyFullAccess ? IN_PERSON_PLANS.filter((p) => p.key === 'monthly_unlimited') : IN_PERSON_PLANS;

  // The founding-vs-standard price is decided for real, server-side, inside
  // create-checkout — this only decides which confirmation copy to show,
  // matching whatever the card on screen already says.
  const chooseOnline = (plan: OnlinePlan, founding: boolean) => {
    // TUNE UP ROUND: both guard pop ups fire before any of the real
    // checkout-confirmation copy below is even computed -- an in-person
    // Monthly Unlimited member tapping an online plan sees ALREADY_COVERED,
    // and a member already on any OTHER live recurring plan (a different
    // online plan, or Founding 50) sees ALREADY_HAVE_MEMBERSHIP. Neither
    // ever reaches startOnlineCheckout -- the real, final guard against a
    // second live subscription is server-side, in create-checkout, but a
    // stale screen or a double-fast-tap should never even get this far.
    if (isInPersonUnlimitedMember) {
      showAlreadyCoveredPopup();
      return;
    }
    if (isOnAnyOtherRecurringPlan) {
      showAlreadyHaveMembershipPopup();
      return;
    }
    const title = founding ? 'Start Your Founding 50 Checkout?' : `Start Checkout For ${plan.name}?`;
    // FIX ROUND: this body text used to say "with a 14-day free trial"
    // unconditionally for every non-founding plan, including Annual
    // (which never trials, owner decision) and a Monthly pick from an
    // account that's already had its one trial (which create-checkout now
    // refuses to grant a second one for) -- both would have confirmed a
    // trial the real checkout was never going to give. `eligibleForTrial`
    // mirrors create-checkout's own `noTrial` logic exactly: only Monthly,
    // never Annual, and only for an account that's never trialed before.
    const eligibleForTrial = !founding && plan.key === 'monthly' && !hasEverTrialed;
    const body = founding
      ? `You'll go to Stripe to lock in the FOUNDING 50 RATE. ${FOUNDING_NO_TRIAL_SENTENCE} You can cancel anytime.`
      : eligibleForTrial
        ? `You'll go to Stripe to start ${plan.name} with a 14-day free trial. Card required to start; you won't be charged until the trial ends, and you can cancel anytime.`
        : `You'll go to Stripe to start ${plan.name} today. You can cancel anytime.`;
    showAlert(title, body, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'GO TO CHECKOUT',
        onPress: async () => {
          setCheckoutPendingKey(plan.key);
          const { error } = await startOnlineCheckout(plan.key);
          setCheckoutPendingKey(null);
          if (error) showAlert("Couldn't Start Checkout", error);
        },
      },
    ]);
  };

  const manageMembership = async () => {
    setCheckoutPendingKey('manage');
    const { error } = await openBillingPortal();
    setCheckoutPendingKey(null);
    if (error) showAlert("Couldn't Open Billing", error);
  };

  // TUNE UP ROUND: the two guard pop ups themselves -- both reuse
  // showAlert, the standing pop up mechanism (X in the corner, backdrop
  // tap, both dismiss without calling either button's own onPress), so
  // neither needed a bespoke modal component.
  const showAlreadyCoveredPopup = () => {
    showAlert(ALREADY_COVERED_POPUP.title, `${ALREADY_COVERED_POPUP.body}\n\n${ALREADY_COVERED_POPUP.secondLine}`, [
      { text: 'Invite A Friend', onPress: onOpenInvite },
      { text: 'Got It' },
    ]);
  };

  const showAlreadyHaveMembershipPopup = (body = ALREADY_HAVE_MEMBERSHIP_POPUP.body) => {
    showAlert(ALREADY_HAVE_MEMBERSHIP_POPUP.title, body, [
      { text: 'Manage Membership', onPress: manageMembership },
      { text: 'Got It' },
    ]);
  };

  // DROP IN isn't a plan to switch to from here — it's a $25 charge per
  // class, paid at the moment of booking (see useClassBooking's drop-in
  // gate), including the first-class-free path which skips payment
  // entirely. This card is priced reference only; it sends a member to the
  // class schedule instead of starting a checkout with nothing to book yet.
  const chooseDropIn = () => {
    showAlert(
      'Drop In Is Paid Per Class',
      "There's no plan to switch to for Drop In. Pick a class on the schedule and pay $25 right there. Your first class at Doc's Fitness is free.",
      [{ text: 'Got It' }]
    );
  };

  const chooseInPerson = async (plan: InPersonPlanCard) => {
    if (plan.key === 'drop_in') {
      chooseDropIn();
      return;
    }
    // TUNE UP ROUND: a member already on an ONLINE recurring plan (or
    // Founding 50) who taps Monthly Unlimited sees ALREADY_HAVE_MEMBERSHIP
    // -- never reaches startInPersonCheckout. 10 Class Pack is a one-time
    // purchase, never a recurring plan, so this guard is scoped to
    // monthly_unlimited alone -- a member with a recurring plan can still
    // buy a pack on top of it, exactly as the brief requires.
    if (plan.key === 'monthly_unlimited' && isOnAnyOtherRecurringPlan) {
      showAlreadyHaveMembershipPopup(ALREADY_HAVE_MEMBERSHIP_POPUP.toInPersonBody);
      return;
    }
    const checkoutPlan = plan.key === 'monthly_unlimited' ? 'in_person_monthly' : 'ten_pack';
    // Monthly Unlimited is a real plan switch — comparing it to whatever
    // plan the member is currently on is the right framing, same as the
    // online cards above. A 10 Class Pack is an ADDITION, never a
    // replacement for any plan the member already has, so comparing its
    // price to "your current plan" is simply the wrong question — no
    // comparison line for it at all.
    const comparisonLine = plan.key === 'monthly_unlimited' ? priceDifferenceLine(tier, priceNumber(plan.price)) : '';

    // SOMBLE SWITCHOVER ROUND: a matched monthly row names the real,
    // deferred first-charge date instead of the generic "today" wording --
    // checked here purely to decide which copy to show; create-checkout
    // re-checks this exact same match itself, server side, as the real
    // source of truth for what Stripe actually does at checkout.
    const switchoverMatch = plan.key === 'monthly_unlimited' ? await checkSwitchoverMatch('monthly') : null;
    const switchoverLine = switchoverMatch ? switchoverWelcomeLine(switchoverMatch.paidThroughNoonEt) : null;

    showAlert(
      switchoverLine ? 'Welcome Over From Somble?' : `Start Checkout For ${plan.name}?`,
      switchoverLine
        ? `${switchoverLine} You can cancel anytime.`
        : `You'll go to Stripe to ${plan.key === 'monthly_unlimited' ? 'start' : 'buy'} ${plan.name}: ${plan.price}${plan.cadence}.${comparisonLine}`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'GO TO CHECKOUT',
          onPress: async () => {
            setCheckoutPendingKey(plan.key);
            const { error } = await startInPersonCheckout(checkoutPlan);
            setCheckoutPendingKey(null);
            if (error) showAlert("Couldn't Start Checkout", error);
          },
        },
      ]
    );
  };

  return (
    <View style={styles.container}>
      <ModalHeader
        title={onlyFullAccess ? 'UNLOCK EVERYTHING' : 'MEMBERSHIPS'}
        onBack={onClose}
        backTestID="close-memberships"
      />

      <ScrollView ref={scrollRef} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <View style={styles.jumpRow}>
          <AppPressable style={styles.jumpButton} onPress={() => jumpTo(onlineRef.current)} testID="jump-train-online">
            <Text style={styles.jumpButtonText}>TRAIN ONLINE</Text>
          </AppPressable>
          <AppPressable style={styles.jumpButton} onPress={() => jumpTo(inPersonRef.current)} testID="jump-train-in-person">
            <Text style={styles.jumpButtonText}>TRAIN IN PERSON</Text>
          </AppPressable>
        </View>
        {onlyFullAccess && (
          <Text style={styles.unlockIntro}>These plans include full access to the app.</Text>
        )}
        {tier === 'trial' && daysLeftInTrial !== null && (
          <Text style={styles.trialLine}>
            {daysLeftInTrial} DAY{daysLeftInTrial === 1 ? '' : 'S'} LEFT IN YOUR TRIAL
          </Text>
        )}

        <View ref={onlineRef} testID="online-section">
          <PlanSectionHeader title={ONLINE_SECTION_HEADER.title} subtitle={ONLINE_SECTION_HEADER.subtitle} />
        </View>
        <View style={styles.plans}>
          {ONLINE_PLANS.map((plan) => {
            // Only the Monthly plan ever carries the Founding 50 offer —
            // while it's live, this same card leads with the founding rate
            // instead of a separate card above it, exactly as the annual
            // plan already leads with its own "3 MONTHS FREE" banner.
            const founding = plan.key === 'monthly' && founding50.isLive;
            // FIX ROUND: the Monthly card's own trial banner -- shown only
            // for an account that's never had a trial before (and never
            // while the founding rate, which has no trial of its own, is
            // what this card is actually leading with). Annual never
            // shows this -- owner decision, no trial on Annual, ever.
            const showMonthlyTrialBanner = plan.key === 'monthly' && !founding && !hasEverTrialed;
            const isCurrent = isCurrentOnlinePlan(plan.key);
            return (
              <View key={plan.key} style={styles.planCard}>
                <View style={styles.planHeader}>
                  <Text style={styles.planName}>{plan.name}</Text>
                  {isCurrent && (
                    <View style={styles.currentPlanTag} testID={`current-plan-tag-${plan.key}`}>
                      <Text style={styles.currentPlanTagText}>CURRENT PLAN</Text>
                    </View>
                  )}
                </View>
                <View style={styles.planBody}>
                  <View style={styles.priceRow}>
                    <Text style={styles.planPrice}>
                      {founding ? `$${FOUNDING_FIFTY_PRICE}` : plan.price}
                      <Text style={styles.planCadence}>{plan.cadence}</Text>
                    </Text>
                    {founding && <Text style={styles.struckPrice}>{plan.price}</Text>}
                  </View>

                  {plan.key === 'annual' && (
                    <Text style={styles.annualSavingsLine}>Save $81 a year vs monthly.</Text>
                  )}
                  {showMonthlyTrialBanner && (
                    <Text style={styles.annualSavingsLine} testID="monthly-trial-line">
                      Free for 2 weeks, then $27 a month. Cancel anytime.
                    </Text>
                  )}

                  {founding && (
                    <>
                      <Text style={styles.foundingSpotsLeft} testID="founding-fifty-spots-left">
                        {foundingSpotsLeftLabel(founding50.spotsRemaining)}
                      </Text>
                      {foundingDeadlineLabel(founding50.endsAt) && (
                        <Text style={styles.foundingDeadline} testID="founding-fifty-deadline">
                          {foundingDeadlineLabel(founding50.endsAt)}
                        </Text>
                      )}
                    </>
                  )}

                  {founding ? (
                    // Plain sentence, not a boxed banner — this card never
                    // says FOUNDING 50 RATE anywhere else, so the label
                    // stays, just untangled from the heavier gold-box
                    // treatment that made the door read as repeating itself.
                    <>
                      <Text style={styles.foundingRateLabel}>{FOUNDING_FIFTY_BANNER.title}</Text>
                      <Text style={styles.foundingRateSentence}>{FOUNDING_FIFTY_BANNER.subtitle}</Text>
                    </>
                  ) : showMonthlyTrialBanner ? (
                    // Same gold-box style as Annual's own "3 MONTHS FREE"
                    // banner -- title only, no subtitle, since the full
                    // sentence already lives in the "under the price" line
                    // above, not duplicated inside this box too.
                    <View style={styles.banner} testID="monthly-trial-banner">
                      <Text style={styles.bannerTitle}>2 WEEKS FREE</Text>
                    </View>
                  ) : (
                    plan.banner && (
                      <View style={styles.banner}>
                        <Text style={styles.bannerTitle}>{plan.banner.title}</Text>
                        <Text style={styles.bannerSubtitle}>{plan.banner.subtitle}</Text>
                      </View>
                    )
                  )}

                  {founding && <Text style={styles.foundingValueLine}>{FOUNDING_VALUE_LINE}</Text>}

                  <Text style={styles.whatYouGet}>WHAT YOU GET</Text>
                  {ONLINE_PLAN_BULLETS.map((bullet) => (
                    <View key={bullet} style={styles.bulletRow}>
                      <Ionicons name="checkmark" size={14} color={colors.green} />
                      <Text style={styles.bulletText}>{bullet}</Text>
                    </View>
                  ))}

                  {isCurrent ? (
                    <View style={styles.yourPlanButton} testID={`your-plan-${plan.key}`}>
                      <Text style={styles.yourPlanButtonText}>YOUR PLAN</Text>
                    </View>
                  ) : (
                    <Pressable
                      style={styles.selectButton}
                      onPress={() => chooseOnline(plan, founding)}
                      disabled={checkoutPendingKey !== null}
                      testID={founding ? 'select-founding-fifty' : `select-online-${plan.key}`}
                    >
                      {checkoutPendingKey === plan.key ? (
                        <ActivityIndicator color={colors.white} />
                      ) : (
                        <Text style={styles.selectButtonText}>{founding ? 'CLAIM YOUR SPOT' : `CHOOSE ${plan.name}`}</Text>
                      )}
                    </Pressable>
                  )}
                </View>
              </View>
            );
          })}
        </View>

        {subscription.stripeCustomerId && (
          <Pressable
            style={styles.manageMembershipRow}
            onPress={manageMembership}
            disabled={checkoutPendingKey !== null}
            testID="manage-membership-row"
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.manageMembershipTitle}>MANAGE MEMBERSHIP</Text>
              <Text style={styles.manageMembershipSubtext}>Update your card or cancel, on Stripe's secure billing page.</Text>
            </View>
            {checkoutPendingKey === 'manage' ? (
              <ActivityIndicator color={colors.green} />
            ) : (
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            )}
          </Pressable>
        )}

        <View ref={inPersonRef} testID="in-person-section">
          <PlanSectionHeader title={IN_PERSON_SECTION_HEADER.title} subtitle={IN_PERSON_SECTION_HEADER.subtitle} spaced />
        </View>
        <View style={styles.plans}>
          {inPersonPlans.map((plan) => (
            <View key={plan.key} style={[styles.planCard, plan.topBanner && styles.planCardBest]}>
              {plan.topBanner && (
                <View style={styles.topBanner}>
                  <Text style={styles.topBannerText}>{plan.topBanner}</Text>
                </View>
              )}
              <View style={styles.planHeader}>
                <Text style={styles.planName}>{plan.name}</Text>
                {plan.key === 'monthly_unlimited' && tier === 'in_person_unlimited' && (
                  <View style={styles.currentPlanTag} testID="current-plan-tag-monthly_unlimited">
                    <Text style={styles.currentPlanTagText}>CURRENT PLAN</Text>
                  </View>
                )}
                {plan.key === 'ten_pack' && hasActivePack && (
                  <View style={styles.currentPlanTag} testID="your-pack-tag">
                    <Text style={styles.currentPlanTagText}>YOUR PACK</Text>
                  </View>
                )}
              </View>
              <View style={styles.planBody}>
                <Text style={styles.planPrice}>
                  {plan.price}
                  <Text style={styles.planCadence}>{plan.cadence}</Text>
                </Text>

                {plan.key === 'ten_pack' && hasActivePack && (
                  <Text style={styles.classesLeft} testID="ten-pack-classes-left">
                    {tenPackClassesRemaining ?? 0} classes left
                  </Text>
                )}

                {plan.bulletsHeading && <Text style={styles.bulletsHeading}>{plan.bulletsHeading}</Text>}

                {plan.bullets.map((bullet) => {
                  const emphasized = bullet === plan.emphasizedBullet;
                  return (
                    <View key={bullet} style={[styles.bulletRow, emphasized && styles.bulletRowEmphasized]}>
                      <Ionicons name="checkmark" size={14} color={emphasized ? colors.gold : colors.green} />
                      <Text style={[styles.bulletText, emphasized && styles.bulletTextEmphasized]}>{bullet}</Text>
                    </View>
                  );
                })}

                {plan.clarifyingNote && <Text style={styles.clarifyingNote}>{plan.clarifyingNote}</Text>}

                {plan.key === 'monthly_unlimited' && tier === 'in_person_unlimited' ? (
                  <View style={styles.yourPlanButton} testID="your-plan-monthly_unlimited">
                    <Text style={styles.yourPlanButtonText}>YOUR PLAN</Text>
                  </View>
                ) : plan.key === 'ten_pack' && hasActivePack ? (
                  // Owning a pack already — this button reflects that
                  // instead of offering a fresh purchase. Buying a second
                  // pack stays possible, just not from here: the normal
                  // CHOOSE button comes back the moment this one is empty
                  // or expired (hasActivePack goes false).
                  <View style={styles.yourPlanButton} testID="your-pack-button">
                    <Text style={styles.yourPlanButtonText}>{tenPackClassesRemaining ?? 0} CLASSES LEFT</Text>
                  </View>
                ) : (
                  <Pressable
                    style={styles.selectButton}
                    onPress={() => chooseInPerson(plan)}
                    disabled={checkoutPendingKey !== null}
                    testID={`select-in-person-${plan.key}`}
                  >
                    {checkoutPendingKey === plan.key ? (
                      <ActivityIndicator color={colors.white} />
                    ) : (
                      <Text style={styles.selectButtonText}>CHOOSE {plan.name}</Text>
                    )}
                  </Pressable>
                )}
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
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
  jumpRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 20,
  },
  jumpButton: {
    flex: 1,
    backgroundColor: colors.card,
    borderWidth: 1.5,
    borderColor: colors.green,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  jumpButtonText: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  trialLine: {
    color: colors.gold,
    fontFamily: fonts.labelSemiBold,
    fontSize: 22,
    letterSpacing: 1,
    marginBottom: 16,
  },
  unlockIntro: {
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 14,
    marginBottom: 16,
  },
  plans: {
    gap: 16,
  },
  manageMembershipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    paddingHorizontal: 18,
    paddingVertical: 16,
    marginTop: 16,
    gap: 10,
  },
  manageMembershipTitle: {
    color: colors.text,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  manageMembershipSubtext: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 12,
    marginTop: 3,
  },
  planCard: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    overflow: 'hidden',
  },
  planCardBest: {
    borderColor: colors.gold,
    borderWidth: 2,
  },
  topBanner: {
    backgroundColor: colors.gold,
    paddingVertical: 8,
    alignItems: 'center',
  },
  topBannerText: {
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1.5,
  },
  planHeader: {
    backgroundColor: colors.green,
    paddingHorizontal: 20,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  planName: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 14,
    letterSpacing: 2,
  },
  currentPlanTag: {
    backgroundColor: colors.gold,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  currentPlanTagText: {
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 10,
    letterSpacing: 0.8,
  },
  planBody: {
    padding: 20,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 10,
  },
  planPrice: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 36,
    letterSpacing: 1,
  },
  planCadence: {
    fontFamily: fonts.bodyMedium,
    fontSize: 15,
    color: colors.textMuted,
  },
  // Same quiet supporting style as foundingValueLine/clarifyingNote below —
  // one plain sentence, not a banner.
  annualSavingsLine: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 6,
  },
  struckPrice: {
    color: colors.textMuted,
    fontFamily: fonts.bodyMedium,
    fontSize: 18,
    textDecorationLine: 'line-through',
  },
  // The loudest supporting element on the founding card: gold, Barlow
  // Condensed caps, counting spots DOWN (never claimed-up).
  foundingSpotsLeft: {
    color: colors.gold,
    fontFamily: fonts.labelBold,
    fontSize: 15,
    letterSpacing: 0.5,
    marginTop: 8,
  },
  foundingDeadline: {
    color: colors.gold,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.5,
    marginTop: 3,
  },
  foundingRateLabel: {
    color: colors.text,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
    marginTop: 12,
  },
  foundingRateSentence: {
    color: colors.textMuted,
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 2,
  },
  foundingValueLine: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 12,
  },
  classesLeft: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 0.5,
    marginTop: 6,
  },
  banner: {
    backgroundColor: colors.gold,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginTop: 12,
  },
  bannerTitle: {
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 15,
    letterSpacing: 1,
  },
  bannerSubtitle: {
    color: colors.greenDeep,
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    marginTop: 2,
  },
  whatYouGet: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 1,
    marginTop: 16,
    marginBottom: 4,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    marginTop: 10,
  },
  bulletText: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 14,
    lineHeight: 19,
  },
  bulletRowEmphasized: {
    backgroundColor: 'rgba(229,184,11,0.14)',
    borderRadius: 8,
    marginHorizontal: -8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  bulletTextEmphasized: {
    fontFamily: fonts.bodyBold,
    color: colors.text,
  },
  bulletsHeading: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    letterSpacing: 1,
    marginTop: 14,
  },
  clarifyingNote: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 16,
    marginTop: 10,
    fontStyle: 'italic',
  },
  selectButton: {
    backgroundColor: colors.green,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 18,
  },
  selectButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  // Quiet, non-interactive replacement for selectButton on whichever card
  // the member is really on — an outline, not the vivid green CTA, so it
  // reads as "already active" rather than another choice to make.
  yourPlanButton: {
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 18,
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  yourPlanButtonText: {
    color: colors.textMuted,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
});

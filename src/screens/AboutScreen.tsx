import React, { useState } from 'react';
import { Image, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppPressable } from '../components/AppPressable';
import { DocsBadge } from '../components/brand/DocsBadge';
import { ExternalLinkPressable } from '../components/ExternalLinkPressable';
import { InviteFriendModal } from '../components/InviteFriendModal';
import { ModalHeader } from '../components/ModalHeader';
import { SafeAreaTopFill } from '../components/SafeAreaTopFill';
import { WebScrollScreen } from '../components/WebScrollScreen';
import { AboutBackdrop } from '../components/about/AboutBackdrop';
import { AboutVideoBand } from '../components/about/AboutVideoBand';
import { TestimonialCarousel, Testimonial } from '../components/about/TestimonialCarousel';
import { FaqAccordion, FaqItem } from '../components/about/FaqAccordion';
import { GlowPulseWrap } from '../components/about/GlowPulseWrap';
import { FOUNDING_FIFTY_PRICE } from '../context/FoundingFiftyContext';
import { FOUNDING_FIFTY_BANNER, FOUNDING_VALUE_LINE, ONLINE_PLANS, foundingDeadlineLabel, foundingSpotsLeftLabel } from '../data/plans';
import { LOCATION_MAPS_URL } from '../lib/links';
import { useFoundingFiftyPublicStatus } from '../lib/useFoundingFiftyPublicStatus';
import { colors, fonts, TAGLINE, LOCATION, DESKTOP_BREAKPOINT, LARGE_DESKTOP_BREAKPOINT } from '../theme';

const STANDARD_ONLINE_PRICE = ONLINE_PLANS.find((p) => p.key === 'monthly')!.price;

const WHOS_DOC_PHOTO = require('../../assets/brand/whos-doc.jpg');
// Real pixel size of the committed photo (confirmed directly before
// relying on it) -- uncropped means an explicit box computed from this
// real ratio, never a guessed one and never resizeMode="cover".
const WHOS_DOC_PHOTO_RATIO = 1206 / 2040;
const WHOS_DOC_PHOTO_WIDTH = 220;
const WHOS_DOC_PHOTO_WIDTH_DESKTOP = 260;

// Cut from Doc's own artwork right at each card's gold edge. The corners of
// the files are square; resultsImage's rounding is what cleans them off, so
// it has to stay in step with the rounding drawn in the picture.
const RESULTS_IMAGES = [
  { key: 'jill', source: require('../../assets/brand/about-results-jill.jpg') },
  { key: 'jimbo', source: require('../../assets/brand/about-results-jimbo.jpg') },
];
const RESULTS_IMAGE_RATIO = 1196 / 1328;
const RESULTS_CORNER = 45 / 1196;
const RESULTS_GAP = 24;

const DESKTOP_CONTENT_WIDTH = 1100;
const CAROUSEL_WIDTH_DESKTOP = 640;

const TESTIMONIALS: Testimonial[] = [
  { name: 'ADAM B.', quote: "Doc's Fitness has me in the best shape of my life." },
  {
    name: 'STACEY P.',
    quote:
      "I came into Doc's looking for a good workout and what I found was a community of support, growth, and wellness.",
  },
  { name: 'JENNIFER B.', quote: "The vibe is unique, it's a family, and it's a badass one!" },
  { name: 'BETH M.', quote: 'Simply put, it is well worth the drive every time.' },
  { name: 'MIKE M.', quote: 'A perfect balance of competition and support.' },
  {
    name: 'ELLEN C.',
    quote: "If you're looking to get stronger and have fun through the process, Doc's Fitness is the way to go!",
  },
];

// The one answer whose own text needs a real tappable Google Maps link
// embedded inside it -- rendered as a function so the address segment can
// be a genuine ExternalLinkPressable (the house's own popup-blocker-safe
// real <a> technique) rather than a Text-onPress run, which would silently
// reintroduce the exact Safari popup-blocking bug ExternalLinkPressable
// exists to avoid.
function GymAnswer() {
  return (
    <>
      <ExternalLinkPressable href={LOCATION_MAPS_URL} testID="about-faq-gym-address">
        <Text style={faqStyles.addressLink}>
          Upstairs at the {LOCATION.name} in {LOCATION.city}.
        </Text>
      </ExternalLinkPressable>
      <Text style={faqStyles.answer}>Tap the address for directions.</Text>
    </>
  );
}

// FIX ROUND: three pricing FAQ questions, final word for word. "HOW MUCH
// IS THE APP?" and "WHAT IS THE FOUNDING 50?" are new; "IS THERE A FREE
// TRIAL?" already existed (a shorter, older answer) -- its own answer is
// REPLACED below, not duplicated as a second question. "WHAT IS THE
// FOUNDING 50?" is the one item in this array that's conditional -- see
// `buildFaqs()` below, which drops it entirely while the launch window is
// off, the same gate the About page's own door banner already uses
// (`founding50.isLive`).
const FAQS: FaqItem[] = [
  {
    key: 'what-is-the-app',
    question: "WHAT IS THE DOC'S FITNESS APP?",
    answer:
      "Your one stop shop for all kettlebell training at Doc's Fitness. Whether you train online or in person, this is where it all lives: your weekly workouts, the Challenge of the Week with a leaderboard, the community board, the full Deck of WODs, and class booking for upstairs of the boathouse in Ventnor City, NJ.",
  },
  {
    key: 'why-doc',
    question: "WHY DO PEOPLE SHOW UP AT DOC'S?",
    answer:
      'They come for the workouts and stay for the crew. Doc\'s specialized variety programming keeps every week fresh while pushing you to become a stronger version of you. It\'s simple: do more with less, turn your brain off, and just show up. And you train alongside people who hold each other accountable and share in Doc\'s "healthy suffering."',
  },
  {
    key: 'how-much-online',
    question: 'HOW MUCH IS ONLINE TRAINING?',
    answer:
      'Online Monthly is $27 a month and starts with 2 weeks free. Online Annual is $243 a year, which works out to 3 months free.',
  },
  {
    key: 'how-much-in-person',
    question: 'HOW MUCH ARE IN PERSON CLASSES?',
    answer:
      'Monthly Unlimited (in person) is $120 a month and includes the full app. A 10 Class Pack is $200 and a Drop In is $25. Those two book classes at the Boathouse but do not include the workouts in the app. Downbeach Pilates with Marina is $20 a class for everyone.',
  },
  {
    key: 'how-long',
    question: 'HOW LONG ARE THE WORKOUTS?',
    answer: '30 minutes or less. 4 workouts a week plus an optional weekly challenge. About 2 hours a week total.',
  },
  {
    key: 'equipment',
    question: 'WHAT EQUIPMENT DO I NEED?',
    answer: 'One kettlebell is all you really need. More bells and a pull up bar help, but one bell gets it done.',
  },
  {
    key: 'experience',
    question: 'DO I NEED KETTLEBELL EXPERIENCE?',
    answer: 'No. Tap any movement in any workout and a breakdown video from Doc opens.',
  },
  {
    key: 'online-vs-in-person',
    question: "WHAT'S THE DIFFERENCE BETWEEN TRAINING ONLINE AND IN PERSON?",
    answer:
      'Online gets you the workouts, the challenge, and the community anywhere in the world. In person gets you coached classes at the gym in Ventnor City, booked right in the app. Same crew either way.',
  },
  {
    key: 'free-trial',
    question: 'IS THERE A FREE TRIAL?',
    answer:
      'Yes. Online Monthly starts with 2 weeks free. Your card goes in up front and you will not be charged until the trial ends. Cancel anytime before then and you pay nothing. One free trial per account.',
  },
  {
    key: 'founding-50',
    question: 'WHAT IS THE FOUNDING 50?',
    answer:
      "The first 50 Online Monthly members lock in $17 a month for as long as they stay a member. It's for online members only, not in person plans. There is no free trial with this rate: you're charged $17 when you join, then monthly after that. 50 spots, ever. A canceled spot never reopens.",
  },
  {
    key: 'whats-cow',
    question: "WHAT'S DOC'S COW?",
    answer:
      "Doc's Challenge of the Week. One extra challenging workout each week, built to push your limits and train your VO2 max. Post your score to the leaderboard.",
  },
  {
    key: 'when-drop',
    question: 'WHEN DO NEW WORKOUTS DROP?',
    answer: 'Every Sunday at 6pm Eastern. The whole week at once.',
  },
  {
    key: 'cancel',
    question: 'CAN I CANCEL ANYTIME?',
    answer: 'Yes. Right in the app. No phone calls, no hoops.',
  },
  {
    key: 'where-gym',
    question: 'WHERE IS THE GYM?',
    answer: () => <GymAnswer />,
  },
];

// There is no free trial while the Founding 50 is on, so the trial answer
// says so until it ends.
const FOUNDING_FREE_TRIAL_ANSWER =
  'Not during the Founding 50. Right now the first 50 online members get $17 a month locked in instead. Once the Founding 50 is over, Online Monthly starts with 2 weeks free.';

// While the launch window is off, the Founding 50 question is not in the list
// at all.
function buildFaqs(foundingLive: boolean): FaqItem[] {
  if (!foundingLive) return FAQS.filter((item) => item.key !== 'founding-50');
  return FAQS.map((item) => (item.key === 'free-trial' ? { ...item, answer: FOUNDING_FREE_TRIAL_ANSWER } : item));
}

// Shown under WHO'S DOC only. The hero has its own, smaller gold line.
// The second sentence uses non breaking spaces, so on a narrow phone the line
// breaks after "kettlebell." instead of leaving "do." alone.
const GOLD_LINE = "Grab a kettlebell. I'll\u00A0tell\u00A0you\u00A0what\u00A0to\u00A0do.";

// Round 57: 5, not 4 -- the COW now counts as the 5th weekly workout,
// which is also why "Plus" comes out of the second bullet (it's no longer
// an extra on top of the 4 WODs, it's one of the 5). Scoped to these two
// bullets only -- every other "4 WODs" copy elsewhere in the app correctly
// counts WODs alone and is untouched; this FAQ's own "4 workouts a week
// plus an optional weekly challenge" line above is deliberately untouched
// for the same reason. ACCESS ROUND, owner decision, final: the separate
// "2 of 4" free-weekly-workout promise (upgradeNudge.ts, StatusBanner.tsx,
// the limited tour's own wods-tab stop) is GONE, not merely untouched --
// there is no middle ground left for it to describe at all, since
// Dockside now gets zero workouts, full stop. This page's own bullets
// never made that promise in the first place, so neither of them needed
// to change for that reason.
const DOOR1_BULLETS = [
  '5 workouts a week, 30 minutes or less, one kettlebell',
  'The Challenge of the Week with a leaderboard',
  'Every movement opens a breakdown video from Doc',
];

const DOOR2_BULLETS = [
  'Book any class right in the app',
  'Coached kettlebell classes 6 days a week',
  'Full access to everything in this app with Monthly Unlimited membership',
];

type Props = {
  // 'onboarding' = pre-signup entry point, full CTAs, no back header.
  // 'inApp' = reached via the hamburger's INVITE A FRIEND row — has a back
  // header, and the two doors route to Memberships instead of the
  // onboarding flow since this member already has a plan. (No live call
  // site currently passes this variant — INVITE A FRIEND now opens
  // InviteFriendModal directly — but the type and the render branch stay,
  // since nothing asked for them to be removed.)
  variant: 'onboarding' | 'inApp';
  onBack?: () => void;
  onStartFree: () => void;
  onBookClass: () => void;
  onSignIn?: () => void;
};

export function AboutScreen({ variant, onBack, onStartFree, onBookClass, onSignIn }: Props) {
  const { width } = useWindowDimensions();
  const isDesktop = Platform.OS === 'web' && width >= DESKTOP_BREAKPOINT;
  const isLargeDesktop = isDesktop && width >= LARGE_DESKTOP_BREAKPOINT;
  const [contentWidth, setContentWidth] = useState(0);
  const [bandWidth, setBandWidth] = useState(0);
  const [inviteOpen, setInviteOpen] = useState(false);
  const founding50 = useFoundingFiftyPublicStatus();

  // 'onboarding' relies on WebScrollScreen's natural-document-scroll trick
  // (see that component and useWebDocumentScroll for why) — it only works
  // because App.tsx un-clips the whole html/body/#root/mainColumn chain
  // while signedUp is false. 'inApp' renders after sign-in, inside the
  // normal fixed-viewport tab-bar shell (mainColumn stays overflow:
  // hidden), so a plain View there has nothing to scroll it — content just
  // gets clipped at the bottom. A real ScrollView is what every other
  // in-app screen uses for exactly this reason.
  const Scroller = variant === 'inApp' ? ScrollView : WebScrollScreen;

  const whosDocPhotoWidth = isDesktop ? WHOS_DOC_PHOTO_WIDTH_DESKTOP : WHOS_DOC_PHOTO_WIDTH;
  // contentWidth is the padded width (see the note above the carousel), so
  // these can never be wider than the page.
  const resultsWidth = isDesktop ? (contentWidth - RESULTS_GAP) / 2 : contentWidth;
  const carouselWidth = isDesktop ? Math.min(CAROUSEL_WIDTH_DESKTOP, contentWidth || CAROUSEL_WIDTH_DESKTOP) : contentWidth;

  return (
    <View
      style={[styles.container, variant === 'inApp' && styles.containerInApp]}
      nativeID="about-screen-root"
    >
      {/* A fixed, viewport-covering sheen + two kettlewave marks -- not a
          plain background color on this (or any ancestor) box. The real
          document here runs far taller than one viewport, and every
          ancestor up through html/body is deliberately flex/auto-sized for
          the unclipped pre-signup scroll trick (see useWebDocumentScroll.ts)
          -- confirmed directly that this leaves every one of those boxes'
          own real rendered height pinned to exactly one viewport
          regardless, with the real content simply overflowing past it
          (never clipped, just unpainted-behind). A `position: fixed` layer
          sidesteps that entirely: it always covers whatever's currently
          visible, at every scroll position, with nothing needing to
          literally BE 3000+ px tall. See AboutBackdrop.tsx for why this is
          now ONE clipped wrapper rather than separate fixed layers. */}
      <AboutBackdrop />
      {/* Round 52: transparent, not colors.greenDeep. Root-caused directly
          with a real pixel sample under a forced --real-safe-top: the old
          flat colors.greenDeep fill here painted an OPAQUE box, sized to
          exactly the real safe-area-top inset, sitting in normal document
          flow right above the hero -- which visually sits ON TOP OF (not
          behind) AboutBackdrop's own fixed sheen layer, since that layer is
          z-index:-1 specifically so real content can render over it. The
          fixed backdrop itself already reaches the true top edge (`top: 0`,
          confirmed directly) -- the dark flat band a real device reported
          was never "the backdrop doesn't reach the status bar," it was this
          fill's own flat paint sitting in front of a brighter gradient that
          was already there. This element still needs to occupy the same
          real-safe-top-tall layout space (so the hero's own badge/title
          don't render under the status bar) -- only the paint changes, so
          the sheen's own already-bright top shows through unobstructed. */}
      <SafeAreaTopFill backgroundColor="transparent" />
      {variant === 'inApp' && onBack && (
        <ModalHeader title="ABOUT DOC'S FITNESS" onBack={onBack} backTestID="close-about" />
      )}

      <Scroller style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={[styles.hero, isDesktop && styles.heroDesktop]}>
          <DocsBadge variant="black" size={isLargeDesktop ? 220 : isDesktop ? 190 : 104} />
          <Text
            style={[styles.heroTitle, isDesktop && styles.heroTitleDesktop, isLargeDesktop && styles.heroTitleLargeDesktop]}
          >
            WELCOME TO{'\n'}DOC'S FITNESS
          </Text>
          <Text style={[styles.heroTagline, isDesktop && styles.heroTaglineDesktop, isLargeDesktop && styles.heroTaglineLargeDesktop]}>
            {TAGLINE}
          </Text>
          <Text style={[styles.heroGoldLine, isDesktop && styles.heroGoldLineDesktop]} testID="about-gold-line">
            This is fitness made easy.
          </Text>
        </View>

        {/* Round 52: a designed frame on the band's own CONTAINER, not the
            photo/video element -- side margins matching the door cards' own
            horizontal inset (20px mobile, 40px desktop, same as
            contentContainer below) and the identical 16px radius family.
            Framing the container means the real assets/brand/about-loop.mp4
            video (see AboutVideoBand.tsx's own drop-in comment) inherits
            this treatment automatically once it lands, with zero further
            code change here. The width measurement is taken on a plain,
            unpadded `width:'100%'` child placed INSIDE the padded wrapper,
            not on the padded wrapper itself -- the exact Round 50 fix for
            the sideways-drift bug (onLayout reports a View's own OUTER
            border-box width, not its narrower post-padding content width;
            measuring the padded box directly would have handed the band a
            width wider than the room its own frame margins actually leave,
            overflowing past them). */}
        <View style={isDesktop && styles.videoBandWrapDesktop}>
          <View style={[styles.videoBandPad, isDesktop && styles.videoBandPadDesktop]}>
            <View style={{ width: '100%' }} onLayout={(e) => setBandWidth(e.nativeEvent.layout.width)}>
              <AboutVideoBand width={bandWidth} rounded />
            </View>
          </View>
        </View>

        <View style={[styles.contentContainer, isDesktop && styles.contentContainerDesktop]}>
          <View style={isDesktop && styles.doorsRowDesktop}>
            <View style={[styles.doorCard, isDesktop && styles.doorCardDesktop]}>
              <Text style={[styles.doorTitle, isDesktop && styles.doorTitleDesktop]}>TRAIN ONLINE ANYWHERE</Text>
              <Text style={styles.doorSubtitle}>THE ONLINE HOME OF THE DOC'S CREW</Text>
              <View style={styles.doorPill}>
                <Text style={styles.doorPillText}>{founding50.isLive ? 'FOUNDING 50 RATE' : '2 WEEKS FREE'}</Text>
              </View>

              {founding50.isLive ? (
                <>
                  <View style={styles.doorPriceRow}>
                    <Text style={styles.doorFoundingPrice}>
                      ${FOUNDING_FIFTY_PRICE}
                      <Text style={styles.doorFoundingCadence}> / month</Text>
                    </Text>
                    <Text style={styles.doorStruckPrice}>{STANDARD_ONLINE_PRICE}</Text>
                  </View>
                  <Text style={styles.doorSpotsLeftLine} testID="about-founding-spots-left">
                    {foundingSpotsLeftLabel(founding50.spotsRemaining)}
                  </Text>
                  {foundingDeadlineLabel(founding50.endsAt) && (
                    <Text style={styles.doorDeadlineLine} testID="about-founding-deadline">
                      {foundingDeadlineLabel(founding50.endsAt)}
                    </Text>
                  )}
                  <Text style={styles.doorFoundingRateSentence}>{FOUNDING_FIFTY_BANNER.subtitle}</Text>
                  <Text style={styles.doorFoundingValueLine}>{FOUNDING_VALUE_LINE}</Text>
                </>
              ) : (
                <View style={styles.bulletList}>
                  {DOOR1_BULLETS.map((b) => (
                    <View key={b} style={styles.bulletRow}>
                      <View style={styles.bulletDot} />
                      <Text style={styles.bulletText}>{b}</Text>
                    </View>
                  ))}
                </View>
              )}

              <GlowPulseWrap borderRadius={10}>
                <Pressable style={styles.doorButton} onPress={onStartFree} testID="about-start-free">
                  <Text style={styles.doorButtonText}>
                    {founding50.isLive ? 'CLAIM YOUR SPOT' : 'START TRAINING ONLINE'}
                  </Text>
                </Pressable>
              </GlowPulseWrap>
            </View>

            <View style={[styles.doorCard, isDesktop && styles.doorCardDesktop]}>
              <Text style={[styles.doorTitle, isDesktop && styles.doorTitleDesktop]}>TRAIN IN PERSON AT DOC'S FITNESS</Text>
              <Text style={styles.doorSubtitle}>UPSTAIRS OF THE BOATHOUSE · VENTNOR CITY, NJ</Text>
              <View style={styles.doorPill}>
                <Text style={styles.doorPillText}>FIRST CLASS FREE</Text>
              </View>
              <View style={styles.bulletList}>
                {DOOR2_BULLETS.map((b) => (
                  <View key={b} style={styles.bulletRow}>
                    <View style={styles.bulletDot} />
                    <Text style={styles.bulletText}>{b}</Text>
                  </View>
                ))}
              </View>
              <Pressable style={styles.doorButtonOutline} onPress={onBookClass} testID="about-book-class">
                <Text style={styles.doorButtonOutlineText}>START TRAINING AT DOC'S</Text>
              </Pressable>
            </View>
          </View>

          {onSignIn && (
            <Pressable style={styles.signInRow} onPress={onSignIn} hitSlop={8} testID="about-sign-in-upper">
              <Text style={styles.signInText}>
                Already a member? <Text style={styles.signInLink}>Sign in.</Text>
              </Text>
            </Pressable>
          )}

          <Text style={styles.crewHeading}>FROM THE CREW</Text>
          {/* Round 50, Job 2: measuring onLayout directly on
              contentContainer (the padded parent) reports that parent's
              OWN outer box -- the full available width, before its
              paddingHorizontal is subtracted -- not the narrower padded
              area a child actually has room for. Confirmed directly to be
              the real cause of the real device's horizontal drag: the
              carousel's own slide was being sized to that too-wide
              measurement, so its first slide's own right edge landed
              exactly padding-amount past the real viewport edge, which
              (unlike the two kettlewave marks, independently confirmed
              innocent) genuinely did enlarge the document's own
              scrollWidth, since a ScrollView's off-flow children are real
              siblings in the page's own layout, not clipped by a fixed/
              overflow:hidden ancestor the way the backdrop's marks are.
              A plain `width:'100%'` wrapper, as a normal child already
              inside the padded container, reports the correct narrower
              width instead. */}
          <View style={{ width: '100%' }} onLayout={(e) => setContentWidth(e.nativeEvent.layout.width)}>
            <TestimonialCarousel testimonials={TESTIMONIALS} width={carouselWidth} isDesktop={isDesktop} />
          </View>

          <Text style={styles.faqHeading}>REAL RESULTS</Text>
          <View style={[styles.results, isDesktop && styles.resultsDesktop]} testID="about-results">
            {contentWidth > 0 &&
              RESULTS_IMAGES.map(({ key, source }) => (
                <Image
                  key={key}
                  source={source}
                  accessibilityLabel="Before and after with a quote from a Doc's Fitness member"
                  style={{
                    width: resultsWidth,
                    height: resultsWidth / RESULTS_IMAGE_RATIO,
                    borderRadius: resultsWidth * RESULTS_CORNER,
                  }}
                  testID={`about-results-${key}`}
                />
              ))}
          </View>

          <Text style={styles.faqHeading}>FREQUENTLY ASKED QUESTIONS</Text>
          <FaqAccordion items={buildFaqs(founding50.isLive)} defaultOpenKey="what-is-the-app" />

          <View style={[styles.whosDocRow, isDesktop && styles.whosDocRowDesktop]}>
            <Image
              source={WHOS_DOC_PHOTO}
              resizeMode="contain"
              style={[
                styles.whosDocPhoto,
                { width: whosDocPhotoWidth, height: whosDocPhotoWidth / WHOS_DOC_PHOTO_RATIO },
              ]}
              testID="about-whos-doc-photo"
            />
            <View style={[styles.whosDocTextWrap, isDesktop && styles.whosDocTextWrapDesktop]}>
              <Text style={styles.docBandHeading}>WHO'S DOC</Text>
              <Text
                style={[styles.whosDocGoldLine, isDesktop && styles.whosDocGoldLineDesktop]}
                testID="about-whos-doc-gold-line"
              >
                {GOLD_LINE}
              </Text>
              <Text style={[styles.docBandText, isDesktop && styles.docBandTextDesktop]}>
                AJ Holland. The original Doc was his grandfather, and the name stuck. A former professional athlete
                with over 20 years of kettlebell experience and part of the StrongFirst family, he built Doc's Fitness
                on one promise: look and feel better than you did 10 years ago with just 2 hours a week of kettlebell
                workouts.
              </Text>
            </View>
          </View>

          <ExternalLinkPressable href={LOCATION_MAPS_URL} style={styles.locationCard} testID="about-location-card">
            <Ionicons name="location-outline" size={20} color={colors.gold} />
            <View style={{ flex: 1 }}>
              <Text style={styles.locationName}>Doc's Fitness</Text>
              <Text style={styles.locationText}>Ventnor City, NJ. Group training six days a week.</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
          </ExternalLinkPressable>

          {/* Round 53: this button had no pressed treatment at all --
              AppPressable is the house's own shared press-feedback
              mechanism (a quiet opacity dim by default), reused here
              rather than hand-rolling a one-off pressed style. */}
          <AppPressable style={styles.inviteButton} onPress={() => setInviteOpen(true)} testID="about-invite-friend">
            <Ionicons name="share-social-outline" size={18} color={colors.white} />
            <Text style={styles.inviteButtonText}>INVITE A FRIEND</Text>
          </AppPressable>

          {/* Round 52: nativeID, not a plain RN style, because the real
              breathing room this needs (a 40px base PLUS the real home-
              indicator inset in standalone, so the inset stacks on top of
              the base gap instead of eating it) is the house's own
              calc()-var(--real-safe-bottom) convention -- see index.html.
              scrollContent's own former flat paddingBottom (48, now folded
              into this one footer-scoped rule instead of stacking a second
              bottom gap behind it) is removed below so nothing else on the
              page's own trailing space changes beyond this one line. */}
          <View nativeID="about-footer">
            <Text style={styles.footerLine}>DOC'S FITNESS · {LOCATION.city.toUpperCase()}</Text>
          </View>
        </View>
      </Scroller>

      {/* Round 53: fixedOverlay, since this screen runs in natural
          document-scroll mode -- AppModal's own shared portal opens the
          modal pinned to document top regardless of scroll position
          (confirmed directly, see ViewportFixedOverlay.web.tsx's own
          comment). The signed-in hamburger drawer's own InviteFriendModal
          usage, App.tsx, omits this prop and keeps using AppModal exactly
          as before. */}
      <InviteFriendModal visible={inviteOpen} onClose={() => setInviteOpen(false)} fixedOverlay />
    </View>
  );
}

const faqStyles = StyleSheet.create({
  addressLink: {
    color: colors.green,
    fontFamily: fonts.bodySemiBold,
    fontSize: 14,
    lineHeight: 21,
    textDecorationLine: 'underline',
  },
  answer: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 21,
    marginTop: 4,
  },
});

const styles = StyleSheet.create({
  // No background color here, deliberately -- AboutBackdrop.tsx's own
  // fixed, viewport-covering layer is what paints the page's real green
  // (and now the Round 50 sheen + marks), not this or any ancestor box.
  // Confirmed directly: this screen's real document runs far taller than
  // one viewport (3410px in Round 49's own testing), but #root/html/body/
  // #about-screen-root all measured their own rendered box at exactly one
  // viewport's height regardless -- every ancestor up through html/body is
  // deliberately auto/flex-sized for the unclipped pre-signup scroll trick
  // (see useWebDocumentScroll.ts), and WebScrollScreen's own web View adds
  // `flexGrow: 1, flexBasis: 0` on top of that for the same reason --
  // between the two, nothing in this chain ever has a definite height to
  // resolve "auto" against, so a plain background color here would stop
  // at exactly one viewport's height while the real content overflows
  // past it, unpainted-behind. A `position: fixed` layer sidesteps the
  // whole ambiguity: it always covers whatever's currently visible, with
  // nothing needing to literally BE 3000+ px tall. No `flex` here either
  // -- see containerInApp below for why.
  container: {
    width: '100%',
  },
  containerInApp: {
    flex: 1,
    // Clears ModalHeader's own back/title row, which has no background of
    // its own -- matches colors.greenDeep underneath it, so there's no
    // color seam.
    paddingTop: 60,
  },
  scroll: {
    flex: 1,
  },
  // Round 52: the flat 48 here is gone -- folded into #about-footer's own
  // calc(40px + var(--real-safe-bottom, 0px)) rule in index.html instead of
  // stacking a second, unrelated bottom gap behind it.
  scrollContent: {},
  hero: {
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingTop: 40,
    paddingBottom: 28,
  },
  heroDesktop: {
    paddingTop: 72,
    paddingBottom: 56,
  },
  heroTitle: {
    color: colors.white,
    fontFamily: fonts.headline,
    fontSize: 42,
    lineHeight: 44,
    letterSpacing: 0.5,
    textAlign: 'center',
    marginTop: 18,
  },
  heroTitleDesktop: {
    fontSize: 72,
    lineHeight: 74,
    marginTop: 30,
  },
  heroTitleLargeDesktop: {
    fontSize: 92,
    lineHeight: 94,
    marginTop: 34,
  },
  heroTagline: {
    color: 'rgba(255,255,255,0.78)',
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    marginTop: 14,
    maxWidth: 420,
  },
  heroTaglineDesktop: {
    fontSize: 19,
    lineHeight: 28,
    marginTop: 22,
    maxWidth: 640,
  },
  heroTaglineLargeDesktop: {
    fontSize: 22,
    lineHeight: 32,
  },
  heroGoldLine: {
    color: colors.goldBright,
    fontFamily: fonts.bodySemiBold,
    fontStyle: 'italic',
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    marginTop: 10,
  },
  heroGoldLineDesktop: {
    fontSize: 19,
    lineHeight: 28,
    marginTop: 14,
  },
  // No top margin: the heading above already leaves its own gap.
  whosDocGoldLine: {
    color: colors.goldBright,
    fontFamily: fonts.bodyBold,
    fontStyle: 'italic',
    fontSize: 19,
    lineHeight: 27,
    textAlign: 'center',
    marginTop: 0,
    marginBottom: 12,
  },
  whosDocGoldLineDesktop: {
    fontSize: 24,
    lineHeight: 34,
  },
  videoBandWrapDesktop: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: DESKTOP_CONTENT_WIDTH,
  },
  // Round 52: the band's own frame margins -- identical values to
  // contentContainer/contentContainerDesktop below, so the band's left/
  // right inset always matches the door cards' own.
  videoBandPad: {
    paddingHorizontal: 20,
  },
  videoBandPadDesktop: {
    paddingHorizontal: 40,
  },
  contentContainer: {
    paddingHorizontal: 20,
  },
  contentContainerDesktop: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: DESKTOP_CONTENT_WIDTH,
    paddingHorizontal: 40,
  },
  doorsRowDesktop: {
    flexDirection: 'row',
    gap: 24,
  },
  doorCard: {
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 20,
    marginTop: 24,
  },
  doorCardDesktop: {
    flex: 1,
    marginTop: 40,
  },
  doorTitle: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 26,
    letterSpacing: 0.5,
    textAlign: 'center',
  },
  doorTitleDesktop: {
    fontSize: 32,
  },
  doorSubtitle: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 1,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 14,
  },
  doorPill: {
    alignSelf: 'center',
    backgroundColor: colors.goldBright,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
    marginBottom: 16,
  },
  doorPillText: {
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 1.2,
  },
  bulletList: {
    marginBottom: 18,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 10,
  },
  bulletDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.gold,
    marginTop: 7,
  },
  bulletText: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 21,
  },
  doorPriceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 10,
    marginBottom: 12,
  },
  doorFoundingPrice: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 32,
    letterSpacing: 1,
  },
  doorFoundingCadence: {
    fontFamily: fonts.bodyMedium,
    fontSize: 14,
    color: colors.textMuted,
  },
  doorStruckPrice: {
    color: colors.textMuted,
    fontFamily: fonts.bodyMedium,
    fontSize: 16,
    textDecorationLine: 'line-through',
  },
  doorSpotsLeftLine: {
    color: colors.gold,
    fontFamily: fonts.labelBold,
    fontSize: 15,
    letterSpacing: 1,
  },
  doorDeadlineLine: {
    color: colors.gold,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.8,
    marginTop: 3,
    marginBottom: 12,
  },
  doorFoundingRateSentence: {
    color: colors.text,
    fontFamily: fonts.bodySemiBold,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 10,
  },
  doorFoundingValueLine: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 14,
  },
  doorButton: {
    backgroundColor: colors.greenDeep,
    borderRadius: 10,
    paddingVertical: 15,
    alignItems: 'center',
  },
  doorButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 14,
    letterSpacing: 1,
  },
  doorButtonOutline: {
    borderWidth: 1.5,
    borderColor: colors.green,
    borderRadius: 10,
    paddingVertical: 15,
    alignItems: 'center',
  },
  doorButtonOutlineText: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 14,
    letterSpacing: 1,
  },
  signInRow: {
    alignItems: 'center',
    marginTop: 24,
  },
  signInText: {
    color: colors.white,
    fontFamily: fonts.body,
    fontSize: 14,
  },
  signInLink: {
    color: colors.goldBright,
    fontFamily: fonts.bodyBold,
    textDecorationLine: 'underline',
  },
  crewHeading: {
    color: colors.white,
    fontFamily: fonts.headline,
    fontSize: 26,
    letterSpacing: 0.5,
    textAlign: 'center',
    marginTop: 40,
    marginBottom: 20,
  },
  faqHeading: {
    color: colors.white,
    fontFamily: fonts.headline,
    fontSize: 26,
    letterSpacing: 0.5,
    textAlign: 'center',
    marginTop: 44,
    marginBottom: 18,
  },
  results: {
    gap: RESULTS_GAP,
  },
  resultsDesktop: {
    flexDirection: 'row',
  },
  whosDocRow: {
    alignItems: 'center',
    marginTop: 36,
  },
  // Round 55: alignItems changed from 'flex-start' to 'center'. Root-caused
  // directly, not guessed: this row's own height is set by the TALLER of
  // its two children, the photo (440px tall at the desktop photo width) --
  // the text column, at its old small font size, was only ~110px tall, so
  // top-aligning it left the entire ~330px difference as a single empty
  // block below the text, read as "dead space below WHO'S DOC." Vertically
  // centering the text column within the row (rather than top-aligning it
  // against a photo nearly 4x its own height) distributes that same
  // leftover space evenly above and below instead of dumping all of it
  // beneath the text -- combined with docBandTextDesktop's own bigger font
  // (which also genuinely grows the text block's real height, shrinking
  // the leftover gap further), this is what actually closes the gap, not
  // a guessed spacer or margin value.
  whosDocRowDesktop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 32,
    justifyContent: 'center',
  },
  whosDocTextWrap: {
    marginTop: 16,
    maxWidth: 520,
  },
  whosDocTextWrapDesktop: {
    marginTop: 0,
  },
  // Round 52: the same 16px radius family as the door cards/video band,
  // plus a thin translucent white hairline that reads cleanly against the
  // deep green backdrop -- the standing "renders uncropped at its real
  // natural aspect ratio" rule is untouched; the box's own width/height are
  // still computed from WHOS_DOC_PHOTO_RATIO exactly as before, just with a
  // border added around that same exact box.
  whosDocPhoto: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  docBandHeading: {
    color: colors.goldBright,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 2,
    marginBottom: 10,
    textAlign: 'center',
  },
  docBandText: {
    color: colors.white,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
  },
  docBandTextDesktop: {
    fontSize: 20,
    lineHeight: 30,
  },
  locationCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.white,
    borderRadius: 12,
    padding: 16,
    marginTop: 28,
  },
  locationName: {
    color: colors.text,
    fontFamily: fonts.bodyBold,
    fontSize: 15,
  },
  locationText: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
    marginTop: 2,
  },
  inviteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.5)',
    borderRadius: 10,
    paddingVertical: 14,
    marginTop: 16,
  },
  inviteButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  footerLine: {
    color: 'rgba(255,255,255,0.55)',
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 1.5,
    textAlign: 'center',
    marginTop: 36,
  },
});

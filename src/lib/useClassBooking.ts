import { useAuth } from '../context/AuthContext';
import { ClassSession, MyBooking, useClassBookingData } from '../context/ClassBookingContext';
import { useClassPack } from '../context/ClassPackContext';
import { planLabel, useMembership } from '../context/MembershipContext';
import { showAlert } from './alert';
import { maybeShowPushPermissionPrompt } from './pushPermissionPrompt';
import { startInPersonCheckout } from './stripeCheckout';

// Tiers that book a class instantly, no payment gate — Doc's own account
// and the unlimited in-person plan. Never applies to a guest class (see
// handleSignUp below) — Downbeach Pilates has no instant-book path at all,
// "EVERYONE pays $20 to book it, including Monthly Unlimited members."
const INSTANT_BOOK_TIERS = ['admin', 'in_person_unlimited'];
// Tiers that see the "want unlimited classes?" upsell line inside the $25
// drop-in paywall — online-only members who don't already have an
// in-person plan.
const ONLINE_ONLY_TIERS = ['trial', 'online_paid', 'online_free'];
const DROP_IN_PRICE = 25;
// What cancelling does, by how this booking was paid for. A class the gym
// cancels says the same: class_cancel_line() in the database and
// classCancelLineFor in bookingEmails.ts.
const CANCEL_LINES: Record<MyBooking['paymentMethod'], string> = {
  pack_credit: 'Your class credit goes back on your pack.',
  drop_in_paid: "You'll get a full refund to your card.",
  pilates_paid: "You'll get a full refund to your card.",
  first_class_free: 'Your free first class goes back on your account.',
  unlimited: 'Your spot opens up for someone else.',
};

// The single class sign-up flow, shared by DayPanel (the Community date
// strip) and the desktop identity sidebar's NEXT CLASS module, so both
// entry points apply the exact same tier gating (instant book, 10 Class
// Pack, first-class-free, $25 drop-in, or — for Pilates specifically — a
// universal $20 paid gate with none of the other four) instead of drifting
// apart. Real, server-backed booking as of migration_023: every decision
// here still only picks WHICH payment_method to hand to book_class(), the
// server re-validates every one of them (see book_class's own eligibility
// checks) and enforces capacity atomically — nothing here is trusted on
// its own.
export function useClassBooking() {
  const booking = useClassBookingData();
  const membership = useMembership();
  const classPack = useClassPack();
  const { user } = useAuth();

  const isSignedUp = (classKey: string, dateKey: string): boolean => {
    const session = booking.getSession(classKey, dateKey);
    return !!session && !!booking.getMyBooking(session.id);
  };

  // Pilates is always capacity: null (uncapped, by design — see Round 24),
  // so this is only ever true for the four regular classes.
  const isFull = (session: ClassSession): boolean =>
    session.capacity !== null && session.bookedCount >= session.capacity;

  const hasStarted = (session: ClassSession) => session.startAt <= Date.now();

  const startPaidBooking = async (session: ClassSession, label: string, plan: 'drop_in' | 'pilates_guest') => {
    const price = plan === 'pilates_guest' ? (session.priceCents ?? 2000) / 100 : DROP_IN_PRICE;
    const upsell =
      plan === 'drop_in' && ONLINE_ONLY_TIERS.includes(membership.tier)
        ? '\n\nWant unlimited classes? See Monthly Unlimited in Memberships.'
        : '';
    const title = plan === 'pilates_guest' ? `Downbeach Pilates is $${price}` : `Class drop in is $${price}`;
    showAlert(title, `${label}${upsell}`, [
      { text: 'Not Now', style: 'cancel' },
      {
        text: `PAY $${price} AND BOOK`,
        onPress: async () => {
          const { error } = await startInPersonCheckout(plan, { classSessionId: session.id });
          if (error) {
            showAlert("Couldn't Start Checkout", error);
          }
          // No local booking write here — the webhook creates the real
          // booking (payment_method 'drop_in_paid'/'pilates_paid') the
          // instant Stripe confirms payment, never the browser's own
          // return trip. See useCheckoutRedirect, which just refetches
          // booking state once that confirmation lands.
        },
      },
    ]);
  };

  const handleSignUp = (session: ClassSession, label: string) => {
    // CLASS FULL is a dead end, not a flow — no alert, no dialog, for any
    // tier. The SIGN UP button itself is already inert (non-pressable) the
    // moment a session is full (DayPanel/IdentitySidebar), so this call
    // shouldn't normally even happen — this is the defense-in-depth guard
    // that makes it impossible regardless of how handleSignUp got called.
    // Real-device bug this directly fixes: tapping a CLASS FULL button
    // still walked all the way through the first-class-free question, the
    // $25 drop-in popup, and real Stripe checkout for a class with zero
    // room left. Pilates is always capacity: null, so this never applies
    // to it — its own universal paid gate below is unaffected.
    if (isFull(session) || session.canceled) return;
    if (hasStarted(session)) {
      showAlert('Class Already Started', 'Pick another class on the schedule.');
      return;
    }

    // CHECKPOINT 3, item 8a: "ask right after a member books their first
    // class" — captured here, BEFORE the booking call, since
    // booking.hasEverBooked flips true the moment this NEW booking lands
    // and gets refetched; a snapshot taken after the fact could never
    // tell "my first ever booking" apart from "my fifth." Only the three
    // synchronous, in-app-confirmed success paths below (instant,
    // pack_credit, first_class_free) ever reach this — a paid drop-in/
    // Pilates booking is confirmed later, out of band, by Stripe's own
    // webhook, with no single "booking just succeeded" moment inside this
    // function to hang this ask on.
    const wasFirstBooking = !booking.hasEverBooked;
    const maybeAskForPush = () => {
      if (wasFirstBooking && user) maybeShowPushPermissionPrompt(user.id);
    };

    // Downbeach Pilates: universal paid gate, no other path at all.
    if (session.isGuestClass) {
      startPaidBooking(session, label, 'pilates_guest');
      return;
    }

    if (INSTANT_BOOK_TIERS.includes(membership.tier)) {
      booking.book(session.id, 'unlimited').then((result) => {
        if (result.ok) {
          // maybeAskForPush fires from the OK button's own onPress, never
          // right alongside showAlert — AlertHost's button handler always
          // calls close() before onPress(), so this reliably shows YOU'RE
          // IN first and only asks about notifications once that's been
          // dismissed, instead of one showAlert call instantly clobbering
          // the other before either ever paints.
          showAlert("YOU'RE IN", label, [{ text: 'OK', onPress: maybeAskForPush }]);
        } else if (result.code === 'CLASS_FULL') {
          // The client's own capacity check above just missed a real race
          // (someone else took the last spot a moment earlier) — still a
          // dead end, just reported after the fact instead of before.
          showAlert('Class Full', `${label} filled up just now. Try a different class.`);
        } else {
          showAlert("Couldn't Book That Class", result.message);
        }
      });
      return;
    }

    // A class pack is an ADDITION on top of whatever plan (or no plan) the
    // account already has — this must key off hasActivePack, never
    // `tier === 'ten_pack'`, or an online member who also bought a pack
    // would fall straight through to the $25 drop-in gate below and be
    // charged again for a class their pack already covers.
    if (membership.hasActivePack) {
      const remaining = membership.tenPackClassesRemaining ?? 0;
      if (remaining <= 0) {
        showAlert('No Classes Left', 'Your 10 Class Pack is used up. Grab a new pack or switch plans in Memberships.');
        return;
      }
      booking.book(session.id, 'pack_credit').then((result) => {
        if (result.ok) {
          // book_class spends the credit server-side (use_class_pack_credit)
          // — ClassPackContext has no way to learn that on its own, so this
          // is what keeps "X OF 10 CLASSES LEFT" from reading stale.
          classPack.refetch();
          showAlert("YOU'RE IN", `${label}\n${remaining - 1} classes left`, [
            { text: 'OK', onPress: maybeAskForPush },
          ]);
        } else if (result.code === 'CLASS_FULL') {
          showAlert('Class Full', `${label} filled up just now. Try a different class.`);
        } else {
          showAlert("Couldn't Book That Class", result.message);
        }
      });
      return;
    }

    // Everyone left over here is about to hit the $25 drop-in gate. A true
    // first timer is asked first, so they can book free instead. Tapping I'VE
    // BEEN BEFORE is not remembered; only a real booking ends the question.
    const offerFirstClassOrDropIn = (firstClassUsed: boolean) => {
      if (firstClassUsed) {
        startPaidBooking(session, label, 'drop_in');
        return;
      }
      showAlert("Have You Trained at Doc's Fitness Before?", undefined, [
        {
          text: 'FIRST TIME HERE · FIRST CLASS FREE',
          onPress: async () => {
            const result = await booking.book(session.id, 'first_class_free');
            if (result.ok) {
              showAlert('Your First Class Is On Us', `You're in: ${label}.`, [
                { text: 'OK', onPress: maybeAskForPush },
              ]);
            } else if (result.code === 'CLASS_FULL') {
              showAlert('Class Full', `${label} filled up just now. Try a different class, your free first class is still waiting.`);
            } else if (result.code === 'ALREADY_USED') {
              // Booked from another device since this screen loaded.
              startPaidBooking(session, label, 'drop_in');
            } else {
              showAlert("Couldn't Book That Class", result.message);
            }
          },
        },
        {
          text: "I'VE BEEN BEFORE",
          onPress: () => startPaidBooking(session, label, 'drop_in'),
        },
      ]);
    };

    if (booking.firstClassUsed !== null) {
      offerFirstClassOrDropIn(booking.firstClassUsed);
      return;
    }
    booking.checkFirstClassUsed().then((used) => {
      if (used === null) showAlert("Couldn't Book That Class", "Couldn't reach the server. Check your connection and try again.");
      else offerFirstClassOrDropIn(used);
    });
  };

  const canCancel = (session: ClassSession) => !hasStarted(session);

  // `onCancelling` runs on YES, CANCEL, before the cancel itself.
  const handleCancel = (session: ClassSession, onCancelling?: () => void) => {
    const myBooking = booking.getMyBooking(session.id);
    if (!myBooking) return;
    showAlert('Cancel This Class?', CANCEL_LINES[myBooking.paymentMethod], [
      { text: 'KEEP MY SPOT', style: 'cancel' },
      {
        text: 'YES, CANCEL',
        style: 'destructive',
        onPress: async () => {
          onCancelling?.();
          const wasPackCredit = myBooking.paymentMethod === 'pack_credit';
          const result = await booking.cancel(myBooking.id);
          if (!result.ok) {
            showAlert("Couldn't Cancel", result.message);
          } else if (wasPackCredit) {
            // cancel_class_booking refunds the credit server-side — same
            // staleness concern as the pack_credit booking path above.
            classPack.refetch();
          }
        },
      },
    ]);
  };

  return {
    isSignedUp,
    isFull,
    handleSignUp,
    handleCancel,
    canCancel,
    planLabelFor: () => planLabel(membership.tier),
  };
}

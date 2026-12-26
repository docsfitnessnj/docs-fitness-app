import { useClassBookingData } from '../context/ClassBookingContext';
import { useMembership } from '../context/MembershipContext';
import { useProfile } from '../context/ProfileContext';

// Online members train on their own, so they get no class card on Community,
// UNLESS they have added in person booking on top (a 10 Class Pack, or a paid
// drop in before). Everyone else, and anyone who has not said how they train,
// sees today's classes.
export function useSeesClassCard(): boolean {
  const { tier, hasActivePack, isAdmin } = useMembership();
  const { howTrain } = useProfile();
  const { hasBookedDropInBefore } = useClassBookingData();
  return isAdmin || tier === 'in_person_unlimited' || howTrain !== 'online' || hasActivePack || hasBookedDropInBefore;
}

// Members who only book classes: a 10 Class Pack, a drop in, or a guest.
export function useIsBookingOnly(): boolean {
  const { fullContentAccess } = useMembership();
  return useSeesClassCard() && !fullContentAccess;
}

// Members who train at the gym: Monthly Unlimited, an active 10 Class Pack,
// any class ever booked, or a booking only account. An online plan on top
// does not change it. Having said "in person" at sign up is not enough for
// somebody who only pays for the online plan.
export function useTrainsInPerson(): boolean {
  const { tier, hasActivePack } = useMembership();
  const { hasEverBooked, hasBookedDropInBefore } = useClassBookingData();
  const bookingOnly = useIsBookingOnly();
  return tier === 'in_person_unlimited' || hasActivePack || hasEverBooked || hasBookedDropInBefore || bookingOnly;
}

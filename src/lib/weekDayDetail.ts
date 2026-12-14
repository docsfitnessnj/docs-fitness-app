import { useEffect, useState } from 'react';
import { WeekdayKey } from '../data/content';

// CHECKPOINT 6 TUNE UP 2: Community and Your Workouts are both rendered as
// plain Tab.Screen `component`s by react-navigation (see App.tsx's own
// TABS array) -- there's no way for App.tsx to hand either one a normal
// React prop directly, the exact same limitation docsCowsBackOrigin.ts /
// scheduleModal.ts / movementVaultModal.ts / deckCardModal.ts already work
// around with a module-ref. This is that same pattern, generalized across
// both tabs: which day (if any) is currently "opened" from that tab's own
// THIS WEEK list, so App.tsx can show a back arrow for it, the screen
// itself can render that day's detail, and the URL-sync layer can restore
// it on a cold load or a real browser/phone back.
//
// Opening a day is ALWAYS an explicit tap on a THIS WEEK list row (never
// the date strip, which only ever highlights -- see ThisWeekCard.tsx and
// both screens' own handleSelectDay). Replacing the open day with a
// DIFFERENT one (tapping the date strip again while already viewing a
// detail) is also legitimate -- the date strip "stays at the top" of the
// detail per the brief, flipping which day is shown without leaving detail
// mode -- which is why `setOpenDay` exists as its own setter rather than
// only open/close.

type Listener = () => void;

function createDayDetailStore() {
  let value: WeekdayKey | null = null;
  const subscribers = new Set<Listener>();
  function notify() {
    subscribers.forEach((fn) => fn());
  }
  return {
    get: () => value,
    set(next: WeekdayKey | null) {
      if (value === next) return;
      value = next;
      notify();
    },
    useValue(): WeekdayKey | null {
      const [state, setState] = useState<WeekdayKey | null>(value);
      useEffect(() => {
        const fn = () => setState(value);
        subscribers.add(fn);
        fn();
        return () => {
          subscribers.delete(fn);
        };
      }, []);
      return state;
    },
  };
}

const communityStore = createDayDetailStore();
const docsWodsStore = createDayDetailStore();

export function openCommunityDay(day: WeekdayKey) {
  communityStore.set(day);
}
export function closeCommunityDay() {
  communityStore.set(null);
}
export function getCommunityOpenDay(): WeekdayKey | null {
  return communityStore.get();
}
export function useCommunityOpenDay(): WeekdayKey | null {
  return communityStore.useValue();
}

export function openDocsWodsDay(day: WeekdayKey) {
  docsWodsStore.set(day);
}
export function closeDocsWodsDay() {
  docsWodsStore.set(null);
}
export function getDocsWodsOpenDay(): WeekdayKey | null {
  return docsWodsStore.get();
}
export function useDocsWodsOpenDay(): WeekdayKey | null {
  return docsWodsStore.useValue();
}

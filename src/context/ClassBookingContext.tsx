import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { formatDateKey } from '../data/content';
import { isBackendUnavailableError, supabase } from '../lib/supabaseClient';

// Real, server-backed class booking (migration_023) — replaces the old
// device-local ClassSignUpContext, whose Record<string, ClassSignUp> lived
// only in this one browser's localStorage, had no concept of capacity, and
// no real userId (just a denormalized display-name string). Every device
// now reads and writes the same shared class_sessions/class_bookings
// tables, and capacity is enforced atomically server-side (book_class's row
// lock — see migration_023.sql), never trusted client-side.
//
// Round 25: the waitlist (join_waitlist/leave_waitlist, auto-promotion on
// cancel) was removed app-wide by owner decision — a full class is now a
// dead end, not a flow. The class_waitlist table and its functions still
// exist in the database (migration_023.sql/setup.sql), left dormant rather
// than dropped, but nothing in this app reads or writes them anymore.

export type ClassSession = {
  id: string;
  classKey: string;
  // The app's own local-calendar-day key (see formatDateKey in
  // data/content.ts) — NOT the raw Postgres `date` string, which is a
  // different, zero-padded format. Every lookup in this context goes
  // through this key, same convention the rest of the booking UI already
  // uses for (dateKey, classId) pairs.
  dateKey: string;
  startAt: number; // epoch ms
  className: string;
  classType: string;
  locationName: string;
  capacity: number | null; // null = uncapped (Pilates)
  isGuestClass: boolean;
  priceCents: number | null;
  stripePriceId: string | null;
  bookedCount: number;
  // Canceled by the gym. It stays on the schedule, and nobody can book it.
  canceled: boolean;
};

export type MyBooking = {
  id: string;
  sessionId: string;
  paymentMethod: 'unlimited' | 'pack_credit' | 'drop_in_paid' | 'first_class_free' | 'pilates_paid';
  // The booked class's own real date/time (epoch ms), joined from
  // class_sessions — class_sessions is readable by any signed-in member
  // regardless of date (see "anyone signed in reads class sessions" in
  // migration_023.sql), so this needs no new RPC. Used by BadgeContext.tsx
  // for UPSTAIRS's "3+ bookings whose session falls in the current week"
  // computation (Round 45).
  startAt: number;
};

type BookResult = { ok: true } | { ok: false; code: string; message: string };

type ClassBookingContextValue = {
  loading: boolean;
  refetching: boolean;
  error: string | null;
  sessions: ClassSession[];
  // Every booking this account currently holds with status='booked' — no
  // date filter, so this is this account's full lifetime booked-not-
  // cancelled history (BadgeContext.tsx reads this directly for LEGACY's
  // lifetime count and UPSTAIRS's current-week count, Round 45).
  myBookings: MyBooking[];
  // One lookup key, `${classKey}::${dateKey}`, so every screen that already
  // has a schedule.ts ClassRow.id (== classKey) and a dateKey can find the
  // live session instantly without re-deriving anything.
  getSession: (classKey: string, dateKey: string) => ClassSession | undefined;
  getMyBooking: (sessionId: string) => MyBooking | undefined;
  // True the moment this account has EVER booked any class, even one since
  // cancelled — unlike the live sessions/bookings above (which only ever
  // reflect right-now state), this keeps every booking ever made, same
  // spirit as the old local bookingEvents log it replaces. Drives the
  // "first time visitor" Dockside banner variant (StatusBanner.tsx).
  hasEverBooked: boolean;
  // Whether this account is past its free first class: any booking ever made
  // counts, except a free first class that was cancelled. Counted on the
  // server over all time, by the same rule book_class() enforces. Null until
  // it is known.
  firstClassUsed: boolean | null;
  checkFirstClassUsed: () => Promise<boolean | null>;
  // True the moment this account has ever paid for a $25 Drop In, even if
  // that booking was later cancelled — lets an online member who's dropped
  // in before keep seeing the in-person booking card (CommunityScreen.tsx),
  // sourced from in_person_purchases (never deleted) rather than a booking
  // row that a cancellation could remove.
  hasBookedDropInBefore: boolean;
  refetch: () => Promise<void>;
  book: (sessionId: string, paymentMethod: 'unlimited' | 'pack_credit' | 'first_class_free') => Promise<BookResult>;
  cancel: (bookingId: string) => Promise<BookResult>;
};

const ClassBookingContext = createContext<ClassBookingContextValue | undefined>(undefined);

// Matches the server's own default generation/read horizon (current_date +
// 21) — and Community's own BOOKING_DAYS_AHEAD rolling date strip, which is
// the UI this all actually has to cover. See AGENTS.md's "booking window"
// decision for why 21, not a literal 14 ("2 weeks").
const BOOKING_WINDOW_DAYS = 21;

// A Postgres `date` column serializes as zero-padded 'YYYY-MM-DD' —
// deliberately NOT the same string formatDateKey produces ('2026-1-5', no
// padding). Parsing with `new Date('2026-01-05')` would read it as UTC
// midnight, which can land on the PREVIOUS local day in a negative-UTC-
// offset timezone — this splits and reconstructs via the local-time Date
// constructor instead, then hands off to the app's own formatDateKey so
// every lookup in this app agrees on one date-key convention.
function pgDateToDateKey(pgDate: string): string {
  const [y, m, d] = pgDate.split('-').map((n) => parseInt(n, 10));
  return formatDateKey(new Date(y, m - 1, d));
}

type SessionRow = {
  id: string;
  class_key: string;
  session_date: string;
  start_at: string;
  class_name: string;
  class_type: string;
  location_name: string;
  capacity: number | null;
  is_guest_class: boolean;
  price_cents: number | null;
  stripe_price_id: string | null;
  booked_count: number;
  // Missing until migration_069 has run.
  canceled?: boolean;
  // class_sessions_with_availability() still returns waiting_count (the
  // underlying class_waitlist table is dormant, not dropped — see the
  // file-top comment) — deliberately not read here, since nothing in this
  // app surfaces waitlist data anymore.
};

const LOG_TAG = '[memberState:classBooking]';

export function ClassBookingProvider({ children }: { children: React.ReactNode }) {
  const { user, authReady } = useAuth();
  const [sessions, setSessions] = useState<ClassSession[]>([]);
  const [myBookings, setMyBookings] = useState<MyBooking[]>([]);
  const [hasEverBooked, setHasEverBooked] = useState(false);
  const [firstClassUsed, setFirstClassUsed] = useState<boolean | null>(null);
  const [hasBookedDropInBefore, setHasBookedDropInBefore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refetching, setRefetching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasLoadedOnce = useRef(false);
  const lastUserId = useRef<string | null>(null);

  const checkFirstClassUsed = async () => {
    if (!user) return null;
    const { count, error: countError } = await supabase
      .from('class_bookings')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .or('payment_method.neq.first_class_free,status.neq.cancelled');
    if (countError || count === null) return null;
    setFirstClassUsed(count > 0);
    return count > 0;
  };

  const refetch = async () => {
    if (!user) return;
    const isRefetch = hasLoadedOnce.current;
    // ensure_class_sessions() is idempotent and self-healing — calling it
    // before every read means the rolling window is never stale even if
    // the daily cron job (migration_023.sql) hasn't run yet for some reason.
    // The two `head: true` counts are existence-only checks (never
    // filtered on status) — "ever booked"/"ever paid for a drop-in" must
    // stay true even after a later cancellation.
    const [, sessionsRes, bookingsRes, everBookedRes, everDropInRes] = await Promise.all([
      supabase.rpc('ensure_class_sessions'),
      supabase.rpc('class_sessions_with_availability'),
      supabase
        .from('class_bookings')
        .select('id, session_id, payment_method, class_sessions(start_at)')
        .eq('status', 'booked')
        // FIX ROUND: this is MY bookings, for EVERY account including
        // admin — without a user_id filter, RLS still scopes a plain
        // member correctly ("a member reads their own bookings, admin
        // reads all," migration_023.sql), but that same policy's own
        // admin-reads-all clause meant an admin session got every OTHER
        // member's booking rows back too, making the schedule show
        // "YOU'RE IN" on classes the admin never booked, and CANCEL on one
        // of those rows correctly 404'd server-side (cancel_class_booking
        // requires user_id = auth.uid()). AdminRosterScreen's own PAST tab
        // deliberately reads every booking for a set of sessions the same
        // unfiltered way — that's a genuinely different job (an admin
        // roster view, not "my bookings") and stays untouched.
        .eq('user_id', user.id),
      supabase.from('class_bookings').select('id', { count: 'exact', head: true }),
      supabase.from('in_person_purchases').select('id', { count: 'exact', head: true }).eq('plan', 'drop_in'),
      checkFirstClassUsed(),
    ]);
    if (sessionsRes.error || bookingsRes.error) {
      const err = sessionsRes.error ?? bookingsRes.error;
      if (isRefetch) {
        console.error(LOG_TAG, 'refetch error — keeping last known good state', err);
        return;
      }
      console.error(LOG_TAG, 'fetch error', err);
      setError(err!.message);
      return;
    }
    if (!everBookedRes.error) setHasEverBooked((everBookedRes.count ?? 0) > 0);
    if (!everDropInRes.error) setHasBookedDropInBefore((everDropInRes.count ?? 0) > 0);
    setError(null);
    setSessions(
      ((sessionsRes.data as SessionRow[] | null) ?? []).map((row) => ({
        id: row.id,
        classKey: row.class_key,
        dateKey: pgDateToDateKey(row.session_date),
        startAt: new Date(row.start_at).getTime(),
        className: row.class_name,
        classType: row.class_type,
        locationName: row.location_name,
        capacity: row.capacity,
        isGuestClass: row.is_guest_class,
        priceCents: row.price_cents,
        stripePriceId: row.stripe_price_id,
        bookedCount: row.booked_count,
        canceled: !!row.canceled,
      }))
    );
    setMyBookings(
      (
        (bookingsRes.data as
          | {
              id: string;
              session_id: string;
              payment_method: string;
              // A single not-null FK (class_bookings.session_id ->
              // class_sessions.id) embeds as one object via PostgREST, but
              // handled defensively (array or null) in case that ever
              // changes — same convention as BadgeContext.tsx's own
              // ProfileRef for a FK embed.
              class_sessions: { start_at: string } | { start_at: string }[] | null;
            }[]
          | null) ?? []
      ).map((row) => {
        const session = Array.isArray(row.class_sessions) ? row.class_sessions[0] : row.class_sessions;
        return {
          id: row.id,
          sessionId: row.session_id,
          paymentMethod: row.payment_method as MyBooking['paymentMethod'],
          startAt: session ? new Date(session.start_at).getTime() : 0,
        };
      })
    );
    hasLoadedOnce.current = true;
  };

  useEffect(() => {
    if (!authReady) return;
    const currentUserId = user?.id ?? null;
    if (currentUserId !== lastUserId.current) {
      lastUserId.current = currentUserId;
      hasLoadedOnce.current = false;
      setSessions([]);
      setMyBookings([]);
      setHasEverBooked(false);
      setFirstClassUsed(null);
      setHasBookedDropInBefore(false);
      setError(null);
      setRefetching(false);
      setLoading(true);
    }
    if (!user) return;
    let cancelled = false;
    const isRefetch = hasLoadedOnce.current;
    if (isRefetch) setRefetching(true);
    else setLoading(true);
    refetch().finally(() => {
      if (cancelled) return;
      if (isRefetch) setRefetching(false);
      else setLoading(false);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user]);

  const sessionsByKey = useMemo(() => {
    const map = new Map<string, ClassSession>();
    for (const s of sessions) map.set(`${s.classKey}::${s.dateKey}`, s);
    return map;
  }, [sessions]);

  const bookingsBySessionId = useMemo(() => {
    const map = new Map<string, MyBooking>();
    for (const b of myBookings) map.set(b.sessionId, b);
    return map;
  }, [myBookings]);

  function rpcErrorToResult(rpcError: { message: string; code?: string } | null): BookResult {
    if (!rpcError) return { ok: true };
    // SABOTEUR ROUND: a genuine dropped connection while book_class/
    // cancel_class_booking was in flight (confirmed directly by aborting
    // the request mid call) surfaces as a raw browser error — "TypeError:
    // Failed to fetch" — shown to the member verbatim, since every branch
    // below this one just parses or forwards rpcError.message as is. This
    // has nothing to do with the booking itself (it's checked first, ahead
    // of the SQLSTATE/RAISE EXCEPTION parsing below, which only ever
    // applies once a request genuinely reached the server), and reuses the
    // same isBackendUnavailableError check every other context in this app
    // already uses for the identical class of failure.
    if (isBackendUnavailableError(rpcError)) {
      return { ok: false, code: 'NETWORK_ERROR', message: "Couldn't reach the server. Check your connection and try again." };
    }
    // SABOTEUR ROUND: a genuine Postgres unique-constraint race — two
    // tabs of the SAME member tapping FIRST TIME HERE on two different
    // classes within the same race window, each landing on its own
    // session row lock with nothing to serialize them against each
    // other — reaches the backstop unique index
    // (class_bookings_one_first_class_free_held_idx, setup.sql) instead
    // of the friendly ALREADY_USED check inside book_class(), which only
    // ever catches this when both calls hit the SAME session's row lock.
    // Confirmed directly against a real two-tab race: the losing tab's
    // error carries a real SQLSTATE ('23505' — unique_violation), never
    // the bare app-raised RAISE EXCEPTION text the code below parses, and
    // its own message is raw database text (`duplicate key value
    // violates unique constraint "..."`) that must never reach a member
    // verbatim — mapped here to the exact same message the SQL function's
    // own exists() check already raises for the ordinary, same-session
    // case, so the two are indistinguishable to the member either way.
    if (rpcError.code === '23505') {
      if (rpcError.message.includes('one_first_class_free')) {
        return { ok: false, code: 'ALREADY_USED', message: 'Your free first class is already booked.' };
      }
      return { ok: false, code: 'ALREADY_BOOKED', message: 'ALREADY_BOOKED' };
    }
    // book_class/cancel_class_booking raise plain `RAISE EXCEPTION 'CODE:
    // human text'` — the code is always the leading token up to the first
    // colon or whitespace, same convention throughout migration_023.sql.
    const code = rpcError.message.split(/[:\s]/)[0] || 'ERROR';
    if (code === 'CLASS_CANCELED') return { ok: false, code, message: 'This class was canceled.' };
    if (code === 'CLASS_STARTED') return { ok: false, code, message: 'This class has already started.' };
    return { ok: false, code, message: rpcError.message };
  }

  const value = useMemo<ClassBookingContextValue>(
    () => ({
      loading,
      refetching,
      error,
      sessions,
      myBookings,
      getSession: (classKey, dateKey) => sessionsByKey.get(`${classKey}::${dateKey}`),
      getMyBooking: (sessionId) => bookingsBySessionId.get(sessionId),
      hasEverBooked,
      firstClassUsed,
      checkFirstClassUsed,
      hasBookedDropInBefore,
      refetch,
      book: async (sessionId, paymentMethod) => {
        const { error: rpcError } = await supabase.rpc('book_class', {
          p_session_id: sessionId,
          p_payment_method: paymentMethod,
        });
        await refetch();
        return rpcErrorToResult(rpcError);
      },
      cancel: async (bookingId) => {
        const { data, error: rpcError } = await supabase.rpc('cancel_class_booking', { p_booking_id: bookingId });
        // The class goes back to normal now, not after the refund and the
        // reload below.
        if (!rpcError) setMyBookings((mine) => mine.filter((b) => b.id !== bookingId));
        // "drop in and Pilates payments auto refunded through Stripe
        // server side" — cancel_class_booking itself only ever touches
        // this app's own tables (it can't call out to Stripe from
        // Postgres); it reports back whether a real charge needs
        // refunding, and refund-booking (an Edge Function, same as every
        // other Stripe call in this app) is what actually issues it. Never
        // blocks the cancellation itself on this succeeding — the booking
        // is already cancelled by the time this runs, and a refund
        // hiccup is logged, not surfaced as "your cancel failed."
        const needsRefund = !rpcError && (data as { needs_stripe_refund?: boolean }[] | null)?.[0]?.needs_stripe_refund;
        if (needsRefund) {
          const { error: refundError } = await supabase.functions.invoke('refund-booking', { body: { bookingId } });
          if (refundError) console.error(LOG_TAG, 'refund-booking failed', refundError);
        }
        await refetch();
        return rpcErrorToResult(rpcError);
      },
    }),
    [loading, refetching, error, sessions, myBookings, sessionsByKey, bookingsBySessionId, hasEverBooked, firstClassUsed, hasBookedDropInBefore]
  );

  return <ClassBookingContext.Provider value={value}>{children}</ClassBookingContext.Provider>;
}

export function useClassBookingData() {
  const ctx = useContext(ClassBookingContext);
  if (!ctx) {
    throw new Error('useClassBookingData must be used within a ClassBookingProvider');
  }
  return ctx;
}

export const CLASS_BOOKING_WINDOW_DAYS = BOOKING_WINDOW_DAYS;

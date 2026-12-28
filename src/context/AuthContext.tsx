import React, { createContext, startTransition, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { dismissAlert } from '../lib/alert';
import { releaseAllInterruptions } from '../lib/interruptionGate';
import { resetScreenUrlToHome } from '../lib/screenUrlSync';
import { restartHomeScreenGuideForNewAccount } from '../lib/homeScreenGuideGate';
import { markSignedUpThisSession } from '../lib/signupSessionFlag';
import { supabase } from '../lib/supabaseClient';
import { whenQuiet } from '../lib/quiet';

export type AuthResult = {
  error: string | null;
  needsEmailConfirmation?: boolean;
  // Set on signUp specifically when the email is already registered — lets
  // the caller offer a direct "Sign in" link instead of just telling the
  // member to go find it themselves.
  emailAlreadyExists?: boolean;
};

type AuthContextValue = {
  // Undefined until the very first session check finishes — lets the app
  // shell hold a blank/splash frame for a moment instead of flashing the
  // signed-out onboarding flow before a real, persisted session is found.
  authReady: boolean;
  session: Session | null;
  user: User | null;
  // True once Supabase reports this session came from a password-recovery
  // link — the app shows the SET NEW PASSWORD screen instead of the normal
  // signed-in/onboarding flow while this is true (see App.tsx).
  passwordRecovery: boolean;
  clearPasswordRecovery: () => void;
  // `howTrain` is optional — only the About page's two fast-path signup
  // doors (TRAIN ONLINE / BOOK YOUR CLASS) know their answer at signup
  // time, since they skip the "how do you train?" question by design. Not
  // routed through ProfileContext's own setHowTrain because that reads
  // `user` from this same context via a separate hook instance — at the
  // exact moment signUp() resolves inside the same handler, that instance
  // may not have re-rendered from the auth listener yet, which would make
  // the write silently no-op. Writing directly here, using the id Supabase
  // just handed back in this same call, has no such race.
  // signupMeta carries the two things Round 56's email round needs at the
  // exact instant an account is created, via Supabase Auth's own
  // signUp(options.data) — which lands in auth.users.raw_user_meta_data
  // atomically with account creation, so migration_033.sql's
  // handle_new_user() trigger can read both in the SAME insert that
  // creates the profile row (no race, no second write). signupPath is the
  // most "reliably known" thing signup actually has at that moment — which
  // door it came through, feeding the owner's New Member Alert.
  // newsletterOptIn persists the Welcome screen's own checkbox for real
  // (it used to be pure client-local state — see MembershipContext's old
  // newsletterOptIn field, now removed).
  signUp: (
    email: string,
    password: string,
    howTrain?: 'online' | 'boathouse',
    signupMeta?: { signupPath: 'online_trial' | 'book_class' | 'undecided'; newsletterOptIn: boolean }
  ) => Promise<AuthResult>;
  signInWithPassword: (email: string, password: string) => Promise<AuthResult>;
  signOut: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<AuthResult>;
  updatePassword: (newPassword: string) => Promise<AuthResult>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function friendlyAuthError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('already registered') || m.includes('already exists')) {
    return 'An account already exists for that email.';
  }
  if (m.includes('invalid login credentials')) {
    return "That email and password don't match our records.";
  }
  if (m.includes('password') && (m.includes('least') || m.includes('short') || m.includes('weak'))) {
    return 'Choose a longer password (at least 6 characters).';
  }
  if (m.includes('failed to fetch') || m.includes('network')) {
    return "Can't reach the server right now. Check your connection and try again.";
  }
  return message;
}

// Wraps Supabase Auth (email + password only this round — no Apple/Google).
// This is the one source of truth for "is someone really signed in" —
// MembershipContext reads `session` from here for its own `signedUp` flag
// instead of tracking that itself, and every Supabase-backed context below
// it in the tree waits for `authReady` before doing anything.
// The auth library hands over a fresh copy of the same member on every start,
// token refresh and return to the app. Every screen reads the member from
// here, so taking each copy redrew the whole app and reread everything, in the
// very moment somebody taps. The held copy stays unless something changed.
const sameMember = (next: Session | null) => (held: Session | null) =>
  held && next && JSON.stringify(held.user) === JSON.stringify(next.user) ? held : next;

// Coming back to the app still rereads everything and redraws what depends on
// the time of day, but only once nobody is touching the screen, and as one
// redraw that steps aside for a tap.
const REREAD_AFTER_QUIET_MS = 1500;
const REREAD_AT_LATEST_MS = 6000;

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const rereadRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (typeof document === 'undefined') return;
    let cancel = () => {};
    const reread = () => {
      cancel();
      cancel = whenQuiet(
        () => startTransition(() => setSession((held) => held && { ...held, user: { ...held.user } })),
        REREAD_AFTER_QUIET_MS,
        REREAD_AT_LATEST_MS
      );
    };
    rereadRef.current = reread;
    const onVisibility = () => document.visibilityState === 'visible' && reread();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancel();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (cancelled) return;
        setSession(sameMember(data.session));
        setAuthReady(true);
      })
      .catch(() => {
        if (cancelled) return;
        // No reachable backend yet (offline, or setup.sql not run) — treat
        // as signed out rather than hanging on a blank screen forever.
        setAuthReady(true);
      });

    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(sameMember(nextSession));
      if (event === 'TOKEN_REFRESHED') rereadRef.current();
      setAuthReady(true);
      // Fires when the member lands back in the app via the emailed reset
      // link — Supabase has already signed them into a temporary session
      // for exactly this purpose.
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true);
    });

    return () => {
      cancelled = true;
      listener.subscription.unsubscribe();
    };
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      authReady,
      session,
      user: session?.user ?? null,
      passwordRecovery,
      clearPasswordRecovery: () => setPasswordRecovery(false),
      signUp: async (email, password, howTrain, signupMeta) => {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: {
              signup_path: signupMeta?.signupPath ?? null,
              newsletter_opt_in: signupMeta?.newsletterOptIn ?? false,
            },
          },
        });
        if (error) {
          const lower = error.message.toLowerCase();
          const emailAlreadyExists = lower.includes('already registered') || lower.includes('already exists');
          return { error: friendlyAuthError(error.message), emailAlreadyExists };
        }
        // With email confirmation on, Supabase returns a user but no
        // session until the link is clicked — tell the caller so it can
        // show a calm "check your email" message instead of assuming
        // they're in.
        if (!data.session) return { error: null, needsEmailConfirmation: true };
        restartHomeScreenGuideForNewAccount();
        if (howTrain && data.user) {
          // Best-effort, same fire-and-forget-tolerant pattern as every
          // other profile write in this app — a failure here just leaves
          // the answer unset (same as today), not a broken signup.
          await supabase.from('profiles').update({ how_train: howTrain }).eq('id', data.user.id);
        }
        // Marks this browser session as the one the account was created
        // in — see signupSessionFlag.ts for why, and upgradeNudge.ts for
        // the one place it's read. This is the single real signup entry
        // point every onboarding door funnels through, so marking it here
        // covers all of them at once.
        if (data.user) markSignedUpThisSession(data.user.id);
        // CHECKPOINT 8 TUNE UP 4, item 1: a brand new account always lands
        // on Community, never whatever stale path happened to be in the
        // address bar from a previous, unrelated signed out session on
        // this same device/browser.
        resetScreenUrlToHome();
        return { error: null };
      },
      signInWithPassword: async (email, password) => {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) return { error: friendlyAuthError(error.message) };
        // CHECKPOINT 8 TUNE UP 4, item 1: an email and password sign in
        // always lands on Community, never the screen a PRIOR sign out
        // left in the address bar — see resetScreenUrlToHome's own
        // comment for why this is safe for a plain refresh/checkout
        // return, which never call this function at all.
        resetScreenUrlToHome();
        return { error: null };
      },
      signOut: async () => {
        // CHECKPOINT 8 TUNE UP 4, item 1: clear the address bar back to
        // Community BEFORE the real sign out -- MainApp (and its own
        // useScreenUrlSync restore effect) unmounts the instant signedUp
        // flips false, so this has to happen here, not on the next sign
        // in's own mount, or the NEXT sign in would read back whatever
        // path this sign out leaves behind.
        resetScreenUrlToHome();
        // Round 31: AlertHost and the shared interruption gate
        // (interruptionGate.ts) are both module-level state, mounted/
        // read above the signed-in/out branch -- a free-tier upgrade
        // nudge (or anything else self-launching) that happened to be
        // showing stays showing right through the auth state flipping
        // and the screen underneath switching to the signed-out welcome
        // page, since nothing about that transition touches either of
        // them. Dismissed here, synchronously, before the actual sign-
        // out call even starts, so there's no race with how fast the
        // auth listener happens to propagate.
        dismissAlert();
        releaseAllInterruptions();
        await supabase.auth.signOut();
      },
      sendPasswordReset: async (email) => {
        const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
        if (error) return { error: friendlyAuthError(error.message) };
        return { error: null };
      },
      updatePassword: async (newPassword) => {
        const { error } = await supabase.auth.updateUser({ password: newPassword });
        if (error) return { error: friendlyAuthError(error.message) };
        return { error: null };
      },
    }),
    [authReady, session, passwordRecovery]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}

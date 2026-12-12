import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { useMembership } from './MembershipContext';
import { isBackendUnavailableError, supabase } from '../lib/supabaseClient';
import { loadJSON, saveJSON } from '../lib/storage';
import { DEFAULT_PUSH_PREFS, mergeLegacyLocalPrefs, PushPrefKey, PushPrefs } from '../lib/pushGate';

export type HowTrain = 'online' | 'boathouse';

type ProfileRow = {
  photoUri: string | null;
  name: string;
  instagramHandle: string;
  favoriteQuote: string;
  howTrain: HowTrain | null;
  isAdmin: boolean;
  // Monthly Unlimited's SHOW TOMORROW'S WORKOUT preference — defaults true
  // (see supabase's `show_tomorrows_workout boolean not null default true`)
  // so every existing member keeps seeing tomorrow's workout unless they
  // deliberately turn it off.
  showTomorrowsWorkout: boolean;
  // The spotlight tour's once-ever flag (profiles.tour_completed_at) — null
  // means "never completed or skipped," on this account, ever, on any
  // device. See TourContext, the only other reader/writer of this field.
  tourCompletedAt: Date | null;
  // Round 56 (migration_033): opted in to The Weekly Kettlebell newsletter
  // — captured at signup (see AuthContext.signUp's signupMeta) and
  // editable later in Settings. This is a real, persisted column now; it
  // used to be pure client-local state in MembershipContext, which never
  // reached the database at all.
  newsletterOptIn: boolean;
  // The Sunday Drop email's own opt-out — separate audience/decision from
  // the newsletter above. Defaults true: every signed-in member gets this
  // email unless they turn it off here.
  weeklyEmailOptIn: boolean;
  // PR #221 follow-up: a permanent, server-only record that this account
  // has had a Stripe trial at least once, on any plan — set the first
  // time any real trial starts (stripe-webhook's upsertSubscription) and
  // guarded by a monotonic, service-role-only trigger (migration_043) so
  // it can never be cleared again, unlike subscriptions.trial_end (which
  // the webhook's own onConflict: 'user_id' upsert genuinely does
  // overwrite to null the moment a later, trial-less resubscribe lands on
  // the same row). This is the authoritative signal for "has this account
  // ever trialed," read-only from the client — there is no setter here.
  hasUsedTrial: boolean;
  // CHECKPOINT 3, item 1c: the eight real-push switches (profiles.push_
  // prefs, migration_054.sql) -- see pushGate.ts's own top comment for
  // why this is one jsonb column rather than eight separate booleans.
  pushPrefs: PushPrefs;
};

const DEFAULT_PROFILE: ProfileRow = {
  photoUri: null,
  name: '',
  instagramHandle: '',
  favoriteQuote: '',
  howTrain: null,
  isAdmin: false,
  showTomorrowsWorkout: true,
  tourCompletedAt: null,
  newsletterOptIn: false,
  weeklyEmailOptIn: true,
  hasUsedTrial: false,
  pushPrefs: DEFAULT_PUSH_PREFS,
};

// CHECKPOINT 3, item 1c: "carry over any choices already saved on the
// device" -- the old, local-storage-only notification switches
// SettingsScreen.tsx used before this round, before they moved server
// side. Read and merged onto the real server value exactly once per
// device (gated by this flag), the first time the profile ever loads
// successfully on it -- never again afterward, so a later, deliberate
// server-side change on a DIFFERENT device is never clobbered back by
// this device's own stale local copy on some future load.
const PUSH_PREFS_MIGRATED_KEY = 'docsfitness.pushPrefsMigrated.v1';
const LEGACY_NOTIFICATION_PREFS_KEY = 'docsfitness.notificationPrefs.v1';

export type UpdateProfileInput = {
  name: string;
  instagramHandle: string;
  favoriteQuote: string;
  // A freshly-picked-and-cropped local URI to upload as the new avatar, the
  // already-saved public URL if unchanged, or null to leave the photo as-is.
  photoUri: string | null;
};

type ProfileContextValue = {
  // True ONLY until the profile has been fetched successfully for the very
  // first time ever — never flips true again for a later background
  // refetch (token refresh, tab refocus, a manual `retry()` call). See
  // `refetching` below for that case. Every field below keeps reporting its
  // last successfully-loaded value for the whole time a refetch is in
  // flight; none of them ever reset to DEFAULT_PROFILE mid-refetch.
  loading: boolean;
  // True only while a refetch (a fetch AFTER the first successful load) is
  // in flight. Purely informational — nothing should fail closed or fall
  // back to a default on this. Anything that fires a one-time,
  // non-retracting effect off profile state (the tour gate) must treat
  // this exactly like `loading`: don't evaluate while either is true.
  refetching: boolean;
  // Non-null only when the INITIAL fetch failed — the backend is genuinely
  // unreachable / the schema hasn't been created yet — see
  // isBackendUnavailableError. The profile screen shows this instead of
  // crashing or silently discarding edits. A refetch that errors after a
  // successful earlier load keeps the last known good profile and does not
  // populate this — see the fetch effect below.
  error: string | null;
  photoUri: string | null;
  name: string;
  instagramHandle: string;
  favoriteQuote: string;
  howTrain: HowTrain | null;
  // The real, backend-authoritative admin flag (profiles.is_admin) — this is
  // what actually gates community moderation and badge-granting server
  // side. Distinct from useMembership().isAdmin, which is only the
  // dev/preview tier toggle used for demoing UI states.
  isAdmin: boolean;
  showTomorrowsWorkout: boolean;
  // See ProfileRow.tourCompletedAt — read by TourContext to gate the
  // spotlight tour's single entry point, alongside markTourCompleted below.
  tourCompletedAt: Date | null;
  newsletterOptIn: boolean;
  weeklyEmailOptIn: boolean;
  // See ProfileRow.hasUsedTrial — read-only, no setter; permanently true
  // the moment a real trial has ever started on this account.
  hasUsedTrial: boolean;
  // See ProfileRow.pushPrefs.
  pushPrefs: PushPrefs;
  updateProfile: (input: UpdateProfileInput) => Promise<{ error: string | null }>;
  setHowTrain: (value: HowTrain) => Promise<void>;
  setNewsletterOptIn: (value: boolean) => Promise<void>;
  setWeeklyEmailOptIn: (value: boolean) => Promise<void>;
  setPushPref: (key: PushPrefKey, value: boolean) => Promise<void>;
  setShowTomorrowsWorkout: (value: boolean) => Promise<void>;
  // Writes the tour's once-ever flag — true when the tour finishes or is
  // skipped (both read as "done"), false only from the admin dev-preview
  // "RESET SPOTLIGHT TOUR" control. Optimistic locally, best-effort against
  // the backend, same pattern as setHowTrain/setShowTomorrowsWorkout above.
  markTourCompleted: (completed: boolean) => Promise<void>;
  // Re-runs the initial fetch from scratch — `loading` flips back to true.
  // Wired to the fail-closed retry screen in ResponsiveShell.
  retry: () => void;
};

const ProfileContext = createContext<ProfileContextValue | undefined>(undefined);

async function uploadAvatar(userId: string, localUri: string): Promise<string> {
  const response = await fetch(localUri);
  const blob = await response.blob();
  const extension = blob.type.includes('png') ? 'png' : 'jpg';
  const path = `${userId}/avatar-${Date.now()}.${extension}`;
  const { error: uploadError } = await supabase.storage
    .from('avatars')
    .upload(path, blob, { upsert: true, contentType: blob.type || 'image/jpeg' });
  if (uploadError) throw uploadError;
  const { data } = supabase.storage.from('avatars').getPublicUrl(path);
  return data.publicUrl;
}

// Real, backend-tied profile (display name, Instagram handle, favorite
// quote, avatar, how they train, admin flag) — one row per signed-in
// member in the `profiles` table, created automatically on sign-up (see
// supabase/setup.sql's handle_new_user trigger).
export function ProfileProvider({ children }: { children: React.ReactNode }) {
  const { user, authReady } = useAuth();
  const [profile, setProfile] = useState<ProfileRow>(DEFAULT_PROFILE);
  const [loading, setLoading] = useState(true);
  const [refetching, setRefetching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  // Same first-load-vs-refetch distinction as SubscriptionContext's
  // `hasLoadedOnce` — this effect re-runs on every `user` object identity
  // change, which includes Supabase's own periodic TOKEN_REFRESHED auth
  // event (fired on tab refocus and similar), not just a real sign-in.
  const hasLoadedOnce = useRef(false);
  // The id of whichever account this context last loaded (or attempted to
  // load) for — null while signed out. See SubscriptionContext's identical
  // `lastUserId` for why this (not `user` object identity alone) is what
  // decides a genuine identity change.
  const lastUserId = useRef<string | null>(null);

  useEffect(() => {
    if (!authReady) return;
    const currentUserId = user?.id ?? null;
    if (currentUserId !== lastUserId.current) {
      // Sign-out, sign-in, or switching accounts outright — see
      // SubscriptionContext's identical block for the full reasoning. The
      // critical part: `loading` goes to `true` here, not `false`, even on
      // sign-out (`currentUserId` null) — otherwise the render right after
      // the NEXT sign-in, before THIS effect has re-run, would read
      // "signed in, settled" over DEFAULT_PROFILE (tourCompletedAt: null)
      // as if it were real. That stale-settled read is what let the
      // spotlight tour fire again for an already-completed member
      // immediately after an interactive sign-out/sign-in, even though
      // `tour_completed_at` was set in the database the whole time.
      lastUserId.current = currentUserId;
      hasLoadedOnce.current = false;
      setProfile(DEFAULT_PROFILE);
      setRefetching(false);
      setError(null);
      setLoading(true);
    }
    if (!user) return;

    let cancelled = false;
    const isRefetch = hasLoadedOnce.current;
    if (isRefetch) {
      setRefetching(true);
      console.log('[memberState:profile] refetch start', {
        userId: user.id,
        heldIsAdmin: profile.isAdmin,
        heldTourCompletedAt: profile.tourCompletedAt ? profile.tourCompletedAt.toISOString() : null,
      });
    } else {
      setLoading(true);
      setError(null);
      console.log('[memberState:profile] fetch start', { userId: user.id });
    }

    supabase
      .from('profiles')
      .select(
        'display_name, instagram_handle, favorite_quote, avatar_url, how_train, is_admin, show_tomorrows_workout, tour_completed_at, newsletter_opt_in, weekly_email_opt_in, has_used_trial, push_prefs'
      )
      .eq('id', user.id)
      .maybeSingle()
      .then(({ data, error: fetchError }) => {
        if (cancelled) return;
        if (fetchError) {
          if (isRefetch) {
            // A refetch failing must NEVER erase a profile this member
            // already has, nor re-trigger the fail-closed retry screen —
            // keep serving the last loaded profile exactly as-is, just log
            // it. This path didn't used to exist — every failure (initial
            // or not) looked identical and both set `error` + flipped
            // `loading`, which is exactly what let a transient refetch
            // failure read as "done loading, and now broken."
            console.error('[memberState:profile] refetch error — keeping last known good state', fetchError, {
              heldIsAdmin: profile.isAdmin,
              heldTourCompletedAt: profile.tourCompletedAt ? profile.tourCompletedAt.toISOString() : null,
            });
            setRefetching(false);
            return;
          }
          // Was previously silent past this point except for the Profile
          // screen's own error banner — nothing gated on it. This is
          // specifically the error the previous round's fix could hit
          // without anyone knowing: a stale PostgREST schema cache not yet
          // aware of the tour_completed_at column added by migration_010
          // returns exactly this shape of error (400, "column ... does not
          // exist") for what looks, from Supabase's own dashboard, like a
          // successfully-run migration.
          console.error('[memberState:profile] fetch error', fetchError);
          setError(
            isBackendUnavailableError(fetchError)
              ? "Can't load your profile right now. The backend isn't reachable."
              : fetchError.message
          );
          setLoading(false);
          return;
        }
        if (isRefetch) {
          console.log('[memberState:profile] refetch success', {
            isAdmin: data?.is_admin ?? false,
            tourCompletedAt: data?.tour_completed_at ?? null,
          });
        } else {
          console.log('[memberState:profile] fetch success', {
            isAdmin: data?.is_admin ?? false,
            tourCompletedAt: data?.tour_completed_at ?? null,
          });
        }
        // CHECKPOINT 3, item 1c: merge the real server value over the
        // defaults (a partial/missing jsonb — an account that existed
        // before this round's migration ran — still gets every key),
        // then, exactly once per device, carry over whatever this device
        // already had saved locally from before these switches moved
        // server side. Writing the migrated result straight back to the
        // server (fire-and-forget, same posture as every other best-
        // effort write in this file) is what makes "carry over" durable
        // rather than a one-time local illusion that a later refetch or a
        // different device would never see.
        const serverPushPrefs: PushPrefs = { ...DEFAULT_PUSH_PREFS, ...((data?.push_prefs as Partial<PushPrefs> | null) ?? {}) };
        let effectivePushPrefs = serverPushPrefs;
        if (!isRefetch) {
          const alreadyMigrated = loadJSON<boolean>(PUSH_PREFS_MIGRATED_KEY, false);
          if (!alreadyMigrated) {
            const legacy = loadJSON<{
              newWod?: boolean;
              newChallenge?: boolean;
              commentsOnMyPosts?: boolean;
              classReminders?: boolean;
              trialEnding?: boolean;
            } | null>(LEGACY_NOTIFICATION_PREFS_KEY, null);
            const migrated = mergeLegacyLocalPrefs(serverPushPrefs, legacy);
            effectivePushPrefs = migrated;
            saveJSON(PUSH_PREFS_MIGRATED_KEY, true);
            if (legacy) {
              supabase
                .from('profiles')
                .update({ push_prefs: migrated })
                .eq('id', user.id)
                .then(() => {
                  // Best-effort — this device's own in-memory value below
                  // is already correct either way.
                });
            }
          }
        }

        setProfile({
          photoUri: data?.avatar_url ?? null,
          name: data?.display_name ?? '',
          instagramHandle: data?.instagram_handle ?? '',
          favoriteQuote: data?.favorite_quote ?? '',
          howTrain: (data?.how_train as HowTrain | null) ?? null,
          isAdmin: data?.is_admin ?? false,
          showTomorrowsWorkout: data?.show_tomorrows_workout ?? true,
          tourCompletedAt: data?.tour_completed_at ? new Date(data.tour_completed_at) : null,
          newsletterOptIn: data?.newsletter_opt_in ?? false,
          weeklyEmailOptIn: data?.weekly_email_opt_in ?? true,
          hasUsedTrial: data?.has_used_trial ?? false,
          pushPrefs: effectivePushPrefs,
        });
        hasLoadedOnce.current = true;
        if (isRefetch) {
          setRefetching(false);
        } else {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user, retryTick]);

  const value = useMemo<ProfileContextValue>(
    () => ({
      loading,
      refetching,
      error,
      photoUri: profile.photoUri,
      name: profile.name,
      instagramHandle: profile.instagramHandle,
      favoriteQuote: profile.favoriteQuote,
      howTrain: profile.howTrain,
      isAdmin: profile.isAdmin,
      showTomorrowsWorkout: profile.showTomorrowsWorkout,
      tourCompletedAt: profile.tourCompletedAt,
      newsletterOptIn: profile.newsletterOptIn,
      weeklyEmailOptIn: profile.weeklyEmailOptIn,
      hasUsedTrial: profile.hasUsedTrial,
      pushPrefs: profile.pushPrefs,
      updateProfile: async (input) => {
        if (!user) return { error: 'Not signed in.' };
        try {
          let avatarUrl = profile.photoUri;
          // A brand new local pick/crop always looks like a blob:/data:/
          // file: URI rather than the https:// public URL already saved —
          // that's the signal to actually upload it.
          if (input.photoUri && input.photoUri !== profile.photoUri && !input.photoUri.startsWith('http')) {
            avatarUrl = await uploadAvatar(user.id, input.photoUri);
          } else if (input.photoUri === null) {
            avatarUrl = null;
          }

          const { error: updateError } = await supabase
            .from('profiles')
            .update({
              display_name: input.name,
              instagram_handle: input.instagramHandle,
              favorite_quote: input.favoriteQuote,
              avatar_url: avatarUrl,
            })
            .eq('id', user.id);
          if (updateError) throw updateError;

          setProfile((prev) => ({
            ...prev,
            name: input.name,
            instagramHandle: input.instagramHandle,
            favoriteQuote: input.favoriteQuote,
            photoUri: avatarUrl,
          }));
          return { error: null };
        } catch (err) {
          const message = isBackendUnavailableError(err)
            ? "Can't save your profile right now. The backend isn't reachable."
            : err instanceof Error
              ? err.message
              : 'Something went wrong saving your profile.';
          return { error: message };
        }
      },
      setHowTrain: async (howTrain) => {
        if (!user) return;
        setProfile((prev) => ({ ...prev, howTrain }));
        const { error: updateError } = await supabase.from('profiles').update({ how_train: howTrain }).eq('id', user.id);
        if (updateError) {
          // Best-effort — the in-memory value above still lets onboarding
          // continue past the question for this session even if the write
          // didn't land, rather than blocking signup on it.
        }
      },
      setShowTomorrowsWorkout: async (value) => {
        if (!user) return;
        setProfile((prev) => ({ ...prev, showTomorrowsWorkout: value }));
        const { error: updateError } = await supabase
          .from('profiles')
          .update({ show_tomorrows_workout: value })
          .eq('id', user.id);
        if (updateError) {
          // Best-effort, same as setHowTrain above — the toggle still
          // reflects instantly on this device even if the write didn't land.
        }
      },
      setNewsletterOptIn: async (value) => {
        if (!user) return;
        setProfile((prev) => ({ ...prev, newsletterOptIn: value }));
        const { error: updateError } = await supabase.from('profiles').update({ newsletter_opt_in: value }).eq('id', user.id);
        if (updateError) {
          // Best-effort, same as setHowTrain/setShowTomorrowsWorkout above
          // — the toggle still reflects instantly on this device even if
          // the write didn't land.
        }
        // FIX ROUND, item 11a: the toggle now genuinely syncs BOTH ways —
        // switching it on adds/resubscribes the member in the real Resend
        // Audience, switching it off actually unsubscribes them there too
        // (sync-newsletter-contact, _shared/resend.ts's own
        // setContactSubscribed). Fire-and-forget, same posture as the
        // profile write above — a failed sync never blocks the toggle
        // itself from reflecting instantly on this device.
        supabase.functions.invoke('sync-newsletter-contact', { body: { subscribed: value } }).catch(() => {
          // Best-effort — never worth failing the toggle over.
        });
      },
      setWeeklyEmailOptIn: async (value) => {
        if (!user) return;
        setProfile((prev) => ({ ...prev, weeklyEmailOptIn: value }));
        const { error: updateError } = await supabase.from('profiles').update({ weekly_email_opt_in: value }).eq('id', user.id);
        if (updateError) {
          // Best-effort, same pattern as the others on this screen.
        }
      },
      // CHECKPOINT 3, item 1c: writes the WHOLE push_prefs object back
      // (never a partial jsonb merge) -- Postgres's own jsonb columns
      // have no "set just this one key" update operator as simple as a
      // plain column assignment, so the full, already-known object (this
      // device's own current value with just this one key flipped) is
      // what gets sent every time.
      setPushPref: async (key, value) => {
        if (!user) return;
        const nextPrefs = { ...profile.pushPrefs, [key]: value };
        setProfile((prev) => ({ ...prev, pushPrefs: nextPrefs }));
        const { error: updateError } = await supabase.from('profiles').update({ push_prefs: nextPrefs }).eq('id', user.id);
        if (updateError) {
          // Best-effort, same pattern as every other toggle on this screen.
        }
      },
      markTourCompleted: async (completed) => {
        if (!user) return;
        const tourCompletedAt = completed ? new Date() : null;
        setProfile((prev) => ({ ...prev, tourCompletedAt }));
        console.log('[memberState:profile] markTourCompleted write start', { completed });
        const { error: updateError } = await supabase
          .from('profiles')
          .update({ tour_completed_at: tourCompletedAt ? tourCompletedAt.toISOString() : null })
          .eq('id', user.id);
        if (updateError) {
          // Best-effort, same as setHowTrain/setShowTomorrowsWorkout above —
          // the flag still reflects instantly on this device even if the
          // write didn't land; worst case the tour can fire once more on
          // another device or a later session. Still logged, though — this
          // exact write is what migration_010 depends on actually working.
          console.error('[memberState:profile] markTourCompleted write error', updateError);
        } else {
          console.log('[memberState:profile] markTourCompleted write success');
        }
      },
      retry: () => setRetryTick((t) => t + 1),
    }),
    [loading, refetching, error, profile, user]
  );

  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

export function useProfile() {
  const ctx = useContext(ProfileContext);
  if (!ctx) {
    throw new Error('useProfile must be used within a ProfileProvider');
  }
  return ctx;
}

// The name shown around the app: the profile's custom name if the member set
// one, otherwise the name derived from their signup email.
export function useDisplayName(): string {
  const { name } = useProfile();
  const { displayName } = useMembership();
  return name.trim() || displayName;
}

// Whether this signed-in member can moderate the community / grant badges —
// true either for a real admin (profiles.is_admin, enforced for real by
// every RLS policy and trigger in supabase/setup.sql) or for the dev/preview
// "ADMIN PREVIEW" tier toggle used throughout this app for demoing UI
// states. The dev toggle is UI-only: showing an admin control it enables to
// a non-real-admin just means the resulting write is rejected server side,
// same as it always would be — this only ever widens what's *shown*, never
// what's actually allowed.
export function useCanModerate(): boolean {
  const { isAdmin: devPreviewAdmin } = useMembership();
  const { isAdmin: realAdmin } = useProfile();
  return devPreviewAdmin || realAdmin;
}

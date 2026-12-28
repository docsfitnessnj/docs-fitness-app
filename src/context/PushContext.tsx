import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { isBackendUnavailableError, supabase } from '../lib/supabaseClient';

export type PushMode = 'test' | 'live';

type PushContextValue = {
  // True until the first fetch of push_settings resolves -- defaults to
  // 'test' in the meantime, the exact "safe direction to be wrong in"
  // convention EmailContext already uses for the identical reason
  // (migration_054 itself defaults this column to 'test').
  loading: boolean;
  mode: PushMode;
  // Admin-only write (RLS-enforced on push_settings itself -- a non-admin
  // write is refused server-side regardless of what the UI shows). The
  // confirmation dialog for TEST -> LIVE lives in the admin screen itself,
  // same convention as EmailContext's own setMode.
  setMode: (next: PushMode) => Promise<{ error: string | null }>;
};

const PushContext = createContext<PushContextValue | undefined>(undefined);

export function PushProvider({ children }: { children: React.ReactNode }) {
  const { user, authReady } = useAuth();
  const [loading, setLoading] = useState(true);
  // Reading it all again on the way back into the app is not loading.
  const loadedFor = useRef<string | null>(null);
  const [mode, setModeState] = useState<PushMode>('test');

  useEffect(() => {
    if (!authReady || !user) {
      loadedFor.current = null;
      return;
    }
    if (loadedFor.current !== user.id) {
      loadedFor.current = user.id;
      setLoading(true);
    }
    let cancelled = false;

    supabase
      .from('push_settings')
      .select('mode')
      .eq('id', 1)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        // A non-admin session's own select is refused by RLS -- that's
        // expected and silent here; this context's only real consumer is
        // the admin-only PUSH SETUP screen, and every other part of the
        // app (SettingsScreen, the booking prompt) never reads push mode
        // at all, since PUSH TEST MODE only ever governs who a send is
        // addressed to server-side, never what a member's own device does.
        if (!error && data && (data.mode === 'test' || data.mode === 'live')) {
          setModeState(data.mode);
        }
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  const value = useMemo<PushContextValue>(
    () => ({
      loading,
      mode,
      setMode: async (next) => {
        const { error } = await supabase.from('push_settings').update({ mode: next }).eq('id', 1);
        if (error) {
          return {
            error: isBackendUnavailableError(error)
              ? "Can't save the push mode right now. The backend isn't reachable."
              : error.message,
          };
        }
        setModeState(next);
        return { error: null };
      },
    }),
    [loading, mode]
  );

  return <PushContext.Provider value={value}>{children}</PushContext.Provider>;
}

export function usePush() {
  const ctx = useContext(PushContext);
  if (!ctx) {
    throw new Error('usePush must be used within a PushProvider');
  }
  return ctx;
}

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { useCanModerate } from './ProfileContext';
import { fastRemoveChannel } from '../lib/deferredRealtimeChannel';
import { DocThreadSummary, getThreadSummariesMemoryCache, prefetchThreadSummaries, refetchThreadSummaries } from '../lib/docsInboxCache';
import { supabase } from '../lib/supabaseClient';

export type { DocMessage, DocThreadSummary, SendMessageInput, VoiceNote } from '../lib/docsInboxCache';

// Never-read baseline for a member whose doc_threads row somehow doesn't
// exist yet — every message from Doc counts as unread, same safe-direction
// convention GroupChatUnreadContext's own EPOCH_ISO already established.
const EPOCH_ISO = new Date(0).toISOString();

type DocsInboxContextValue = {
  // Doc's OWN thread-list loading state (DocsInboxScreen's list view) —
  // the member side never reads this; MessagesScreen gets its own loading
  // state from useDocThread.ts instead, since that's the thing it's
  // actually waiting on.
  loading: boolean;
  error: string | null;
  // ADMIN SIDE — every member's thread, newest activity first. Backed by
  // doc_thread_summaries() (migration_047) + docsInboxCache.ts's own
  // cache/prefetch, never a full scan of every message in the table.
  threads: DocThreadSummary[];
  // MEMBER SIDE — whether Doc has sent something the signed-in member
  // hasn't opened yet (drives the gold dot on the hamburger drawer's
  // MESSAGE DOC DIRECTLY row).
  myThreadUnread: boolean;
  // Generalized mark-read — called by useDocThread.ts whenever a thread
  // becomes active, or a live message arrives for it while already
  // active. Writes member_last_read_at when the signed-in account IS the
  // member this thread belongs to, admin_last_read_at otherwise — the
  // identical two-column shape doc_threads has always had, just reached
  // through one function instead of two differently-named ones.
  markRead: (memberId: string) => Promise<void>;
  // Doc only: reads the thread list again. Needs no realtime.
  refreshThreads: () => Promise<void>;
  // Doc only: makes sure this member has a doc_threads row, without which
  // the list cannot find the conversation. Never changes an existing row.
  ensureThread: (memberId: string) => Promise<boolean>;
  // The conversation on screen right now, which is never shown as unread.
  setOpenThread: (memberId: string | null) => void;
};

// Rows that did not change keep their object, so the list redraws only what
// is new, and nothing at all when nothing is.
function mergeThreads(prev: DocThreadSummary[], fresh: DocThreadSummary[], openThread: string | null) {
  const old = new Map(prev.map((t) => [t.memberId, t]));
  const next = fresh.map((t) => {
    const now = t.memberId === openThread && t.unread ? { ...t, unread: false } : t;
    const before = old.get(t.memberId);
    return before && JSON.stringify(before) === JSON.stringify(now) ? before : now;
  });
  return next.length === prev.length && next.every((t, i) => t === prev[i]) ? prev : next;
}

const DocsInboxContext = createContext<DocsInboxContextValue | undefined>(undefined);

// Mounted once, near the app root (see App.tsx) — independent of whether
// MESSAGE DOC or DOC'S INBOX is actually open, the same standing
// GroupChatUnreadProvider already established, so the unread dot on either
// side's hamburger-drawer row can show a live value without that screen
// ever having been opened yet.
export function DocsInboxProvider({ children }: { children: React.ReactNode }) {
  const { user, authReady } = useAuth();
  const isAdmin = useCanModerate();

  const initialThreads = useMemo(() => getThreadSummariesMemoryCache(), []);
  const [threads, setThreads] = useState<DocThreadSummary[]>(initialThreads ?? []);
  const [threadsLoading, setThreadsLoading] = useState(() => !initialThreads);
  const [myThreadUnread, setMyThreadUnread] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const openThreadRef = useRef<string | null>(null);
  const setOpenThread = useCallback((memberId: string | null) => {
    openThreadRef.current = memberId;
  }, []);

  const refreshThreads = useCallback(async () => {
    if (!isAdmin) return;
    const fresh = await refetchThreadSummaries();
    if (!fresh) return;
    setThreads((prev) => mergeThreads(prev, fresh, openThreadRef.current));
    setError(null);
  }, [isAdmin]);

  const ensureThread = useCallback(async (memberId: string) => {
    const { error: writeError } = await supabase
      .from('doc_threads')
      .upsert({ member_id: memberId }, { onConflict: 'member_id', ignoreDuplicates: true });
    return !writeError;
  }, []);

  // ADMIN — the thread list. Cache-first (above, via initialThreads), then
  // a real fetch; kept live by a realtime subscription that simply
  // re-runs the same cheap RPC rather than trying to incrementally patch
  // one thread's own summary from a bare INSERT/DELETE payload — this is
  // a coaching inbox, not a busy chat, so a fresh small RPC call per live
  // message is the simplest correct choice, not a meaningful cost.
  useEffect(() => {
    if (!authReady || !user || !isAdmin) {
      setThreadsLoading(false);
      return;
    }
    let cancelled = false;
    prefetchThreadSummaries().then((fresh) => {
      if (cancelled) return;
      if (fresh) {
        setThreads((prev) => mergeThreads(prev, fresh, openThreadRef.current));
        setError(null);
      } else if (!initialThreads) {
        setError("Can't load messages right now.");
      }
      setThreadsLoading(false);
    });
    const refetchSummaries = () => {
      refetchThreadSummaries().then((fresh) => {
        if (!cancelled && fresh) setThreads((prev) => mergeThreads(prev, fresh, openThreadRef.current));
      });
    };
    const channel = supabase
      .channel(`doc-thread-summaries-live-${user.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'doc_messages' }, refetchSummaries)
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'doc_messages' }, refetchSummaries)
      .subscribe();
    return () => {
      cancelled = true;
      fastRemoveChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user, isAdmin]);

  // MEMBER — whether Doc has sent something unread. A cheap count query,
  // the same shape GroupChatUnreadContext's own initial-count effect
  // already uses, never a fetch of the thread's own messages.
  useEffect(() => {
    if (!authReady || !user || isAdmin) {
      setMyThreadUnread(false);
      return;
    }
    let cancelled = false;
    supabase
      .from('doc_threads')
      .select('member_last_read_at')
      .eq('member_id', user.id)
      .maybeSingle()
      .then(({ data }) => {
        const since = (data as { member_last_read_at: string } | null)?.member_last_read_at ?? EPOCH_ISO;
        return supabase
          .from('doc_messages')
          .select('id', { count: 'exact', head: true })
          .eq('member_id', user.id)
          .neq('sender_id', user.id)
          .gt('created_at', since);
      })
      .then((res) => {
        if (cancelled) return;
        setMyThreadUnread((res.count ?? 0) > 0);
      });
    const channel = supabase
      .channel(`doc-thread-my-unread-${user.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'doc_messages', filter: `member_id=eq.${user.id}` }, (payload) => {
        const row = payload.new as { sender_id: string };
        if (row.sender_id !== user.id && openThreadRef.current !== user.id) setMyThreadUnread(true);
      })
      .subscribe();
    return () => {
      cancelled = true;
      fastRemoveChannel(channel);
    };
  }, [authReady, user, isAdmin]);

  const markRead = useCallback(
    async (memberId: string) => {
      if (!user) return;
      const isMine = memberId === user.id;
      const patch = isMine ? { member_last_read_at: new Date().toISOString() } : { admin_last_read_at: new Date().toISOString() };
      if (isMine) setMyThreadUnread(false);
      else setThreads((prev) => prev.map((t) => (t.memberId === memberId ? { ...t, unread: false } : t)));
      await supabase.from('doc_threads').upsert({ member_id: memberId, ...patch }, { onConflict: 'member_id' });
    },
    [user]
  );

  const value = useMemo<DocsInboxContextValue>(
    () => ({ loading: threadsLoading, error, threads, myThreadUnread, markRead, refreshThreads, ensureThread, setOpenThread }),
    [threadsLoading, error, threads, myThreadUnread, markRead, refreshThreads, ensureThread, setOpenThread]
  );

  return <DocsInboxContext.Provider value={value}>{children}</DocsInboxContext.Provider>;
}

export function useDocsInbox() {
  const ctx = useContext(DocsInboxContext);
  if (!ctx) {
    throw new Error('useDocsInbox must be used within a DocsInboxProvider');
  }
  return ctx;
}

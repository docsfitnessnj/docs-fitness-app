import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { fastRemoveChannel } from '../lib/deferredRealtimeChannel';
import { syncAppBadge } from '../lib/webPushClient';
import { supabase } from '../lib/supabaseClient';
import { keepSame } from '../lib/keepSame';

// CHECKPOINT 3 TUNE UP 3: the real notification inbox -- every item this
// member was ever sent, regardless of their own push_prefs for that type
// (migration_058's enqueue_push inserts into notifications
// unconditionally, item 2's own "a member who never turned on push still
// gets every item in their inbox"). No tier gate at all -- unlike DOC'S
// GROUP CHAT (fullContentAccess-gated), every signed-in account, booking
// only or Dockside included, can receive a class reminder, a reply, an
// announcement, and so on, so every signed-in account gets a real inbox.
export type NotificationRow = {
  id: string;
  type: string;
  title: string;
  body: string;
  url: string;
  createdAt: number;
  readAt: number | null;
};

type NotificationRpcRow = {
  id: string;
  type: string;
  title: string;
  body: string;
  url: string;
  created_at: string;
  read_at: string | null;
};

function fromRpcRow(row: NotificationRpcRow): NotificationRow {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    url: row.url,
    createdAt: new Date(row.created_at).getTime(),
    readAt: row.read_at ? new Date(row.read_at).getTime() : null,
  };
}

type NotificationsContextValue = {
  notifications: NotificationRow[];
  loading: boolean;
  error: string | null;
  // Uncapped -- the bell's own red badge is what applies the "9+" cap for
  // display, kept uncapped here so nothing downstream has to guess
  // whether a displayed "9+" means exactly 10 or 400.
  unreadCount: number;
  hasUnreadOfType: (type: string) => boolean;
  markRead: (id: string) => void;
  markAllRead: () => void;
  // Item 4's own tab dot -- called the instant a member opens DOC'S COWS
  // or YOUR WORKOUTS, independent of whether they ever tap the matching
  // inbox row at all. The same real read_at either way.
  markTypeRead: (type: string) => void;
  refetch: () => void;
};

const NotificationsContext = createContext<NotificationsContextValue>({
  notifications: [],
  loading: false,
  error: null,
  unreadCount: 0,
  hasUnreadOfType: () => false,
  markRead: () => {},
  markAllRead: () => {},
  markTypeRead: () => {},
  refetch: () => {},
});

export function useNotifications() {
  return useContext(NotificationsContext);
}

// Mounted once, near the app root (see App.tsx) -- the same standing
// GroupChatUnreadProvider/DocsInboxProvider shape already established, so
// the bell's own count and the tab dots can both show a live value
// without the NOTIFICATIONS screen ever having been opened.
export function NotificationsProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id;
  const active = !!userId;

  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [loading, setLoading] = useState(true);
  // Reading it all again on the way back into the app is not loading.
  const loadedFor = useRef<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refetchTick, setRefetchTick] = useState(0);

  const refetch = useCallback(() => setRefetchTick((t) => t + 1), []);

  useEffect(() => {
    if (!active || !userId) {
      loadedFor.current = null;
      setNotifications([]);
      setLoading(false);
      setError(null);
      return;
    }
    let cancelled = false;
    if (loadedFor.current !== userId) {
      loadedFor.current = userId;
      setLoading(true);
    }
    (async () => {
      try {
        // No pagination -- "a list of every notification this member was
        // sent," per the brief's own wording. A real scale concern for a
        // very old account, flagged rather than silently fixed with an
        // unrequested cap.
        const { data, error: fetchError } = await supabase
          .from('notifications')
          .select('id, type, title, body, url, created_at, read_at')
          .eq('user_id', userId)
          .order('created_at', { ascending: false });
        if (cancelled) return;
        if (fetchError) {
          console.error('[notifications] fetch failed', fetchError);
          setError("Can't load your notifications right now.");
          setLoading(false);
          return;
        }
        setNotifications(keepSame(((data ?? []) as NotificationRpcRow[]).map(fromRpcRow)));
        setError(null);
        setLoading(false);
      } catch (err) {
        if (!cancelled) {
          console.error('[notifications] fetch failed', err);
          setError("Can't load your notifications right now.");
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [active, userId, refetchTick]);

  // Live updates while the member is anywhere in the app -- a brand new
  // item prepends (it's always the newest, by construction), a read_at
  // change (another device/tab marking something read) patches in place.
  // Filtered server-side to this member's own rows, the same per-user
  // channel shape DocsInboxContext's own myThreadUnread effect already
  // established, never a broadcast-then-filter-client-side subscription
  // to every OTHER member's rows too.
  useEffect(() => {
    if (!active || !userId) return;
    const mountId = Math.random().toString(36).slice(2);
    const filter = `user_id=eq.${userId}`;
    const channel = supabase
      .channel(`notifications-live-${userId}-${mountId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter }, (payload) => {
        const row = fromRpcRow(payload.new as NotificationRpcRow);
        setNotifications((prev) => (prev.some((n) => n.id === row.id) ? prev : [row, ...prev]));
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'notifications', filter }, (payload) => {
        const row = fromRpcRow(payload.new as NotificationRpcRow);
        setNotifications((prev) => prev.map((n) => (n.id === row.id ? row : n)));
      })
      .subscribe();
    return () => {
      fastRemoveChannel(channel);
    };
  }, [active, userId]);

  // Coming back to the front re-syncs with whatever happened elsewhere
  // (another device marking something read) -- the same real trigger the
  // old reset-on-foreground mechanism used, now a refetch instead of a
  // reset.
  useEffect(() => {
    if (!active || typeof document === 'undefined') return;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') refetch();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [active, refetch]);

  const unreadCount = useMemo(() => notifications.filter((n) => n.readAt === null).length, [notifications]);

  const hasUnreadOfType = useCallback(
    (type: string) => notifications.some((n) => n.type === type && n.readAt === null),
    [notifications]
  );

  // Item 3: the real device badge always equals the real inbox's own
  // unread count -- never a separate, maintained number. Only syncs once
  // the first real fetch has actually resolved, so a brand-new mount
  // never flashes a bogus 0 over whatever the device already correctly
  // shows for a split second before the real count arrives.
  useEffect(() => {
    if (!active || loading) return;
    syncAppBadge(unreadCount);
  }, [active, loading, unreadCount]);

  const markRead = useCallback(
    (id: string) => {
      setNotifications((prev) =>
        prev.some((n) => n.id === id && n.readAt === null)
          ? prev.map((n) => (n.id === id && n.readAt === null ? { ...n, readAt: Date.now() } : n))
          : prev
      );
      supabase
        .rpc('mark_notification_read', { p_notification_id: id })
        .then(({ error: rpcError }) => {
          if (rpcError) console.error('[notifications] mark_notification_read failed', rpcError);
        });
    },
    []
  );

  const markAllRead = useCallback(() => {
    const now = Date.now();
    setNotifications((prev) => prev.map((n) => (n.readAt === null ? { ...n, readAt: now } : n)));
    supabase
      .rpc('mark_all_notifications_read')
      .then(({ error: rpcError }) => {
        if (rpcError) console.error('[notifications] mark_all_notifications_read failed', rpcError);
      });
  }, []);

  const markTypeRead = useCallback((type: string) => {
    const now = Date.now();
    // SPEED ROUND: this runs on every tab switch, so with nothing unread it
    // hands back the same list and nothing on screen is drawn again.
    setNotifications((prev) =>
      prev.some((n) => n.type === type && n.readAt === null)
        ? prev.map((n) => (n.type === type && n.readAt === null ? { ...n, readAt: now } : n))
        : prev
    );
    supabase
      .rpc('mark_notifications_of_type_read', { p_type: type })
      .then(({ error: rpcError }) => {
        if (rpcError) console.error('[notifications] mark_notifications_of_type_read failed', rpcError);
      });
  }, []);

  const value = useMemo(
    () => ({ notifications, loading, error, unreadCount, hasUnreadOfType, markRead, markAllRead, markTypeRead, refetch }),
    [notifications, loading, error, unreadCount, hasUnreadOfType, markRead, markAllRead, markTypeRead, refetch]
  );

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

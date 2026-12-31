import { afterPaint } from './afterPaint';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useDocsInbox } from '../context/DocsInboxContext';
import {
  DOC_THREAD_PAGE_SIZE,
  DocMessage,
  DocThreadCacheState,
  MessageRow,
  MESSAGE_SELECT,
  SendMessageInput,
  getAdminThreadMemoryCache,
  getMyThreadMemoryCache,
  persistMyThreadState,
  refreshReactionsFor,
  rowToMessage,
  setAdminThreadMemoryCache,
  uploadMessageFile,
} from './docsInboxCache';
import { fastRemoveChannel } from './deferredRealtimeChannel';
import { isBackendUnavailableError, supabase } from './supabaseClient';
import { showUndoToast } from './undoToast';

// MESSAGE DOC ROUND, JOB 1 — the one thread-conversation hook, shared by
// the member's own thread (MessagesScreen) and whichever thread Doc has
// open in her inbox (DocsInboxScreen's detail view). Both sides write into
// the exact same doc_threads / doc_messages rows, told apart only by
// `mine` below (whether the signed-in account IS the member this thread
// belongs to, or is viewing/replying to it as Doc) — which also decides
// which cache this reads from/writes to (the member's own thread persists
// to localStorage; an admin-opened thread stays memory-only for this tab's
// session — see docsInboxCache.ts's own header comment for why) and which
// of doc_threads' two "last read" columns markRead touches.
export function useDocThread(memberId: string | null, active: boolean) {
  const { user, authReady } = useAuth();
  const inbox = useDocsInbox();
  const mine = !!user && memberId === user.id;

  const initialCache = useMemo(() => (memberId ? (mine ? getMyThreadMemoryCache() : getAdminThreadMemoryCache(memberId)) : null), [memberId, mine]);
  const [messages, setMessages] = useState<DocMessage[]>(() => initialCache?.messages ?? []);
  const [loading, setLoading] = useState(() => !initialCache);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreOlder, setHasMoreOlder] = useState(() => initialCache?.hasMoreOlder ?? true);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  // Read inside the realtime subscription's own handlers below, which are
  // created once per [active, user, memberId] effect run — never
  // re-created just because hasMoreOlder itself changes — so a plain
  // closure over the state variable there would persist a stale value
  // into the cache. The ref is always current; every OTHER call to
  // persist() below already has its own freshly-computed hasMoreOlder
  // value in hand and doesn't need it.
  const hasMoreOlderRef = useRef(hasMoreOlder);
  hasMoreOlderRef.current = hasMoreOlder;

  // TUNE UP 14, item 2 -- the same "skip the realtime echo of a reaction
  // THIS viewer just placed, since the optimistic update already applied
  // it" guard useGroupChat.ts's own toggleReaction/realtime handlers share.
  const pendingReactionKeysRef = useRef<Set<string>>(new Set());

  const persist = (state: DocThreadCacheState) => {
    if (!memberId) return;
    if (mine) persistMyThreadState(state);
    else setAdminThreadMemoryCache(memberId, state);
  };

  // Reset local state the instant the viewed thread itself changes (e.g.
  // Doc backing out of one member's thread and opening a different one) —
  // each memberId gets its own cache lookup above via the memoized
  // initialCache, but React doesn't know to re-run that lazy useState
  // initializer on a prop change, only on a genuinely fresh mount; since
  // this hook is called from the SAME component instance across different
  // memberId values (DocsInboxScreen keeps one mounted <DocThreadView>,
  // just feeding it a different hook result), this effect re-seeds from
  // the newly-selected thread's own cache whenever memberId changes.
  useEffect(() => {
    const cache = memberId ? (mine ? getMyThreadMemoryCache() : getAdminThreadMemoryCache(memberId)) : null;
    setMessages(cache?.messages ?? []);
    setLoading(!cache);
    setHasMoreOlder(cache?.hasMoreOlder ?? true);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberId]);

  // Initial load / "what's new" refresh — identical shape to useGroupChat's
  // own initial-load effect: the newest DOC_THREAD_PAGE_SIZE messages on a
  // genuinely first open, or just what's newer than the cache's own newest
  // message on every reopen after that.
  useEffect(() => {
    if (!active || !authReady || !user || !memberId) return;
    let cancelled = false;
    const cachedAtOpen = mine ? getMyThreadMemoryCache() : getAdminThreadMemoryCache(memberId);
    if (!cachedAtOpen) setLoading(true);
    setError(null);

    const query = cachedAtOpen
      ? supabase
          .from('doc_messages')
          .select(MESSAGE_SELECT)
          .eq('member_id', memberId)
          .gt('created_at', new Date(cachedAtOpen.messages[cachedAtOpen.messages.length - 1]?.createdAt ?? 0).toISOString())
          .order('created_at', { ascending: true })
      : supabase.from('doc_messages').select(MESSAGE_SELECT).eq('member_id', memberId).order('created_at', { ascending: false }).limit(DOC_THREAD_PAGE_SIZE);

    query.then(({ data, error: fetchError }) => {
      if (cancelled) return;
      if (fetchError) {
        // A cached reopen already has something real on screen — a failed
        // "what's new" refresh quietly leaves it as-is rather than
        // replacing a working view with an error notice.
        if (!cachedAtOpen) {
          setError(isBackendUnavailableError(fetchError) ? "Can't load this conversation right now." : fetchError.message);
          setLoading(false);
        }
        return;
      }
      const rows = (data as unknown as MessageRow[]) ?? [];
      if (cachedAtOpen) {
        // TUNE UP 14, item 2 -- the same open-time reaction-refresh fix
        // docsInboxCache.ts's own prefetchMyThread already applies to its
        // background prefetch, applied here too so it also covers the
        // actual "open this exact thread" moment -- for BOTH the member's
        // own thread and whichever thread Doc has open, since this effect
        // runs for mine and admin-opened threads alike.
        refreshReactionsFor(
          cachedAtOpen.messages.map((m) => m.id),
          user.id
        ).then((refreshed) => {
          if (cancelled || refreshed.size === 0) return;
          setMessages((prev) => {
            const next = prev.map((m) => {
              const r = refreshed.get(m.id);
              return r ? { ...m, reactions: r.reactions, myReactions: r.myReactions } : m;
            });
            persist({ messages: next, hasMoreOlder: hasMoreOlderRef.current });
            return next;
          });
        });
        if (rows.length > 0) {
          setMessages((prev) => {
            const existingIds = new Set(prev.map((m) => m.id));
            const fresh = rows.filter((r) => !existingIds.has(r.id)).map((r) => rowToMessage(r, user.id));
            const next = fresh.length > 0 ? [...prev, ...fresh] : prev;
            persist({ messages: next, hasMoreOlder: cachedAtOpen.hasMoreOlder });
            return next;
          });
        }
      } else {
        const next = [...rows].reverse().map((r) => rowToMessage(r, user.id));
        const nextHasMoreOlder = rows.length === DOC_THREAD_PAGE_SIZE;
        setMessages(next);
        setHasMoreOlder(nextHasMoreOlder);
        persist({ messages: next, hasMoreOlder: nextHasMoreOlder });
      }
      setError(null);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, authReady, user, memberId]);

  useEffect(() => {
    if (!active || !memberId) return;
    inbox.setOpenThread(memberId);
    return () => inbox.setOpenThread(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, memberId]);

  // Opening this thread is "read everything up to now" — clears whichever
  // side's unread dot this thread drives, immediately, same as
  // useGroupChat calling markRead() on becoming active.
  useEffect(() => {
    // After the conversation is showing: this redraws the list behind it.
    if (active && memberId) return afterPaint(() => inbox.markRead(memberId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, memberId]);

  // Live messages for this specific thread. Filtered to this one memberId
  // (unlike group chat, which has exactly one shared conversation) — a
  // unique-per-mount topic, same reasoning as every other useGroupChat
  // channel: a fast reopen of the same thread should never risk reclaiming
  // a still-tearing-down channel from a moment ago.
  useEffect(() => {
    if (!active || !user || !memberId) return;
    const mountId = Math.random().toString(36).slice(2);
    const filter = `member_id=eq.${memberId}`;
    const channel = supabase
      .channel(`doc-thread-live-${memberId}-${mountId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'doc_messages', filter }, (payload) => {
        const row = payload.new as MessageRow;
        setMessages((prev) => {
          if (prev.some((m) => m.id === row.id)) return prev;
          const next = [...prev, rowToMessage(row, user.id)];
          persist({ messages: next, hasMoreOlder: hasMoreOlderRef.current });
          return next;
        });
        // A live message from the other side while this thread is open is,
        // by definition, already seen — keep the read marker current so
        // closing right after never leaves a gap that would wrongly
        // resurrect the unread dot (same reasoning GroupChatUnreadContext's
        // own comment gives for the identical "mark read again on every
        // new message seen while active" rule).
        if (row.sender_id !== user.id) inbox.markRead(memberId);
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'doc_messages', filter }, (payload) => {
        const oldRow = payload.old as { id?: string };
        if (!oldRow.id) return;
        setMessages((prev) => {
          const next = prev.filter((m) => m.id !== oldRow.id);
          persist({ messages: next, hasMoreOlder: hasMoreOlderRef.current });
          return next;
        });
      })
      // TUNE UP 14, item 2 -- the identical live reaction sync useGroupChat's
      // own two group_chat_cheers handlers already implement, mirrored here
      // onto this same per-thread channel. Deliberately unfiltered (unlike
      // the two doc_messages handlers above) -- doc_message_cheers has no
      // member_id column of its own to filter on, so this subscribes to
      // every cheer row in the table; RLS (a thread's own member or admin
      // can read its cheers) governs what Realtime actually delivers, and
      // `if (m.id !== row.message_id) return m` below is a correct no-op
      // for any row belonging to a message this hook doesn't have loaded.
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'doc_message_cheers' }, (payload) => {
        const row = payload.new as { message_id: string; member_id: string; emoji: string };
        const mine = row.member_id === user.id;
        const key = `${row.message_id}:${row.emoji}`;
        if (mine && pendingReactionKeysRef.current.has(key)) {
          pendingReactionKeysRef.current.delete(key);
          return;
        }
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== row.message_id) return m;
            return {
              ...m,
              reactions: { ...m.reactions, [row.emoji]: (m.reactions[row.emoji] ?? 0) + 1 },
              myReactions: mine && !m.myReactions.includes(row.emoji) ? [...m.myReactions, row.emoji] : m.myReactions,
            };
          })
        );
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'doc_message_cheers' }, (payload) => {
        const row = payload.old as { message_id?: string; member_id?: string; emoji?: string };
        if (!row.message_id || !row.emoji) return;
        const mine = row.member_id === user.id;
        const key = `${row.message_id}:${row.emoji}`;
        if (mine && pendingReactionKeysRef.current.has(key)) {
          pendingReactionKeysRef.current.delete(key);
          return;
        }
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== row.message_id) return m;
            return {
              ...m,
              reactions: { ...m.reactions, [row.emoji!]: Math.max(0, (m.reactions[row.emoji!] ?? 0) - 1) },
              myReactions: mine ? m.myReactions.filter((e) => e !== row.emoji) : m.myReactions,
            };
          })
        );
      })
      .subscribe();
    return () => {
      fastRemoveChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, user, memberId]);

  const loadOlder = async () => {
    if (loadingOlder || !hasMoreOlder || messages.length === 0 || !memberId) return;
    setLoadingOlder(true);
    const oldest = messages[0];
    const { data, error: fetchError } = await supabase
      .from('doc_messages')
      .select(MESSAGE_SELECT)
      .eq('member_id', memberId)
      .lt('created_at', new Date(oldest.createdAt).toISOString())
      .order('created_at', { ascending: false })
      .limit(DOC_THREAD_PAGE_SIZE);
    if (!fetchError && data) {
      const rows = data as unknown as MessageRow[];
      const older = [...rows].reverse().map((r) => rowToMessage(r, user?.id));
      const nextHasMoreOlder = rows.length === DOC_THREAD_PAGE_SIZE;
      setMessages((prev) => {
        const next = [...older, ...prev];
        persist({ messages: next, hasMoreOlder: nextHasMoreOlder });
        return next;
      });
      setHasMoreOlder(nextHasMoreOlder);
    }
    setLoadingOlder(false);
  };

  const sendMessage = async (input: SendMessageInput): Promise<boolean> => {
    if (!user || !memberId) return false;
    const text = input.text.trim();
    if (!text && !input.media && !input.voice) return false;
    setSending(true);
    try {
      // Doc writing to somebody who is not in the list yet. Before the message,
      // because a new row starts the member as having read everything up to now.
      if (!mine && !inbox.threads.some((t) => t.memberId === memberId) && !(await inbox.ensureThread(memberId))) return false;
      let mediaUrl: string | null = null;
      let mediaType: 'image' | 'video' | null = null;
      if (input.media) {
        mediaUrl = await uploadMessageFile(memberId, input.media.uri, input.media.type);
        mediaType = input.media.type;
      }
      let voiceUrl: string | null = null;
      let voiceDurationMs: number | null = null;
      if (input.voice) {
        voiceUrl = await uploadMessageFile(memberId, input.voice.uri, 'voice');
        voiceDurationMs = input.voice.durationMs;
      }
      const { data, error: insertError } = await supabase
        .from('doc_messages')
        .insert({
          member_id: memberId,
          sender_id: user.id,
          body: text,
          media_url: mediaUrl,
          media_type: mediaType,
          voice_url: voiceUrl,
          voice_duration_ms: voiceDurationMs,
        })
        .select(MESSAGE_SELECT)
        .single();
      if (insertError) throw insertError;
      const realRow = data as unknown as MessageRow;
      setMessages((prev) => {
        if (prev.some((m) => m.id === realRow.id)) return prev; // Realtime echo already added it
        const next = [...prev, rowToMessage(realRow, user.id)];
        persist({ messages: next, hasMoreOlder });
        return next;
      });
      if (!mine) inbox.refreshThreads();
      return true;
    } catch {
      // A failed SEND is never the same as a failed LOAD — `error` above
      // is reserved for "this whole thread couldn't be fetched"; a single
      // failed send just returns false, same as before this round, and
      // DocThreadView's own existing alert (plus restoring the typed
      // draft) is still exactly what the member sees.
      return false;
    } finally {
      setSending(false);
    }
  };

  // EDIT EVERYTHING ROUND, item 3/4 — this is a real, hard DELETE (unlike
  // group chat's own soft-delete), so the real write is deferred to the
  // shared undo bar's own onCommit instead: gone from the list right away,
  // but the actual DELETE only runs once the bar's own window expires with
  // no undo (showUndoToast's own "delete only after the bar disappears"
  // shape — the other option this round's brief explicitly allows,
  // alongside ChallengeContext/CommunityContext's immediate-write-plus-
  // undo-reverses-it shape).
  const unsendMessage = (id: string) => {
    const removed = messages.find((m) => m.id === id);
    if (!removed) return;
    const restoreLocally = () => {
      setMessages((prev) => {
        if (prev.some((m) => m.id === id)) return prev;
        const next = [...prev, removed].sort((a, b) => a.createdAt - b.createdAt);
        persist({ messages: next, hasMoreOlder });
        return next;
      });
    };
    setMessages((prev) => {
      const next = prev.filter((m) => m.id !== id);
      persist({ messages: next, hasMoreOlder });
      return next;
    });
    showUndoToast(
      'Message deleted.',
      restoreLocally,
      async () => {
        const { error: deleteError } = await supabase.from('doc_messages').delete().eq('id', id);
        // Same silent-restore-on-failure behavior this function always
        // had — the write genuinely failed, so the message is still
        // really there; nothing was ever surfaced to the member for this
        // specific case before this round either.
        if (deleteError) restoreLocally();
      }
    );
  };

  // TUNE UP 12, item 3 -- the sender's own message, edited in place. Only
  // the sender can ever reach this (checked both here and, as the real
  // guarantee, by the doc_messages_edit_rules trigger + the brand-new
  // "the sender can edit their own message" RLS policy, migration_061 --
  // never admin-on-someone-else's-message, matching the brief exactly).
  // Optimistic, same shape as sendMessage/unsendMessage above: update the
  // local copy right away, restore it if the real write fails.
  const editMessage = (id: string, newBody: string): boolean => {
    const trimmed = newBody.trim();
    if (!trimmed) return false;
    const original = messages.find((m) => m.id === id);
    if (!original || !user || original.senderId !== user.id) return false;
    setMessages((prev) => {
      const next = prev.map((m) => (m.id === id ? { ...m, text: trimmed, editedAt: Date.now() } : m));
      persist({ messages: next, hasMoreOlder });
      return next;
    });
    supabase
      .from('doc_messages')
      .update({ body: trimmed })
      .eq('id', id)
      .then(({ error: updateError }) => {
        if (!updateError) return;
        setMessages((prev) => {
          const next = prev.map((m) => (m.id === id ? original : m));
          persist({ messages: next, hasMoreOlder });
          return next;
        });
      });
    return true;
  };

  // TUNE UP 14, item 2 -- the exact same optimistic-update-then-real-write
  // shape useGroupChat.ts's own toggleReaction already uses, adapted for
  // doc_message_cheers. No notification of any kind is ever raised by a
  // reaction, per the brief -- this never calls enqueue_push or anything
  // like it, only a plain insert/delete on doc_message_cheers.
  const toggleReaction = async (message: DocMessage, emoji: string) => {
    if (!user || !memberId) return;
    const wasActive = message.myReactions.includes(emoji);
    const key = `${message.id}:${emoji}`;
    pendingReactionKeysRef.current.add(key);

    const applyDelta = (delta: number, active: boolean) => {
      setMessages((prev) => {
        const next = prev.map((m) => {
          if (m.id !== message.id) return m;
          return {
            ...m,
            reactions: { ...m.reactions, [emoji]: Math.max(0, (m.reactions[emoji] ?? 0) + delta) },
            myReactions: active ? [...m.myReactions.filter((e) => e !== emoji), emoji] : m.myReactions.filter((e) => e !== emoji),
          };
        });
        persist({ messages: next, hasMoreOlder: hasMoreOlderRef.current });
        return next;
      });
    };

    applyDelta(wasActive ? -1 : 1, !wasActive);

    try {
      const { error: writeError } = wasActive
        ? await supabase.from('doc_message_cheers').delete().eq('message_id', message.id).eq('member_id', user.id).eq('emoji', emoji)
        : await supabase.from('doc_message_cheers').insert({ message_id: message.id, member_id: user.id, emoji });
      if (writeError) throw writeError;
    } catch {
      pendingReactionKeysRef.current.delete(key);
      applyDelta(wasActive ? 1 : -1, wasActive);
    }
  };

  return useMemo(
    () => ({ loading, loadingOlder, hasMoreOlder, error, messages, sending, sendMessage, unsendMessage, editMessage, toggleReaction, loadOlder }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loading, loadingOlder, hasMoreOlder, error, messages, sending]
  );
}

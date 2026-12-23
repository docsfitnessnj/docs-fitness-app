import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { REACTION_EMOJIS } from '../context/CommunityContext';
import { useGroupChatUnread } from '../context/GroupChatUnreadContext';
import { useDisplayName, useProfile } from '../context/ProfileContext';
import { deferRemoveChannel, fastRemoveChannel, getOrCreateChannel } from './deferredRealtimeChannel';
import { downscaleImageForUpload } from './downscaleImage';
import {
  GROUP_CHAT_PAGE_SIZE,
  GroupChatMessage,
  MessageRow,
  MESSAGE_SELECT,
  clearGroupChatCache as clearPersistedGroupChatCache,
  getGroupChatMemoryCache,
  persistGroupChatState,
  refreshReactionsFor,
  rowToMessage,
} from './groupChatCache';
import { ViewableMedia } from './media';
import { describeChatFailure, isBackendUnavailableError, supabase, uploadFileWithProgress } from './supabaseClient';
import { showUndoToast } from './undoToast';
import { captureVideoThumbnail } from './videoThumbnail';

export type { GroupChatMessage } from './groupChatCache';

// Supabase's current plan caps a single uploaded file at 50MB — this is the
// ONE place that number lives app-wide. A real iPhone video around a minute
// long routinely exceeds it, which used to fail silently late (after the
// whole upload had already run) with a generic "check your connection"
// message that had nothing to do with what actually happened. Checked
// client-side, before any upload begins (see sendMessage below), against
// the file's REAL size — not an estimate from its duration — so the limit
// stays accurate for photos too, not just video. When the Supabase plan
// upgrades and the real cap rises, this is the one line that needs to
// change (see also migration_016.sql, which sets the same number explicitly
// on the group-chat-media bucket's own file_size_limit server-side — keep
// both in sync).
const MAX_GROUP_CHAT_UPLOAD_BYTES = 50 * 1024 * 1024; // 50MB

const VIDEO_TOO_LARGE_MESSAGE = 'Video too big. Trim it to under 45 seconds and try again.';
const PHOTO_TOO_LARGE_MESSAGE = "That photo is too big to send. Try a smaller one.";

// Re-exported under its original name/location — SettingsScreen.tsx's own
// sign-out flow already imports this from here, and this just forwards to
// the real implementation (PERFORMANCE ROUND: now data-layer code in
// groupChatCache.ts, not this file) rather than needing that call site
// touched too.
export const clearGroupChatCache = clearPersistedGroupChatCache;

// FIX 3b (round 115): each path is unique (timestamp + random suffix) and
// `upsert: false` means nothing ever overwrites it — once uploaded, the
// bytes at this exact public URL never change. That makes it safe to tell
// the browser (and any CDN in front of Supabase Storage) to cache it
// essentially forever, instead of the SDK's own one-hour default — the
// difference between a photo/video thumbnail silently redownloading the
// next time the chat happens to be reopened more than an hour later, vs.
// never again for the life of the browser's cache. This is the other half
// of "reopening shows what was already loaded instantly" — the device
// cache (see groupChatCache.ts) means the <Image>/thumbnail elements
// remount with the same URL right away, and this is what lets the browser
// serve them from its own cache instead of hitting the network again at
// all.
const FAR_FUTURE_CACHE_CONTROL = `${60 * 60 * 24 * 365}`; // seconds, ~1 year

// PART 4 — `onProgress`, when given, is called with a 0-1 fraction as real
// upload bytes go out (uploadFileWithProgress, a raw-XHR replication of
// exactly what supabase-js's own fetch-based upload sends, purely so
// xhr.upload.onprogress is available) or with the literal string
// 'indeterminate' if real progress couldn't be used for this upload (no
// session token available at the moment it started, the only case that
// falls through) — the caller then shows a smooth indeterminate animation
// instead of a bar that would never move. A genuine upload failure (wrong
// type, too big, quota, ...) is never swallowed by that fallback — it's
// only for the inability to show real progress, not for the request
// itself, so it's always re-thrown as-is.
async function uploadGroupChatFile(
  userId: string,
  blob: Blob,
  extension: string,
  onProgress?: (progress: number | 'indeterminate') => void
): Promise<string> {
  const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${extension}`;
  if (onProgress) {
    try {
      await uploadFileWithProgress('group-chat-media', path, blob, FAR_FUTURE_CACHE_CONTROL, onProgress);
      const { data } = supabase.storage.from('group-chat-media').getPublicUrl(path);
      return data.publicUrl;
    } catch (err) {
      if ((err as { __isStorageError?: boolean } | null)?.__isStorageError) throw err;
      onProgress('indeterminate');
    }
  }
  const { error } = await supabase.storage
    .from('group-chat-media')
    .upload(path, blob, { upsert: false, contentType: blob.type || undefined, cacheControl: FAR_FUTURE_CACHE_CONTROL });
  if (error) throw error;
  const { data } = supabase.storage.from('group-chat-media').getPublicUrl(path);
  return data.publicUrl;
}

// Same upload shape as DocsInboxContext's uploadMessageFile — the extension
// comes from `kind`, not a content-type sniff, so a video uploads as .mp4
// (and gets served with the right content type) instead of silently being
// named like a photo, which is why a video sent before this fix never
// "came through": the receiving side had no way to know photo_url wasn't
// actually a photo. For a video, also captures and uploads a poster frame
// (see videoThumbnail.ts) — never blocks the send if capture fails, the
// message just goes out without a thumbnail (the existing placeholder).
//
// Takes the already-fetched `blob` rather than fetching `localUri` itself —
// sendMessage below fetches it once, up front, specifically so it can check
// the real byte size against MAX_GROUP_CHAT_UPLOAD_BYTES BEFORE any upload
// is attempted (and before the optimistic bubble even appears). `localUri`
// is still needed separately for captureVideoThumbnail, which reads it via
// an off-screen <video> element, not the blob. `width`/`height`
// (PERFORMANCE ROUND, requirement 5) are the real dimensions of whichever
// blob is actually being uploaded — a photo's own post-downscale size, or
// a video's real decoded frame size via its poster thumbnail — so the
// message list can reserve the bubble's exact box before anything loads.
async function uploadGroupChatMedia(
  userId: string,
  blob: Blob,
  localUri: string,
  kind: 'image' | 'video',
  width: number | null,
  height: number | null,
  onProgress?: (progress: number | 'indeterminate') => void
): Promise<{ mediaUrl: string; thumbnailUrl: string | null; width: number | null; height: number | null }> {
  const extension = kind === 'video' ? 'mp4' : blob.type.includes('png') ? 'png' : 'jpg';
  // Progress is only tracked for the main file — the poster-frame thumbnail
  // (below) is a small JPEG that uploads near-instantly and was never part
  // of what read as "frozen."
  const mediaUrl = await uploadGroupChatFile(userId, blob, extension, onProgress);

  let thumbnailUrl: string | null = null;
  let resolvedWidth = width;
  let resolvedHeight = height;
  if (kind === 'video') {
    const thumb = await captureVideoThumbnail(localUri);
    if (thumb) {
      try {
        thumbnailUrl = await uploadGroupChatFile(userId, thumb.blob, 'jpg');
        resolvedWidth = thumb.width;
        resolvedHeight = thumb.height;
      } catch {
        thumbnailUrl = null;
      }
    }
  }
  return { mediaUrl, thumbnailUrl, width: resolvedWidth, height: resolvedHeight };
}

export function useGroupChat(active: boolean) {
  const { user, authReady } = useAuth();
  const displayName = useDisplayName();
  const { photoUri } = useProfile();
  const { markRead } = useGroupChatUnread();
  // Seeded from the device/in-memory cache when there is one — see
  // groupChatCache.ts's own file header for the full picture. `loading`
  // starts false in that case too: there's already something real to
  // show, so the familiar spinner/empty-state flash only happens on the
  // very first open of a fresh browser session with nothing cached at all.
  const initialCache = useMemo(() => getGroupChatMemoryCache(), []);
  const [messages, setMessages] = useState<GroupChatMessage[]>(() => initialCache?.messages ?? []); // ascending — oldest first, newest last
  const [loading, setLoading] = useState(() => !initialCache);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreOlder, setHasMoreOlder] = useState(() => initialCache?.hasMoreOlder ?? true);
  const [error, setError] = useState<string | null>(null);
  const [pinnedPrompt, setPinnedPromptState] = useState<string | null>(() => initialCache?.pinnedPrompt ?? null);
  // Starts at 1 (just this viewer) rather than 0 — presenceCount only ever
  // drives "X IN THE CHAT", shown starting at 2, so the exact value before
  // the presence channel's first sync doesn't matter.
  const [presenceCount, setPresenceCount] = useState(1);
  const [muted, setMuted] = useState(() => initialCache?.muted ?? false);
  // A quiet note for a failed send/delete (FIX 2) — never a blocking
  // alert. Null means nothing to show. Round 118: this used to clear
  // itself after 4 seconds, which raced a member actually reading it
  // (especially the oversized-video message, the whole point of which is
  // to explain what to do about it). It now persists until the member
  // dismisses it themselves — see showSendError/clearSendError below.
  const [sendError, setSendError] = useState<string | null>(null);

  // Keys (`${messageId}:${emoji}`) this viewer just applied optimistically
  // in toggleReaction, not yet reconciled against the Realtime echo of
  // that same write — see toggleReaction below. Lets the INSERT/DELETE
  // handlers on group_chat_cheers recognize "this is my own action coming
  // back" and skip re-applying it (which would double the count), while
  // still applying normally for every other member's reactions.
  const pendingReactionKeysRef = useRef<Set<string>>(new Set());

  // Realtime INSERT payloads are the raw row only — no joined profile. Most
  // senders will already be in this cache from the initial page (everyone
  // active enough to be chatting has almost certainly already appeared in
  // the last 30 messages); a cache miss falls back to one small profiles
  // fetch, resolved async so it never blocks the message from appearing.
  const profileCache = useRef<Map<string, { name: string; avatarUrl: string | null }>>(new Map());

  const cacheProfile = (id: string, p: { display_name: string; avatar_url: string | null } | null | undefined) => {
    if (p) profileCache.current.set(id, { name: p.display_name?.trim() || 'Member', avatarUrl: p.avatar_url ?? null });
  };

  // Unread badge: opening the chat is "read everything up to now" —
  // resets GroupChatUnreadContext's count to 0 and writes last_read_at
  // immediately, rather than waiting for the message list to finish
  // loading. markRead() itself is stable (useCallback) so this only fires
  // on a genuine active-state transition, not on every render.
  useEffect(() => {
    if (active) markRead();
  }, [active, markRead]);

  // Initial load. First-ever open this session (no cache yet): the newest
  // GROUP_CHAT_PAGE_SIZE messages (30, requirement 3), the pinned prompt,
  // and this account's own mute flag — mirrors a fresh page load. Every
  // reopen after that already has the cache's content on screen from the
  // very first frame (see groupChatCache.ts), so this instead fetches only
  // messages newer than the newest one already showing — a much smaller
  // request — and appends them, while still refreshing the pinned prompt
  // and mute flag (both single cheap rows) so those stay correct even
  // after being closed a while. The SAME effect also runs as the
  // background prefetch (prefetchGroupChat, groupChatCache.ts) whenever
  // this hook ISN'T mounted at all — this is just the mounted-hook's own
  // copy of that identical "what's new" fetch, so a chat opened right
  // after a successful prefetch has almost nothing left to do here.
  useEffect(() => {
    if (!active || !authReady || !user) return;
    let cancelled = false;
    const cachedAtOpen = getGroupChatMemoryCache();
    if (!cachedAtOpen) setLoading(true);
    setError(null);

    const messagesQuery = cachedAtOpen
      ? supabase
          .from('group_chat_messages')
          .select(MESSAGE_SELECT)
          .eq('deleted', false)
          .gt(
            'created_at',
            new Date(cachedAtOpen.messages[cachedAtOpen.messages.length - 1]?.createdAt ?? 0).toISOString()
          )
          .order('created_at', { ascending: true })
      : supabase
          .from('group_chat_messages')
          .select(MESSAGE_SELECT)
          .eq('deleted', false)
          .order('created_at', { ascending: false })
          .limit(GROUP_CHAT_PAGE_SIZE);

    Promise.all([
      messagesQuery,
      supabase.from('group_chat_settings').select('pinned_prompt').eq('id', 1).maybeSingle(),
      supabase.from('profiles').select('group_chat_muted').eq('id', user.id).maybeSingle(),
      // CHECKPOINT 8 TUNE UP 13, item 2 — refresh reaction state for exactly
      // the already-cached messages a reopen would otherwise leave stale
      // (see refreshReactionsFor's own comment in groupChatCache.ts for the
      // real bug this closes — a reaction added or removed on an
      // already-cached message while this device wasn't mounted to catch
      // the live Realtime event never reached it any other way).
      refreshReactionsFor(cachedAtOpen ? cachedAtOpen.messages.slice(-GROUP_CHAT_PAGE_SIZE).map((m) => m.id) : [], user.id),
    ]).then(([msgsRes, settingsRes, profileRes, refreshedReactions]) => {
      if (cancelled) return;
      if (msgsRes.error) {
        // A cached reopen already has something real on screen — a failed
        // "what's new" refresh quietly leaves it as-is rather than
        // replacing a working view with an error notice.
        if (!cachedAtOpen) {
          setError(isBackendUnavailableError(msgsRes.error) ? "Can't load the chat right now." : msgsRes.error.message);
          setLoading(false);
        }
        return;
      }
      const rows = (msgsRes.data as unknown as MessageRow[]) ?? [];
      rows.forEach((r) => {
        const p = Array.isArray(r.profiles) ? r.profiles[0] : r.profiles;
        cacheProfile(r.sender_id, p);
      });
      // CHECKPOINT 8 TUNE UP 13, item 1 — on a cached reopen, the query
      // above only re-fetches messages NEWER than the cache's own tail, so
      // the loop above never re-primes profileCache for a sender who only
      // appears in the already-cached, older history. A live message from
      // that exact sender then finds a genuine cache miss and renders
      // wrong until the async fallback fetch resolves. Re-seed from the
      // cached messages too, every reopen, so every sender already on
      // screen is in profileCache before any live event can arrive.
      if (cachedAtOpen) {
        cachedAtOpen.messages.forEach((m) => {
          if (!profileCache.current.has(m.senderId)) {
            cacheProfile(m.senderId, { display_name: m.senderName, avatar_url: m.senderAvatarUrl });
          }
        });
      }
      const nextMuted = !!(profileRes.data as { group_chat_muted: boolean } | null)?.group_chat_muted;
      const nextPinned = (settingsRes.data as { pinned_prompt: string | null } | null)?.pinned_prompt ?? null;
      if (cachedAtOpen) {
        setMessages((prev) => {
          const existingIds = new Set(prev.map((m) => m.id));
          const fresh = rows.filter((r) => !existingIds.has(r.id)).map((r) => rowToMessage(r, user.id));
          const refreshed =
            refreshedReactions.size > 0
              ? prev.map((m) => {
                  const r = refreshedReactions.get(m.id);
                  return r ? { ...m, reactions: r.reactions, myReactions: r.myReactions } : m;
                })
              : prev;
          return fresh.length > 0 ? [...refreshed, ...fresh] : refreshed;
        });
      } else {
        setMessages([...rows].reverse().map((r) => rowToMessage(r, user.id)));
        setHasMoreOlder(rows.length === GROUP_CHAT_PAGE_SIZE);
      }
      setPinnedPromptState(nextPinned);
      setMuted(nextMuted);
      setError(null);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, authReady, user]);

  // Keeps the device cache current with the latest state, so the NEXT
  // open (of this tab's session, or a real cold start on this device) can
  // seed from it — see groupChatCache.ts's own comment for why this lives
  // outside React state entirely. Strips out any still-`pending`
  // optimistic bubble first — see persistGroupChatState's own comment for
  // why.
  useEffect(() => {
    if (!active) return;
    persistGroupChatState({ messages, pinnedPrompt, muted, hasMoreOlder });
  }, [active, messages, pinnedPrompt, muted, hasMoreOlder]);

  // Live messages + reactions. Every write (send, soft delete, react,
  // un-react) is fire-and-forget to the database — this subscription is
  // the ONLY place local state actually changes for any of them, including
  // the sender's/reactor's own action. One state machine, no optimistic-
  // vs-real reconciliation to get wrong.
  useEffect(() => {
    if (!active || !user) return;
    // Unique per mount (not just `group-chat-messages-live`) — this is the
    // actual root cause of the real-device white-screen crash on rapid
    // open/close/open/close: supabase-js's `.channel(topic)` returns the
    // EXISTING JS channel object if one with that exact topic string is
    // still registered, rather than creating a new one. Closing the chat
    // defers this effect's `removeChannel` by a macrotask (see FIX 8 in
    // the previous round); a fast reopen before that macrotask runs used
    // to get back the SAME still-registered, about-to-be-removed channel
    // object — re-subscribing an already-joining/joined channel, then
    // having the stale deferred removal tear down the channel the new
    // mount now depends on. A unique topic per mount means `.channel()`
    // always creates a genuinely new object, so a late deferred removal
    // can only ever affect its own channel, never a different mount's.
    const mountId = Math.random().toString(36).slice(2);
    const channel = supabase
      .channel(`group-chat-messages-live-${mountId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'group_chat_messages' }, (payload) => {
        const row = payload.new as MessageRow;
        if (row.deleted) return;
        // Unread badge: a new message arriving from someone else WHILE
        // this screen is actively open is, by definition, already seen —
        // keep last_read_at current so closing right after never leaves a
        // gap the badge would wrongly resurrect (see GroupChatUnreadContext
        // for the fuller mechanics). Skipped for the sender's own message —
        // sending was already its own "I'm caught up" moment.
        if (row.sender_id !== user.id) markRead();
        // CHECKPOINT 8 TUNE UP 13, item 1 — the comment on profileCache's
        // own declaration above has always said a cache HIT should be used
        // immediately and a MISS should fall back to the async fetch below,
        // but this call never actually read the cache at all, so it fell
        // through to rowToMessage's own 'Member'/null default every single
        // time, even when the real sender's name/avatar were already
        // sitting right here from the initial load or an earlier message
        // this session (the common case — two members actively chatting
        // have almost always already seen each other once). Passing the
        // cache's own value as nameOverride is what makes a live message
        // from an already-known sender resolve immediately, exactly like a
        // message loaded on open, instead of staying wrong until the chat
        // is closed and reopened (which simply re-runs the correct initial
        // load path from scratch).
        const cachedSender = profileCache.current.get(row.sender_id);
        setMessages((prev) => {
          if (prev.some((m) => m.id === row.id)) return prev;
          return [...prev, rowToMessage({ ...row, group_chat_cheers: [] }, user.id, cachedSender)];
        });
        if (!cachedSender) {
          supabase
            .from('profiles')
            .select('display_name, avatar_url')
            .eq('id', row.sender_id)
            .maybeSingle()
            .then(({ data }) => {
              if (!data) return;
              cacheProfile(row.sender_id, data as { display_name: string; avatar_url: string | null });
              setMessages((prev) =>
                prev.map((m) =>
                  m.senderId === row.sender_id
                    ? { ...m, senderName: (data as { display_name: string }).display_name?.trim() || 'Member', senderAvatarUrl: (data as { avatar_url: string | null }).avatar_url }
                    : m
                )
              );
            });
        }
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'group_chat_messages' }, (payload) => {
        const row = payload.new as MessageRow;
        if (row.deleted) {
          setMessages((prev) => prev.filter((m) => m.id !== row.id));
          return;
        }
        // TUNE UP 12, item 3 -- the Realtime echo of an edit, ours or someone
        // else's. editMessage above already applies this optimistically for
        // the editor's own session; for every OTHER member's open app, this
        // is the only place the edited text and its own Edited tag ever land.
        setMessages((prev) =>
          prev.map((m) => (m.id === row.id ? { ...m, text: row.body, editedAt: row.edited_at ? new Date(row.edited_at).getTime() : null } : m))
        );
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'group_chat_cheers' }, (payload) => {
        const row = payload.new as { message_id: string; member_id: string; emoji: string };
        const mine = row.member_id === user.id;
        const key = `${row.message_id}:${row.emoji}`;
        // This is the Realtime echo of a reaction THIS viewer just placed
        // via toggleReaction's optimistic update below — already applied
        // locally, so just clear the pending flag instead of applying it
        // again (which would double the count).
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
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'group_chat_cheers' }, (payload) => {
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
    // PERFORMANCE ROUND, requirement 7, test-only hook: Supabase Realtime
    // can't actually connect in this sandbox (no reachable backend), so
    // there is no way to drive a genuine postgres_changes INSERT end to
    // end through the real websocket wire protocol -- the same documented
    // gap as every other Realtime-dependent feature this suite can't
    // otherwise reach. This performs the EXACT SAME state transition the
    // real INSERT handler above does (same markRead/dedupe/rowToMessage
    // logic, copy-pasted intentionally rather than refactored into a
    // shared function, so this can never silently drift into testing a
    // DIFFERENT code path than the real one), so a check can exercise the
    // new-messages-pill's own real logic without needing the websocket
    // itself. Mirrors window.__tourTestForceMissing's own established
    // convention (TourContext.tsx) -- real app code never reads or writes
    // this; it exists purely for a test to call.
    (window as unknown as { __groupChatTestInjectMessage?: (row: MessageRow) => void }).__groupChatTestInjectMessage = (
      row: MessageRow
    ) => {
      if (row.deleted) return;
      if (row.sender_id !== user.id) markRead();
      // CHECKPOINT 8 TUNE UP 13, item 1 — kept mirroring the real INSERT
      // handler's own cachedSender/async-fallback logic above, for the
      // exact same "never drift into testing a different code path" reason
      // this hook exists at all.
      const cachedSender = profileCache.current.get(row.sender_id);
      setMessages((prev) => {
        if (prev.some((m) => m.id === row.id)) return prev;
        return [...prev, rowToMessage({ ...row, group_chat_cheers: row.group_chat_cheers ?? [] }, user.id, cachedSender)];
      });
      if (!cachedSender) {
        supabase
          .from('profiles')
          .select('display_name, avatar_url')
          .eq('id', row.sender_id)
          .maybeSingle()
          .then(({ data }) => {
            if (!data) return;
            cacheProfile(row.sender_id, data as { display_name: string; avatar_url: string | null });
            setMessages((prev) =>
              prev.map((m) =>
                m.senderId === row.sender_id
                  ? { ...m, senderName: (data as { display_name: string }).display_name?.trim() || 'Member', senderAvatarUrl: (data as { avatar_url: string | null }).avatar_url }
                  : m
              )
            );
          });
      }
    };
    return () => {
      // Evicted immediately, not awaited — tearing down a Realtime channel
      // normally sends a "leave" over the websocket and waits on the
      // server's ack (or @supabase/realtime-js's own 10-second timeout)
      // before it's actually dropped from the client's registry. Under a
      // rapid open/close cycle that doesn't need to finish before the
      // screen visually closes, and under MANY rapid cycles, waiting on it
      // anyway would leave dozens of zombie channels simultaneously
      // mid-teardown — see deferredRealtimeChannel.ts's header comment for
      // the fuller mechanism (confirmed from library source) and why this
      // one topic is unique-per-mount but still goes through the same fast
      // eviction as the shared presence channel.
      fastRemoveChannel(channel);
      delete (window as unknown as { __groupChatTestInjectMessage?: unknown }).__groupChatTestInjectMessage;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, user]);

  // This account's own mute flag, kept live — admin flipping it in Member
  // Manager takes effect here without the member refreshing anything.
  useEffect(() => {
    if (!active || !user) return;
    // Unique per mount — see the matching note on the messages-live
    // channel above for why.
    const mountId = Math.random().toString(36).slice(2);
    const channel = supabase
      .channel(`group-chat-mute-${user.id}-${mountId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${user.id}` },
        (payload) => {
          const row = payload.new as { group_chat_muted?: boolean };
          if (typeof row.group_chat_muted === 'boolean') setMuted(row.group_chat_muted);
        }
      )
      .subscribe();
    return () => {
      fastRemoveChannel(channel);
    };
  }, [active, user]);

  // Presence — drives "X IN THE CHAT" (members currently on this screen).
  // No database writes. Each mount tracks its own random key so the same
  // account open in two tabs correctly counts as two.
  //
  // This used to also carry a typing indicator over the same channel —
  // cut from scope (never worked against the real backend; see git history
  // for the removed implementation if a future round wants to try again).
  // The member-count half, below, is the part that actually works and
  // stays.
  useEffect(() => {
    if (!active || !user) return;
    const presenceKey = `${user.id}-${Math.random().toString(36).slice(2)}`;
    // This topic ('group-chat-presence') must stay the exact same string
    // for every member — presence is peer-to-peer rendezvous, so everyone
    // has to be on the same topic to see each other at all.
    // getOrCreateChannel/deferRemoveChannel (deferredRealtimeChannel.ts)
    // gets the crash fix's benefit for this stable-topic channel: a fast
    // reopen cancels and forces through any still-pending deferred removal
    // for this exact topic before reusing it, instead of ever risking a
    // stale teardown landing on the channel a new mount depends on.
    const channel = getOrCreateChannel('group-chat-presence', { config: { presence: { key: presenceKey } } });
    // STABILITY ROUND, item 3 — "IN THE CHAT" used to count PRESENCE KEYS
    // (one per mount: one per device, tab, or session a single account
    // has open — see presenceKey's own per-mount random suffix above),
    // never unique ACCOUNTS. A real device report showed "2 IN THE CHAT"
    // with only Doc present: the honest explanation is that a presence
    // key from an earlier, uncleanly-ended session (the app backgrounded
    // or swipe-quit rather than this screen's own cleanup running —
    // untrack/unsubscribe never got the chance to fire) can briefly
    // linger server-side alongside a freshly-joined one, both carrying
    // the SAME account's own userId. Deduping by the real `userId` each
    // presence entry already carries (channel.track below) means a
    // lingering stale entry from the same account can never inflate the
    // displayed count above 1 for that account, regardless of how many
    // presence keys/sessions/devices/tabs it's spread across, and
    // regardless of how long the stale one takes to actually clear on
    // the server. 'sync' already fires on every join AND leave with the
    // full current state, so a clean leave (this effect's own cleanup,
    // below) is reflected the next time it fires — "promptly" for any
    // leave this app's own code can control; a genuinely dead connection
    // (a swipe-quit, no clean unsubscribe at all) is cleared by the
    // server's own heartbeat timeout, which no client-side code can
    // speed up.
    channel.on('presence', { event: 'sync' }, () => {
      const state = channel.presenceState<{ userId: string; at: number }>();
      const uniqueUserIds = new Set<string>();
      Object.values(state).forEach((entries) => {
        entries.forEach((entry) => {
          if (entry && typeof entry.userId === 'string') uniqueUserIds.add(entry.userId);
        });
      });
      setPresenceCount(uniqueUserIds.size || 1);
    });
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        channel.track({ userId: user.id, at: Date.now() });
      }
    });
    return () => {
      // Deferred, not awaited — tearing down a Realtime channel shouldn't
      // block whatever just caused this screen to close (see the matching
      // note on the other channels' cleanup above).
      deferRemoveChannel('group-chat-presence', channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, user]);

  const loadOlder = async () => {
    if (loadingOlder || !hasMoreOlder || messages.length === 0) return;
    setLoadingOlder(true);
    const oldest = messages[0];
    const { data, error: fetchError } = await supabase
      .from('group_chat_messages')
      .select(MESSAGE_SELECT)
      .eq('deleted', false)
      .lt('created_at', new Date(oldest.createdAt).toISOString())
      .order('created_at', { ascending: false })
      .limit(GROUP_CHAT_PAGE_SIZE);
    if (!fetchError && data) {
      const rows = data as unknown as MessageRow[];
      rows.forEach((r) => {
        const p = Array.isArray(r.profiles) ? r.profiles[0] : r.profiles;
        cacheProfile(r.sender_id, p);
      });
      setMessages((prev) => [...[...rows].reverse().map((r) => rowToMessage(r, user?.id)), ...prev]);
      setHasMoreOlder(rows.length === GROUP_CHAT_PAGE_SIZE);
    }
    setLoadingOlder(false);
  };

  // Shared by sendMessage/deleteMessage's failure paths — a quiet note,
  // never a blocking alert, and never auto-dismissed (round 118): it waits
  // to be read instead of racing the member for their own attention. Only
  // clearSendError below — tapping the note itself, typing again, or
  // picking a new attachment (see Composer in DocsGroupChatScreen.tsx) —
  // ever clears it.
  const showSendError = (message: string) => {
    setSendError(message);
  };

  const clearSendError = () => setSendError(null);

  // FIX 2 — optimistic send: a temp message with a client-generated id
  // appears in `messages` immediately (pending: true), well before the
  // upload + insert round trip resolves. Once the real row comes back
  // (via .select().single(), not by waiting on the Realtime echo — that
  // would be exactly the network wait this fix removes), the temp message
  // is swapped for the real one. If the Realtime INSERT for this same row
  // happens to arrive first (a race, not the common case), the dedupe
  // below just drops the now-redundant temp-to-real swap instead of
  // inserting a second copy. On failure, the temp message is removed and
  // a quiet, auto-clearing note is shown — no blocking alert.
  const sendMessage = async (text: string, media: ViewableMedia | null, mentionedIds: string[] = []): Promise<boolean> => {
    if (!user) return false;
    const trimmed = text.trim();
    if (!trimmed && !media) return false;

    // Honest size check, BEFORE any upload begins and before the optimistic
    // bubble even appears — a real iPhone video around a minute long
    // routinely exceeds Supabase's plan cap, and used to only fail late,
    // after the whole file had already uploaded, with a message that
    // blamed the connection for something the connection never did wrong.
    // Reading the real file via fetch().blob() on a local file:// / blob:
    // URI never touches the network — this is instant, not a real upload
    // attempt.
    let mediaBlob: Blob | null = null;
    let mediaWidth: number | null = null;
    let mediaHeight: number | null = null;
    // STABILITY ROUND, item 1 — the optimistic bubble must never decode
    // the RAW, full-camera-resolution picked file while a send is in
    // flight. A real iPhone photo is routinely 10-15MB at 4000px+ on a
    // side; downscaleImageForUpload already produces the real,
    // ~1600px-capped blob this message will actually upload (see
    // downscaleImage.ts) — this object URL points the optimistic
    // <Image> at THAT already-small blob instead of media.uri (the
    // original, un-downscaled file), so the preview decode is bounded by
    // the exact same ~1600px cap the final, uploaded photo always is.
    // Revoked in both the success and failure branches below, once the
    // real (or no) message has taken over rendering.
    let localPreviewUrl: string | null = null;
    // A GIF's "attachment" is already GIPHY's own CDN URL (see GifPicker /
    // giphy.ts) — nothing to fetch, downscale, size-check, or upload.
    // GIPHY's terms prohibit rehosting their media, so this is the one
    // media kind that skips the upload path entirely and sends straight
    // through to the insert below with its remote URL as-is. (Its real
    // dimensions are never known here either — see migration_045.sql's
    // own comment on why this is an accepted, honest boundary.)
    const directMediaUrl = media?.type === 'gif' ? media.uri : null;
    if (media && media.type !== 'gif') {
      const fetchedBlob = await fetch(media.uri).then((r) => r.blob());
      // Speed pass: a photo is downscaled (~1600px longest edge, JPEG
      // ~0.8 quality) before the size check and before any upload begins
      // — both the send and every other member's later load of it get
      // faster. A video is left exactly as uploaded; see
      // downscaleImage.ts for why re-encoding video client-side would
      // make things worse, not better. PERFORMANCE ROUND: a photo's real
      // post-downscale dimensions come back from this same call — a
      // video's own dimensions are resolved later, from its poster
      // thumbnail (see uploadGroupChatMedia).
      if (media.type === 'image') {
        const downscaled = await downscaleImageForUpload(fetchedBlob);
        mediaBlob = downscaled.blob;
        mediaWidth = downscaled.width;
        mediaHeight = downscaled.height;
        // Best-effort — on any environment without a real URL.createObjectURL
        // (there is none on native; this feature's real target is web, see
        // downscaleImageForUpload's own Platform.OS check), the optimistic
        // preview below just falls back to media.uri, same as before this
        // fix.
        try {
          localPreviewUrl = URL.createObjectURL(mediaBlob);
        } catch {
          localPreviewUrl = null;
        }
      } else {
        mediaBlob = fetchedBlob;
      }
      if (mediaBlob.size > MAX_GROUP_CHAT_UPLOAD_BYTES) {
        if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
        showSendError(media.type === 'video' ? VIDEO_TOO_LARGE_MESSAGE : PHOTO_TOO_LARGE_MESSAGE);
        return false;
      }
    }

    const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const optimisticReactions: Record<string, number> = {};
    for (const emoji of REACTION_EMOJIS) optimisticReactions[emoji] = 0;
    setMessages((prev) => [
      ...prev,
      {
        id: tempId,
        senderId: user.id,
        senderName: displayName,
        senderAvatarUrl: photoUri ?? null,
        text: trimmed,
        // The LOCAL preview — shows the actual photo/video frame
        // immediately rather than a blank gap while it uploads. A photo
        // uses the already-downscaled blob's own object URL
        // (localPreviewUrl, above), never the raw picked file; a video
        // has no local-file preview at all (it shows the placeholder +
        // upload overlay below, same as before this round).
        mediaUrl: media?.type === 'image' ? localPreviewUrl ?? media.uri : media?.uri ?? null,
        mediaType: media?.type ?? null,
        thumbnailUrl: null,
        mediaWidth,
        mediaHeight,
        createdAt: Date.now(),
        reactions: optimisticReactions,
        myReactions: [],
        pending: true,
      },
    ]);

    try {
      let mediaUrl: string | null = directMediaUrl;
      let thumbnailUrl: string | null = null;
      if (media && mediaBlob && (media.type === 'image' || media.type === 'video')) {
        const uploaded = await uploadGroupChatMedia(user.id, mediaBlob, media.uri, media.type, mediaWidth, mediaHeight, (progress) => {
          setMessages((prev) => prev.map((m) => (m.id === tempId ? { ...m, uploadProgress: progress } : m)));
        });
        mediaUrl = uploaded.mediaUrl;
        thumbnailUrl = uploaded.thumbnailUrl;
        mediaWidth = uploaded.width;
        mediaHeight = uploaded.height;
      }
      const { data, error: insertError } = await supabase
        .from('group_chat_messages')
        .insert({
          sender_id: user.id,
          body: trimmed,
          media_url: mediaUrl,
          media_type: media?.type ?? null,
          thumbnail_url: thumbnailUrl,
          media_width: mediaWidth,
          media_height: mediaHeight,
          // TUNE UP 14, item 6 -- the exact members picked, only when there are any.
          ...(mentionedIds.length > 0 ? { mentioned_user_ids: mentionedIds } : {}),
        })
        .select(MESSAGE_SELECT)
        .single();
      if (insertError) throw insertError;
      const realRow = data as unknown as MessageRow;
      const realProfile = Array.isArray(realRow.profiles) ? realRow.profiles[0] : realRow.profiles;
      cacheProfile(realRow.sender_id, realProfile);
      setMessages((prev) => {
        const withoutTemp = prev.filter((m) => m.id !== tempId);
        if (withoutTemp.some((m) => m.id === realRow.id)) return withoutTemp; // Realtime echo already added it
        return [...withoutTemp, rowToMessage(realRow, user.id)];
      });
      // Only now, after the real (uploaded) row has already taken over
      // rendering — revoking any earlier would leave the still-on-screen
      // optimistic bubble pointed at a dead URL for the brief window
      // between "upload finished" and "the database insert resolved,"
      // flashing the "Photo unavailable" fallback for no reason.
      if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
      return true;
    } catch (err) {
      if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      showSendError(describeChatFailure(err, "Message didn't send. Check your connection and try again."));
      return false;
    }
  };

  // EDIT EVERYTHING ROUND, item 3/4 — optimistic, gone from the list
  // immediately, the same soft-delete write (`deleted: true`, never a real
  // DELETE) this function already made. The shared undo bar (showUndoToast)
  // is the only safety net: tapping UNDO within its own window restores the
  // message locally and flips `deleted` back to false, undoing the write
  // for real rather than leaving it soft-deleted with a stale local copy.
  // On a failed write, restored immediately with a quiet note, same
  // pattern as a failed send.
  // TUNE UP 12, item 3 -- the sender's own message, edited in place. Same
  // optimistic shape as deleteMessage below: update the local copy right
  // away, roll it back if the real write fails. Only the sender can ever
  // reach this (checked here, and, as the real guarantee, by the
  // group_chat_messages_edit_rules trigger, migration_061 -- never admin
  // on a member's own message, matching the brief exactly; admin's own
  // unsend-anyone reach is untouched in deleteMessage).
  const editMessage = (id: string, newBody: string): boolean => {
    const trimmed = newBody.trim();
    if (!trimmed) return false;
    const original = messages.find((m) => m.id === id);
    if (!original || !user || original.senderId !== user.id) return false;
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, text: trimmed, editedAt: Date.now() } : m)));
    supabase
      .from('group_chat_messages')
      .update({ body: trimmed })
      .eq('id', id)
      .then(({ error: updateError }) => {
        if (updateError) {
          setMessages((prev) => prev.map((m) => (m.id === id ? original : m)));
          showSendError(describeChatFailure(updateError, "Couldn't save that edit. Check your connection and try again."));
        }
      });
    return true;
  };

  const deleteMessage = (id: string) => {
    const removed = messages.find((m) => m.id === id);
    if (!removed) return;
    const restoreLocally = () =>
      setMessages((prev) => (prev.some((m) => m.id === id) ? prev : [...prev, removed].sort((a, b) => a.createdAt - b.createdAt)));
    setMessages((prev) => prev.filter((m) => m.id !== id));
    supabase
      .from('group_chat_messages')
      .update({ deleted: true })
      .eq('id', id)
      .then(({ error: deleteError }) => {
        if (deleteError) {
          restoreLocally();
          showSendError(describeChatFailure(deleteError, "Couldn't delete that message. Check your connection and try again."));
        }
      });
    showUndoToast(
      'Message deleted.',
      () => {
        restoreLocally();
        // A supabase-js query builder is a thenable, not an eagerly-firing
        // promise -- the request is only actually sent once something
        // calls .then()/.catch() on it (or awaits it). A bare, uncalled
        // statement here would construct the request and silently never
        // send it, leaving the row `deleted: true` on the server forever
        // even though the member sees it restored locally -- caught
        // directly via a real network-request listener while building
        // this round's own regression check, not assumed from reading the
        // code alone.
        supabase
          .from('group_chat_messages')
          .update({ deleted: false })
          .eq('id', id)
          .then(({ error: restoreError }) => {
            if (restoreError) {
              showSendError(describeChatFailure(restoreError, "Couldn't undo that delete. Check your connection and try again."));
            }
          });
      },
      () => {} // the real soft-delete write already ran above; nothing further to commit.
    );
  };

  // Same reaction mechanism as the Community feed (see CommunityContext's
  // addReaction/toggleLike) — insert to add, delete to remove, one row per
  // (message, member, emoji). FIX 2: applied optimistically — the pill and
  // count update the instant this is called, not when Realtime echoes it
  // back. pendingReactionKeysRef (set here, read by the INSERT/DELETE
  // handlers above) is what keeps that echo from double-applying. Rolled
  // back if the write itself fails.
  const toggleReaction = async (message: GroupChatMessage, emoji: string) => {
    if (!user) return;
    const wasActive = message.myReactions.includes(emoji);
    const key = `${message.id}:${emoji}`;
    pendingReactionKeysRef.current.add(key);

    const applyDelta = (delta: number, active: boolean) => {
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== message.id) return m;
          return {
            ...m,
            reactions: { ...m.reactions, [emoji]: Math.max(0, (m.reactions[emoji] ?? 0) + delta) },
            myReactions: active ? [...m.myReactions.filter((e) => e !== emoji), emoji] : m.myReactions.filter((e) => e !== emoji),
          };
        })
      );
    };

    applyDelta(wasActive ? -1 : 1, !wasActive);

    try {
      const { error: writeError } = wasActive
        ? await supabase.from('group_chat_cheers').delete().eq('message_id', message.id).eq('member_id', user.id).eq('emoji', emoji)
        : await supabase.from('group_chat_cheers').insert({ message_id: message.id, member_id: user.id, emoji });
      if (writeError) throw writeError;
    } catch {
      pendingReactionKeysRef.current.delete(key);
      applyDelta(wasActive ? 1 : -1, wasActive);
    }
  };

  // Admin only — enforced by RLS regardless of what calls this. Applied
  // optimistically for the admin's own view; every other member sees the
  // new prompt the next time they open the chat.
  const setPinnedPrompt = async (text: string | null): Promise<boolean> => {
    const { error: updateError } = await supabase
      .from('group_chat_settings')
      .update({ pinned_prompt: text, updated_at: new Date().toISOString() })
      .eq('id', 1);
    if (updateError) return false;
    setPinnedPromptState(text);
    return true;
  };

  return useMemo(
    () => ({
      loading,
      loadingOlder,
      hasMoreOlder,
      error,
      messages,
      pinnedPrompt,
      presenceCount,
      muted,
      sendError,
      clearSendError,
      loadOlder,
      sendMessage,
      deleteMessage,
      editMessage,
      toggleReaction,
      setPinnedPrompt,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loading, loadingOlder, hasMoreOlder, error, messages, pinnedPrompt, presenceCount, muted, sendError]
  );
}

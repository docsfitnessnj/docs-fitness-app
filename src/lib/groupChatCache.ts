// PERFORMANCE ROUND — the data layer behind DOC'S GROUP CHAT's instant
// open. Three distinct caches work together, each solving a different half
// of "reopening feels like Instagram DMs or iMessage":
//
// 1. An IN-MEMORY module variable (`memoryCache`), surviving for the life
//    of this browser tab across the chat screen fully unmounting every
//    time it closes (see DocsGroupChatScreen's own ScreenErrorBoundary
//    comment in App.tsx for why it unmounts at all) — the fastest possible
//    reopen within one session.
// 2. A localStorage-PERSISTED copy of the newest messages (`persistedCache`
//    functions below) — survives a real page reload / cold app start,
//    which the in-memory cache alone never could. Hydrates `memoryCache`
//    the first time this module is ever touched in a fresh session.
// 3. `prefetchGroupChat()` — a standalone function with NO dependency on
//    any React hook or the chat screen being mounted at all, so it can run
//    "in the background when the app opens or the Community tab is shown"
//    (requirement 6). It writes into both of the caches above; by the time
//    a member actually taps into the chat, there's usually already
//    something fresher than whatever localStorage had from last time.
//
// useGroupChat.ts (the React hook) reads `memoryCache` as its own initial
// state and keeps it current on every update — this file owns the DATA,
// the hook owns the UI-facing React state built from it.
import { REACTION_EMOJIS } from '../context/CommunityContext';
import { supabase } from './supabaseClient';
import { loadJSON, saveJSON } from './storage';

export type GroupChatMessage = {
  id: string;
  senderId: string;
  senderName: string;
  senderAvatarUrl: string | null;
  text: string;
  mediaUrl: string | null;
  mediaType: 'image' | 'video' | 'gif' | null;
  thumbnailUrl: string | null;
  // PERFORMANCE ROUND, requirement 5 — the real dimensions of the uploaded
  // photo/video (or null for a GIF, or any message sent before
  // migration_045.sql added these columns). See DocsGroupChatScreen's
  // mediaBoxStyleFor() for how these size a message's media box before it
  // ever loads.
  mediaWidth: number | null;
  mediaHeight: number | null;
  createdAt: number;
  // TUNE UP 12, item 3 — set the instant the sender edits this message's
  // own text (migration_061.sql's group_chat_messages_edit_rules trigger
  // stamps it server side); a small "Edited" tag renders whenever this is
  // non-null, the same convention docsInboxCache.ts's DocMessage carries.
  editedAt?: number | null;
  reactions: Record<string, number>;
  myReactions: string[];
  pending?: boolean;
  uploadProgress?: number | 'indeterminate';
};

// Requirement 3: "load only the newest 30 messages on open" — also reused
// as the page size for loadOlder (useGroupChat.ts), since nothing in the
// brief calls for a different number there.
export const GROUP_CHAT_PAGE_SIZE = 30;

type ProfileRef = { display_name: string; avatar_url: string | null } | { display_name: string; avatar_url: string | null }[] | null;

function profileOf(ref: ProfileRef) {
  return Array.isArray(ref) ? ref[0] : ref;
}

export type CheerRow = { member_id: string; emoji: string };

export type MessageRow = {
  id: string;
  sender_id: string;
  body: string;
  media_url: string | null;
  media_type: 'image' | 'video' | 'gif' | null;
  thumbnail_url: string | null;
  media_width: number | null;
  media_height: number | null;
  created_at: string;
  edited_at: string | null;
  deleted: boolean;
  profiles: ProfileRef;
  group_chat_cheers: CheerRow[];
};

export const MESSAGE_SELECT =
  'id, sender_id, body, media_url, media_type, thumbnail_url, media_width, media_height, created_at, edited_at, deleted, profiles(display_name, avatar_url), group_chat_cheers(member_id, emoji)';

export function reactionsOf(rows: CheerRow[] | undefined, viewerId: string | undefined): { reactions: Record<string, number>; myReactions: string[] } {
  const reactions: Record<string, number> = {};
  for (const emoji of REACTION_EMOJIS) reactions[emoji] = 0;
  const myReactions: string[] = [];
  (rows ?? []).forEach((r) => {
    reactions[r.emoji] = (reactions[r.emoji] ?? 0) + 1;
    if (r.member_id === viewerId) myReactions.push(r.emoji);
  });
  return { reactions, myReactions };
}

// Shared by every caller (the hook's own rowToMessage, and this file's own
// fetch functions below) so a sender's real name/avatar from the SQL join
// is read the exact same way everywhere.
export function rowToMessage(row: MessageRow, viewerId: string | undefined, nameOverride?: { name: string; avatarUrl: string | null }): GroupChatMessage {
  const profile = profileOf(row.profiles);
  const { reactions, myReactions } = reactionsOf(row.group_chat_cheers, viewerId);
  return {
    id: row.id,
    senderId: row.sender_id,
    senderName: nameOverride?.name ?? profile?.display_name?.trim() ?? 'Member',
    senderAvatarUrl: nameOverride?.avatarUrl ?? profile?.avatar_url ?? null,
    text: row.body,
    mediaUrl: row.media_url,
    mediaType: row.media_type,
    thumbnailUrl: row.thumbnail_url,
    mediaWidth: row.media_width,
    mediaHeight: row.media_height,
    createdAt: new Date(row.created_at).getTime(),
    editedAt: row.edited_at ? new Date(row.edited_at).getTime() : null,
    reactions,
    myReactions,
  };
}

export type GroupChatCacheState = {
  messages: GroupChatMessage[]; // ascending — oldest first, newest last
  pinnedPrompt: string | null;
  muted: boolean;
  hasMoreOlder: boolean;
};

const PERSIST_KEY = 'docsfitness.groupChatCache.v1';
// Requirement 4's own device cache only ever needs to hold what a reopen
// shows BEFORE anything new is fetched — the same newest-30 window
// requirement 3 already defines, not the member's full scroll-back
// history (which only ever needs to live in memory for the one session
// that paged it in).
const PERSIST_MESSAGE_LIMIT = GROUP_CHAT_PAGE_SIZE;

function loadPersistedCache(): GroupChatCacheState | null {
  return loadJSON<GroupChatCacheState | null>(PERSIST_KEY, null);
}

function savePersistedCache(state: GroupChatCacheState): void {
  const messages =
    state.messages.length > PERSIST_MESSAGE_LIMIT ? state.messages.slice(state.messages.length - PERSIST_MESSAGE_LIMIT) : state.messages;
  // Never persists a still-`pending` optimistic bubble — see the matching
  // comment this already carried in useGroupChat.ts before this file
  // existed: a send that was interrupted mid-flight (closed before the
  // real row came back) would otherwise resurrect a "sending…" ghost on
  // the next reopen that nothing will ever resolve.
  const cacheable = messages.some((m) => m.pending) ? messages.filter((m) => !m.pending) : messages;
  saveJSON(PERSIST_KEY, { ...state, messages: cacheable });
}

function removePersistedCache(): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(PERSIST_KEY);
  } catch {
    // ignore availability errors, same convention as storage.ts
  }
}

// FIX 3 (round 115), now owned by this file: keeps the chat's last-loaded
// state alive across open/close WITHIN this browser tab's session — see
// the file header comment above for the full three-layer picture.
let memoryCache: GroupChatCacheState | null = null;
let memoryCacheHydrated = false;

// Lazily hydrates memoryCache from localStorage the FIRST time anything in
// this module asks for it in a fresh session — after that, memoryCache
// alone is the source of truth (and is itself re-persisted on every
// update, see persistGroupChatState below), so this never re-reads
// localStorage a second time in the same tab session.
function ensureHydrated(): void {
  if (memoryCacheHydrated) return;
  memoryCacheHydrated = true;
  if (!memoryCache) memoryCache = loadPersistedCache();
}

export function getGroupChatMemoryCache(): GroupChatCacheState | null {
  ensureHydrated();
  return memoryCache;
}

// Called by useGroupChat.ts on every update, and by prefetchGroupChat
// below — the one place either in-memory or on-device state actually
// changes, so the two can never drift out of sync with each other.
export function persistGroupChatState(state: GroupChatCacheState): void {
  memoryCache = state;
  memoryCacheHydrated = true;
  savePersistedCache(state);
}

// Called alongside requestAppReset() on sign-out (see SettingsScreen.tsx,
// via useGroupChat.ts's own re-exported clearGroupChatCache) — both the
// in-memory and the on-device copy need clearing, or signing out and back
// in as a different member on the same tab/device could briefly show the
// previous member's cached messages and reactions.
export function clearGroupChatCache(): void {
  memoryCache = null;
  memoryCacheHydrated = true;
  removePersistedCache();
}

// CHECKPOINT 8 TUNE UP 13, item 2 — both the cached-reopen "what's new"
// fetch above (useGroupChat.ts's own initial-load effect) and
// prefetchGroupChat below only ever ask for messages NEWER than whatever's
// already cached, which is correct for the message itself but leaves a
// reaction ADDED OR REMOVED on an already-cached message completely
// unrefreshed — the live group_chat_cheers INSERT/DELETE handlers only ever
// apply while this device is actively mounted and subscribed, so a reaction
// placed on an older message while a viewer's own device was closed (or
// simply not yet opened this chat since the reaction was added) left that
// viewer's cached copy showing whatever count it last saw, forever, until
// the message aged out of the cached window — exactly the reported "one
// account sees heart 1 / shaka 2 / muscle 1, another sees nothing at all on
// the same message" bug. This re-queries group_chat_cheers directly for
// exactly the message ids already held, and returns the real, current
// reaction state for each (a message with every one of its reactions since
// removed correctly comes back zeroed out, never left at a stale nonzero
// count, since reactionsOf's own default already starts every emoji at 0).
// Called by both useGroupChat's cached-reopen effect and prefetchGroupChat
// immediately below, right alongside the "what's new" messages fetch, so
// every reopen — mounted or background — fixes up stale reaction counts on
// old messages the same way it already picks up brand new messages.
export async function refreshReactionsFor(
  messageIds: string[],
  viewerId: string | undefined
): Promise<Map<string, { reactions: Record<string, number>; myReactions: string[] }>> {
  const result = new Map<string, { reactions: Record<string, number>; myReactions: string[] }>();
  if (messageIds.length === 0) return result;
  const { data, error } = await supabase.from('group_chat_cheers').select('message_id, member_id, emoji').in('message_id', messageIds);
  if (error || !data) return result; // best-effort — a failed refresh just leaves whatever reaction state was already cached
  const byMessage = new Map<string, CheerRow[]>();
  (data as { message_id: string; member_id: string; emoji: string }[]).forEach((r) => {
    const list = byMessage.get(r.message_id) ?? [];
    list.push({ member_id: r.member_id, emoji: r.emoji });
    byMessage.set(r.message_id, list);
  });
  for (const id of messageIds) result.set(id, reactionsOf(byMessage.get(id), viewerId));
  return result;
}

// Requirement 6 — a background prefetch, independent of any mounted React
// component, callable from App.tsx (once signed in, "when the app opens")
// and CommunityScreen.tsx (on focus, "when the Community tab is shown").
// Fetches the newest GROUP_CHAT_PAGE_SIZE messages (or, if memoryCache
// already has something, only what's newer than its newest message — the
// identical "what's new" shape useGroupChat's own initial-load effect
// already used) plus the pinned prompt and mute flag, and persists the
// result — so by the time a member actually opens the chat, there's
// already something fresh waiting, cached-reopen-fast, with no visible
// loading state of its own (nothing renders this; it's pure data).
//
// A shared in-flight promise means two near-simultaneous callers (e.g. the
// app-open call and a fast tab switch) share one real network round trip
// rather than racing two.
let inFlightPrefetch: Promise<void> | null = null;

export function prefetchGroupChat(userId: string): Promise<void> {
  if (inFlightPrefetch) return inFlightPrefetch;
  inFlightPrefetch = (async () => {
    try {
      ensureHydrated();
      const cachedAtStart = memoryCache;
      const messagesQuery = cachedAtStart
        ? supabase
            .from('group_chat_messages')
            .select(MESSAGE_SELECT)
            .eq('deleted', false)
            .gt('created_at', new Date(cachedAtStart.messages[cachedAtStart.messages.length - 1]?.createdAt ?? 0).toISOString())
            .order('created_at', { ascending: true })
        : supabase
            .from('group_chat_messages')
            .select(MESSAGE_SELECT)
            .eq('deleted', false)
            .order('created_at', { ascending: false })
            .limit(GROUP_CHAT_PAGE_SIZE);

      // CHECKPOINT 8 TUNE UP 13, item 2 — refresh reaction state for exactly
      // the already-cached messages a reopen would otherwise leave stale (see
      // refreshReactionsFor's own comment above for the real bug this closes),
      // in parallel with the "what's new" messages fetch itself.
      const [msgsRes, settingsRes, refreshedReactions] = await Promise.all([
        messagesQuery,
        supabase.from('group_chat_settings').select('pinned_prompt').eq('id', 1).maybeSingle(),
        refreshReactionsFor(cachedAtStart ? cachedAtStart.messages.slice(-GROUP_CHAT_PAGE_SIZE).map((m) => m.id) : [], userId),
      ]);
      if (msgsRes.error) return; // best-effort — a failed prefetch just leaves whatever cache already existed
      const rows = (msgsRes.data as unknown as MessageRow[]) ?? [];
      const pinnedPrompt = (settingsRes.data as { pinned_prompt: string | null } | null)?.pinned_prompt ?? null;

      if (cachedAtStart) {
        const existingIds = new Set(cachedAtStart.messages.map((m) => m.id));
        const fresh = rows.filter((r) => !existingIds.has(r.id)).map((r) => rowToMessage(r, userId));
        const refreshedExisting = cachedAtStart.messages.map((m) => {
          const r = refreshedReactions.get(m.id);
          return r ? { ...m, reactions: r.reactions, myReactions: r.myReactions } : m;
        });
        persistGroupChatState({
          messages: [...refreshedExisting, ...fresh],
          pinnedPrompt,
          muted: cachedAtStart.muted,
          hasMoreOlder: cachedAtStart.hasMoreOlder,
        });
      } else {
        persistGroupChatState({
          messages: [...rows].reverse().map((r) => rowToMessage(r, userId)),
          pinnedPrompt,
          muted: false, // the mute flag is a small, cheap per-account row — the real chat open always re-reads it fresh anyway
          hasMoreOlder: rows.length === GROUP_CHAT_PAGE_SIZE,
        });
      }
    } catch {
      // Best-effort, exactly like every other background prefetch in this
      // app — a failure here is invisible and simply means the next real
      // chat open falls back to its own normal fetch instead of finding
      // something already warm.
    } finally {
      inFlightPrefetch = null;
    }
  })();
  return inFlightPrefetch;
}

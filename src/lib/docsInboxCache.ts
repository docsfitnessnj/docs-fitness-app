// MESSAGE DOC ROUND, JOB 1 — the data layer behind instant open, mirroring
// groupChatCache.ts's own three-layer picture exactly (an in-memory cache
// surviving a screen unmount, a localStorage-persisted copy surviving a
// reload, and a standalone prefetch function with no dependency on any
// mounted component), applied to two different things this feature needs
// fast:
//
// 1. THE MEMBER'S OWN THREAD (used by MessagesScreen, via useDocThread.ts)
//    — one thread, cached and persisted exactly like group chat's own
//    messages: the newest DOC_THREAD_PAGE_SIZE on open, older pages loaded
//    on demand (useDocThread's own loadOlder).
// 2. DOC'S OWN THREAD LIST (used by DocsInboxScreen, via
//    DocsInboxContext) — admin only. The real fix here isn't caching per
//    se, it's that the list no longer needs every message in the whole
//    table to build itself at all: doc_thread_summaries() (migration_047)
//    computes "the one row per thread that matters for a list" server
//    side, so this is a single small RPC call, not a full-table fetch —
//    caching it on top (memory + localStorage) is what then makes
//    REOPENING the inbox instant too, the same way group chat's own
//    prefetch does for its message list.
//
// Each admin-opened THREAD's own messages (DocsInboxScreen's detail view)
// use the exact same useDocThread.ts hook the member side does — cached
// in memory (per member id, cleared on sign out below) for the life of
// this tab's session, with no localStorage persistence of its own: the
// one real "instant" ask for Doc's side is the LIST (every thread, every
// time the inbox opens) and RE-opening an already-opened thread within
// the same session, not a background prefetch of every member's entire
// history before anyone's asked for it.
import { MediaAttachment } from './media';
import { convertVoiceNoteForUpload } from './voiceNoteFormat';
import { moreOlderAfter, reconcileMessages } from './reconcileMessages';
import { supabase } from './supabaseClient';
import { loadJSON, saveJSON } from './storage';
import { REACTION_EMOJIS } from '../context/CommunityContext';

export type VoiceNote = { uri: string; durationMs: number };

export type DocMessage = {
  id: string;
  memberId: string;
  senderId: string;
  mine: boolean;
  text: string;
  media: MediaAttachment | null;
  voice: VoiceNote | null;
  createdAt: number;
  pending?: boolean;
  // TUNE UP 12, item 3 -- set the instant the sender edits this message's
  // own text; a small "Edited" tag renders whenever this is non-null.
  editedAt?: number | null;
  // TUNE UP 14, item 2 -- the same reaction shape groupChatCache.ts's
  // GroupChatMessage already carries, computed the same way (reactionsOf
  // below), so DocThreadView.tsx's reaction row works identically.
  reactions: Record<string, number>;
  myReactions: string[];
};

// TUNE UP 14, item 2 -- one row per (message, reactor, emoji), mirroring
// groupChatCache.ts's own CheerRow exactly.
export type CheerRow = { member_id: string; emoji: string };

function reactionsOf(rows: CheerRow[] | undefined, viewerId: string | undefined): { reactions: Record<string, number>; myReactions: string[] } {
  const reactions: Record<string, number> = {};
  for (const emoji of REACTION_EMOJIS) reactions[emoji] = 0;
  const myReactions: string[] = [];
  (rows ?? []).forEach((r) => {
    reactions[r.emoji] = (reactions[r.emoji] ?? 0) + 1;
    if (r.member_id === viewerId) myReactions.push(r.emoji);
  });
  return { reactions, myReactions };
}

export type SendMessageInput = {
  text: string;
  media?: MediaAttachment | null;
  voice?: VoiceNote | null;
};

export type DocThreadSummary = {
  memberId: string;
  memberName: string;
  memberAvatarUrl: string | null;
  // A plain preview string (text, or "Voice note" / "Photo" / "Video" for
  // a caption-less attachment — the same fallback DocsInboxScreen's own
  // previewOf() used before this round, minus the emoji prefixes it used
  // to carry: this function is being rewritten anyway as a direct
  // consequence of the new, scalar-only summary shape, so the round's own
  // "no emojis in user-facing text" rule applies to it too).
  lastPreviewText: string;
  lastActivityAt: number;
  // A member message Doc hasn't read yet — Doc's own replies never count.
  unread: boolean;
};

// Requirement: "page older messages (30 at a time) instead of loading the
// whole history" — also the page size for the very first open.
export const DOC_THREAD_PAGE_SIZE = 30;

export type MessageRow = {
  id: string;
  member_id: string;
  sender_id: string;
  body: string;
  media_url: string | null;
  media_type: 'image' | 'video' | null;
  voice_url: string | null;
  voice_duration_ms: number | null;
  created_at: string;
  edited_at: string | null;
  doc_message_cheers: CheerRow[];
};

export const MESSAGE_SELECT =
  'id, member_id, sender_id, body, media_url, media_type, voice_url, voice_duration_ms, created_at, edited_at, doc_message_cheers(member_id, emoji)';

export function rowToMessage(row: MessageRow, viewerId: string | undefined): DocMessage {
  const { reactions, myReactions } = reactionsOf(row.doc_message_cheers, viewerId);
  return {
    id: row.id,
    memberId: row.member_id,
    senderId: row.sender_id,
    mine: row.sender_id === viewerId,
    text: row.body,
    media: row.media_url ? { uri: row.media_url, type: row.media_type ?? 'image' } : null,
    voice: row.voice_url ? { uri: row.voice_url, durationMs: row.voice_duration_ms ?? 0 } : null,
    createdAt: new Date(row.created_at).getTime(),
    editedAt: row.edited_at ? new Date(row.edited_at).getTime() : null,
    reactions,
    myReactions,
  };
}

// Unsent, but the real delete waits for the UNDO bar, so the server still has
// them. They must not come back if the conversation is opened again meanwhile.
export const unsentMessageIds = new Set<string>();

// The newest page, reactions included. Asked for the same way with or without
// a cache: only the whole page can show that a cached message is gone.
export function fetchNewestPage(memberId: string) {
  return supabase
    .from('doc_messages')
    .select(MESSAGE_SELECT)
    .eq('member_id', memberId)
    .order('created_at', { ascending: false })
    .limit(DOC_THREAD_PAGE_SIZE);
}

export function pageOf(rows: MessageRow[], viewerId: string): DocMessage[] {
  return rows
    .filter((r) => !unsentMessageIds.has(r.id))
    .map((r) => rowToMessage(r, viewerId))
    .reverse();
}

type ThreadSummaryRow = {
  member_id: string;
  member_name: string;
  member_avatar_url: string | null;
  last_message_id: string;
  last_text: string;
  last_has_voice: boolean;
  last_media_type: 'image' | 'video' | null;
  last_sender_id: string;
  last_created_at: string;
  member_last_read_at: string;
  admin_last_read_at: string | null;
};

function previewTextOf(row: ThreadSummaryRow): string {
  const trimmed = row.last_text.trim();
  if (trimmed.length > 0) return trimmed;
  if (row.last_has_voice) return 'Voice note';
  if (row.last_media_type === 'video') return 'Video';
  if (row.last_media_type) return 'Photo';
  return '';
}

export function rowToThreadSummary(row: ThreadSummaryRow): DocThreadSummary {
  const adminLastReadAt = row.admin_last_read_at ? new Date(row.admin_last_read_at).getTime() : 0;
  const lastCreatedAt = new Date(row.last_created_at).getTime();
  return {
    memberId: row.member_id,
    memberName: row.member_name?.trim() || 'Member',
    memberAvatarUrl: row.member_avatar_url,
    lastPreviewText: previewTextOf(row),
    lastActivityAt: lastCreatedAt,
    unread: row.last_sender_id === row.member_id && lastCreatedAt > adminLastReadAt,
  };
}

// Voice notes and photo/video attachments are uploaded for real (not kept
// as a local-only file URI) — this is a shared, cross-device inbox, so a
// photo a member sends is actually visible to Doc from her own device.
// MESSAGE DOC ROUND, JOB 3 — a voice note is converted to a universally
// playable format (see voiceNoteFormat.ts) before it ever uploads; the
// extension/content type below reflect whatever that conversion actually
// produced, never a hardcoded guess.
export async function uploadMessageFile(memberId: string, localUri: string, kind: 'image' | 'video' | 'voice'): Promise<string> {
  const response = await fetch(localUri);
  const sourceBlob = await response.blob();
  let blob: Blob = sourceBlob;
  let extension: string;
  let contentType: string | undefined;
  if (kind === 'voice') {
    const converted = await convertVoiceNoteForUpload(sourceBlob);
    blob = converted.blob;
    extension = converted.extension;
    contentType = converted.contentType;
  } else if (kind === 'video') {
    extension = 'mp4';
    contentType = sourceBlob.type || undefined;
  } else {
    extension = sourceBlob.type.includes('png') ? 'png' : 'jpg';
    contentType = sourceBlob.type || undefined;
  }
  const path = `${memberId}/${kind}-${Date.now()}-${Math.random().toString(36).slice(2)}.${extension}`;
  const { error } = await supabase.storage.from('message-media').upload(path, blob, { upsert: false, contentType });
  if (error) throw error;
  const { data } = supabase.storage.from('message-media').getPublicUrl(path);
  return data.publicUrl;
}

// ----------------------------------------------------------------------------
// Cache layer 1 — the member's own thread (MessagesScreen).
// ----------------------------------------------------------------------------
export type DocThreadCacheState = {
  messages: DocMessage[]; // ascending — oldest first, newest last
  hasMoreOlder: boolean;
};

const MY_THREAD_PERSIST_KEY = 'docsfitness.myDocThreadCache.v1';

let myThreadMemoryCache: DocThreadCacheState | null = null;
let myThreadHydrated = false;

function ensureMyThreadHydrated(): void {
  if (myThreadHydrated) return;
  myThreadHydrated = true;
  if (!myThreadMemoryCache) myThreadMemoryCache = loadJSON<DocThreadCacheState | null>(MY_THREAD_PERSIST_KEY, null);
}

export function getMyThreadMemoryCache(): DocThreadCacheState | null {
  ensureMyThreadHydrated();
  return myThreadMemoryCache;
}

export function persistMyThreadState(state: DocThreadCacheState): void {
  myThreadMemoryCache = state;
  myThreadHydrated = true;
  const bounded = state.messages.length > DOC_THREAD_PAGE_SIZE ? state.messages.slice(state.messages.length - DOC_THREAD_PAGE_SIZE) : state.messages;
  // Never persists a still-pending optimistic message — the same reason
  // groupChatCache.ts's savePersistedCache never does: an interrupted send
  // would otherwise resurrect a "sending…" ghost on the next reopen that
  // nothing will ever resolve.
  const cacheable = bounded.some((m) => m.pending) ? bounded.filter((m) => !m.pending) : bounded;
  saveJSON(MY_THREAD_PERSIST_KEY, { ...state, messages: cacheable });
}

let inFlightMyThreadPrefetch: Promise<void> | null = null;

// Requirement: "prefetch the member's thread when the app loads or when
// the drawer opens" — a standalone function with no dependency on
// MessagesScreen being mounted at all, same shape as prefetchGroupChat.
export function prefetchMyThread(userId: string): Promise<void> {
  if (inFlightMyThreadPrefetch) return inFlightMyThreadPrefetch;
  inFlightMyThreadPrefetch = (async () => {
    try {
      ensureMyThreadHydrated();
      const cachedAtStart = myThreadMemoryCache;
      const { data, error } = await fetchNewestPage(userId);
      if (error) return;
      const rows = (data as unknown as MessageRow[]) ?? [];
      const page = pageOf(rows, userId);
      const pageIsFull = rows.length === DOC_THREAD_PAGE_SIZE;
      // The conversation may have been opened and changed since this was asked for.
      const cachedNow = myThreadMemoryCache;
      const messages = reconcileMessages(cachedNow?.messages ?? [], cachedAtStart?.messages ?? [], page, { pageIsFull });
      persistMyThreadState({ messages, hasMoreOlder: moreOlderAfter(messages, page, pageIsFull, cachedNow?.hasMoreOlder ?? true) });
    } catch {
      // Best-effort — a failed prefetch just leaves whatever cache already existed.
    } finally {
      inFlightMyThreadPrefetch = null;
    }
  })();
  return inFlightMyThreadPrefetch;
}

// ----------------------------------------------------------------------------
// Cache layer 2 — an admin-opened thread (DocsInboxScreen's detail view).
// Memory-only, per member id — see this file's own header comment for why
// that's the right amount of caching for this side.
// ----------------------------------------------------------------------------
const adminThreadMemoryCache = new Map<string, DocThreadCacheState>();

export function getAdminThreadMemoryCache(memberId: string): DocThreadCacheState | null {
  return adminThreadMemoryCache.get(memberId) ?? null;
}

export function setAdminThreadMemoryCache(memberId: string, state: DocThreadCacheState): void {
  adminThreadMemoryCache.set(memberId, state);
}

// ----------------------------------------------------------------------------
// Cache layer 3 — Doc's own thread list (DocsInboxScreen's list view +
// the hamburger drawer's "DOC'S INBOX" unread dot).
// ----------------------------------------------------------------------------
const THREAD_SUMMARIES_PERSIST_KEY = 'docsfitness.docThreadSummariesCache.v1';

let threadSummariesMemoryCache: DocThreadSummary[] | null = null;
let threadSummariesHydrated = false;

function ensureThreadSummariesHydrated(): void {
  if (threadSummariesHydrated) return;
  threadSummariesHydrated = true;
  if (!threadSummariesMemoryCache) threadSummariesMemoryCache = loadJSON<DocThreadSummary[] | null>(THREAD_SUMMARIES_PERSIST_KEY, null);
}

export function getThreadSummariesMemoryCache(): DocThreadSummary[] | null {
  ensureThreadSummariesHydrated();
  return threadSummariesMemoryCache;
}

export function persistThreadSummaries(summaries: DocThreadSummary[]): void {
  threadSummariesMemoryCache = summaries;
  threadSummariesHydrated = true;
  saveJSON(THREAD_SUMMARIES_PERSIST_KEY, summaries);
}

let inFlightThreadSummariesPrefetch: Promise<DocThreadSummary[] | null> | null = null;

// Admin-only — the real RPC (doc_thread_summaries(), migration_047)
// already returns zero rows for a non-admin caller, but this is only ever
// called from an admin-gated call site (DocsInboxContext.tsx, App.tsx) to
// avoid a wasted request for every other signed-in member.
export function prefetchThreadSummaries(): Promise<DocThreadSummary[] | null> {
  if (inFlightThreadSummariesPrefetch) return inFlightThreadSummariesPrefetch;
  inFlightThreadSummariesPrefetch = (async () => {
    try {
      const { data, error } = await supabase.rpc('doc_thread_summaries');
      if (error) return null;
      const rows = (data as unknown as ThreadSummaryRow[]) ?? [];
      const summaries = rows.map(rowToThreadSummary);
      persistThreadSummaries(summaries);
      return summaries;
    } catch {
      return null;
    } finally {
      inFlightThreadSummariesPrefetch = null;
    }
  })();
  return inFlightThreadSummariesPrefetch;
}

// The list as it is from this moment on. A request already on its way may have
// been answered before the latest message was saved, so it is waited out first.
export async function refetchThreadSummaries(): Promise<DocThreadSummary[] | null> {
  if (inFlightThreadSummariesPrefetch) await inFlightThreadSummariesPrefetch;
  return prefetchThreadSummaries();
}

// Called alongside requestAppReset() on sign-out, the same convention
// clearGroupChatCache() already established — both the in-memory and the
// on-device copies need clearing, or signing out and back in as a
// different member/admin on the same tab could briefly show the previous
// account's cached thread(s) before a real fetch overwrites them.
export function clearDocsInboxCache(): void {
  myThreadMemoryCache = null;
  myThreadHydrated = true;
  adminThreadMemoryCache.clear();
  threadSummariesMemoryCache = null;
  threadSummariesHydrated = true;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(MY_THREAD_PERSIST_KEY);
      localStorage.removeItem(THREAD_SUMMARIES_PERSIST_KEY);
    }
  } catch {
    // ignore availability errors, same convention as storage.ts
  }
}

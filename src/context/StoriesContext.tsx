import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { MediaAttachment } from '../lib/media';
import { isBackendUnavailableError, supabase, uploadFileWithProgress } from '../lib/supabaseClient';
import { fastRemoveChannel } from '../lib/deferredRealtimeChannel';
import { getVideoDuration } from '../lib/videoDuration';
import { showAlert } from '../lib/alert';
import { loadJSON, saveJSON } from '../lib/storage';
import { showUndoToast } from '../lib/undoToast';

// Round 66: Doc's Stories go real -- server-backed (migration_036.sql),
// replacing the device-local seed array this context ran on since it was
// first built. A story is live for exactly 24 hours from createdAt, the
// SAME rule the server's own SELECT RLS policy already enforces -- this
// client-side filter is never the enforcement (a member's own fetch
// already only ever returns a live row, or an admin's own expired-row
// visibility is simply not surfaced here, see below), only a defensive
// mirror so "activeStories" always means the same thing regardless of
// which account happens to be signed in.
export type StoryItem = {
  id: string;
  mediaType: 'image' | 'video';
  mediaUri: string;
  createdAt: number;
};

const STORY_TTL_MS = 24 * 60 * 60 * 1000;
const STORY_MEDIA_BUCKET = 'story-media';

// Round 67: a real 30-second phone video failed to post while a photo
// posted fine the same session -- investigated directly before writing
// anything (see AGENTS.md's own Round 67 section for the full evidence
// trail: a real ~32MB/30-second H.264 fixture built to match, no
// client-side video re-encoding or upload timeout found anywhere in this
// app's own code, and the real root cause -- no size check at all existed
// before this round, so an oversized pick was never refused up front, only
// ever let fail late against whatever Supabase's own ceiling happens to
// be). Kept in sync with migration_037.sql's own story-media
// file_size_limit, the exact convention migration_016.sql already
// established for group chat's own 50MB number.
const MAX_STORY_UPLOAD_BYTES = 250 * 1024 * 1024; // 250MB
const MAX_STORY_VIDEO_DURATION_SECONDS = 90;

const STORY_TOO_LARGE_MESSAGE = 'That file is too big to post. Keep it under 250MB and try again.';
const STORY_TOO_LONG_MESSAGE = 'Video too long. Keep it under 90 seconds and try again.';
const STORY_GENERIC_FAILURE_MESSAGE = 'Something went wrong uploading that. Try again.';

// Mirrors supabaseClient.ts's own describeChatFailure, with story-flavored
// copy rather than chat-flavored copy -- the same classification logic
// (a genuine Storage rejection vs. a real connection/backend failure),
// kept as its own small local function rather than generalizing the
// shared one, since the two features' copy genuinely differs ("post" vs.
// "send") and this is the only other caller. Reached only as a defense in
// depth backstop now -- the real, primary fix is the client-side
// pre-upload size/duration checks in postStory below, which refuse a bad
// pick before any upload is ever attempted.
function describeStoryFailure(error: unknown): string {
  if (isBackendUnavailableError(error)) return STORY_GENERIC_FAILURE_MESSAGE;
  const err = (error ?? {}) as { message?: string; __isStorageError?: boolean };
  const message = err.message ?? '';
  if (err.__isStorageError) {
    if (/exceeded the maximum allowed size/i.test(message)) return STORY_TOO_LARGE_MESSAGE;
    if (/mime type|not supported|invalid (file|mime)/i.test(message)) return "That file type isn't supported here.";
    return message ? `Couldn't post that: ${message}` : "Couldn't post that. Something went wrong with the upload.";
  }
  return STORY_GENERIC_FAILURE_MESSAGE;
}

type StoryRow = {
  id: string;
  // ACCESS ROUND: nullable now -- stories_feed() (migration_041.sql) nulls
  // this for a Dockside account, same "full content locked, existence
  // signal stays visible" shape as Doc's WODs/COW. See rowToStory below.
  media_url: string | null;
  media_type: 'photo' | 'video';
  created_at: string;
};

function rowToStory(row: StoryRow): StoryItem {
  return {
    id: row.id,
    mediaType: row.media_type === 'video' ? 'video' : 'image',
    // ACCESS ROUND: stories_feed() nulls media_url for an account without
    // full content access (the real row/ring still exists, so Dockside
    // keeps the documented "sees the ring, tapping it shows the lock"
    // design -- see MembershipContext's own storiesAccess comment) --
    // StoryViewer/deleteStory never run for that account at all (the ring
    // opens StoryLockedModal instead, and the delete control is
    // admin-only), so an empty string here is never actually read.
    mediaUri: row.media_url ?? '',
    createdAt: new Date(row.created_at).getTime(),
  };
}

type StoriesContextValue = {
  activeStories: StoryItem[];
  hasUnviewed: boolean;
  isViewed: (id: string) => boolean;
  markViewed: (id: string) => void;
  posting: boolean;
  // Round 67: real upload progress, driven by uploadFileWithProgress's own
  // xhr.upload.onprogress (exactly the mechanism useGroupChat.ts's video
  // upload already established) -- a 0-1 fraction once real progress is
  // available, the literal string 'indeterminate' before the first real
  // progress event arrives (or if a progress-tracked upload couldn't be
  // used at all, the one documented fallback case), and null whenever
  // nothing is posting. StoryRow reads this to drive the real circular
  // progress ring; it's never a fake/decorative spinner standing in for a
  // number this context doesn't actually have.
  uploadProgress: number | 'indeterminate' | null;
  postStory: (media: MediaAttachment) => Promise<void>;
  // Round 67: admin-only, enforced server-side by migration_036.sql's own
  // RLS delete policy -- this is purely the client call.
  // EDIT EVERYTHING ROUND, item 4: now synchronous -- removes the story
  // from the local list immediately (so StoryViewer's own navigation --
  // advance to the next story, or close if none remain -- can react right
  // away, with nothing to await) and shows the shared undo bar; the real
  // DELETE is deferred to that bar's own onCommit. See deleteStory's own
  // comment below for why.
  deleteStory: (id: string) => void;
  // Round 69: the existing internal fetchStories(), already called after
  // every write/realtime update below -- exposed on the public API so
  // Community's own pull-to-refresh gesture can trigger a real refresh of
  // the story ring through this same mechanism, never a second fetch.
  refetch: () => Promise<void>;
};

const StoriesContext = createContext<StoriesContextValue | undefined>(undefined);

const VIEWED_KEY = 'watchedStories';

export function StoriesProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [stories, setStories] = useState<StoryItem[]>([]);
  // Plain in-memory, per-device tracking -- no new table for view tracking,
  // the exact convention the brief itself names as fine to keep. Kept on the
  // device, so a watched story is still gray after the app is closed.
  const [viewed, setViewed] = useState<Record<string, boolean>>(() => loadJSON(VIEWED_KEY, {}));
  const [posting, setPosting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | 'indeterminate' | null>(null);
  const mountedRef = useRef(true);
  const postingRef = useRef(false);
  // Only the newest answer counts. Posting, a live update and coming back to
  // the app can all ask at once, and an older answer must not land last.
  const askedRef = useRef(0);
  // Deleted, but the server keeps them until the UNDO bar is gone.
  const deletingRef = useRef(new Set<string>());

  const fetchStories = useCallback(async () => {
    if (!user) {
      setStories([]);
      return;
    }
    // ACCESS ROUND: reads the stories_feed() RPC (migration_041.sql)
    // instead of the bare `stories` table directly -- a security definer
    // function that nulls media_url for an account without full content
    // access, while keeping the row (and therefore the ring) visible to
    // everyone, exactly as before. Oldest first -- newest last, the real
    // Instagram-story stacking order (sorted inside the function itself).
    const asked = ++askedRef.current;
    const { data, error } = await supabase.rpc('stories_feed');
    if (asked !== askedRef.current) return;
    // A read that failed says nothing about the stories, so they stay.
    if (error || !data) return;
    const next = (data as StoryRow[])
      .filter((row) => !deletingRef.current.has(row.id))
      .map(rowToStory)
      .sort((a, b) => a.createdAt - b.createdAt);
    // The same stories keep the same list, so nothing is drawn again for them.
    setStories((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  }, [user]);

  useEffect(() => {
    mountedRef.current = true;
    fetchStories();
    return () => {
      mountedRef.current = false;
    };
  }, [fetchStories]);

  // Live updates -- an admin's story goes up for every already-open member
  // session instantly, not just on the next cold load. Unfiltered, the
  // same convention ClassBookingContext/GroupChatUnreadContext's own
  // postgres_changes subscriptions already use: RLS already means this
  // account is only ever sent a change to a row it can read, so no
  // ownership check is needed here to stay correct, only to stay cheap.
  useEffect(() => {
    if (!user) return;
    const mountId = Math.random().toString(36).slice(2);
    const channel = supabase
      .channel(`stories-changes-${mountId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stories' }, () => {
        if (mountedRef.current) fetchStories();
      })
      .subscribe();
    return () => {
      fastRemoveChannel(channel);
    };
  }, [user, fetchStories]);

  // An installed app is put away and brought back, not reopened, so this is
  // when it finds a story posted meanwhile.
  useEffect(() => {
    if (!user || typeof document === 'undefined') return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') fetchStories();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [user, fetchStories]);

  const checkAndPost = useCallback(
    async (media: MediaAttachment) => {
      if (!user) return;

      // PART 5.2 / PART 1 -- a video that's too long is refused up front,
      // before any upload (or even a blob fetch) starts. getVideoDuration
      // reads the local file's own metadata via an off-screen <video>
      // element -- no network cost.
      if (media.type === 'video') {
        const duration = await getVideoDuration(media.uri);
        if (duration !== null && duration > MAX_STORY_VIDEO_DURATION_SECONDS) {
          showAlert("Couldn't Post Story", STORY_TOO_LONG_MESSAGE);
          return;
        }
      }

      // PART 1 -- the real byte size check, BEFORE any upload is attempted. fetch() against a local blob:/
      // object: URI never touches the network (it's the same document that
      // created it), so this is a cheap, instant read, not a real request.
      let blob: Blob;
      try {
        blob = await fetch(media.uri).then((r) => r.blob());
      } catch {
        showAlert("Couldn't Post Story", STORY_GENERIC_FAILURE_MESSAGE);
        return;
      }
      if (blob.size > MAX_STORY_UPLOAD_BYTES) {
        showAlert("Couldn't Post Story", STORY_TOO_LARGE_MESSAGE);
        return;
      }

      // Real progress is only known once uploadFileWithProgress's own real
      // xhr.upload.onprogress events start arriving -- 'indeterminate'
      // until then (and permanently, if a progress-tracked upload couldn't
      // be used at all, the one documented fallback below), never a fake
      // fraction standing in for a number this doesn't have yet.
      setUploadProgress('indeterminate');
      try {
        const extension = media.type === 'video' ? 'mp4' : blob.type.includes('png') ? 'png' : 'jpg';
        const path = `${user.id}/${Date.now()}-${Math.random().toString(36).slice(2)}.${extension}`;

        // PART 5.3 -- real upload progress, the exact uploadFileWithProgress
        // mechanism useGroupChat.ts's own video upload already established
        // (a raw-XHR replication of supabase-js's own upload request, purely
        // so xhr.upload.onprogress is observable). Falls back to the plain,
        // non-progress-tracked upload only in the one documented case that
        // function itself throws for (no session token available at this
        // exact moment) -- a genuine Storage rejection is never swallowed by
        // that fallback, it's re-thrown as-is.
        let progressUploadSucceeded = false;
        try {
          await uploadFileWithProgress(STORY_MEDIA_BUCKET, path, blob, `${60 * 60 * 24}`, (p) => setUploadProgress(p));
          progressUploadSucceeded = true;
        } catch (err) {
          if ((err as { __isStorageError?: boolean } | null)?.__isStorageError) throw err;
          setUploadProgress('indeterminate');
        }
        if (!progressUploadSucceeded) {
          const { error: uploadError } = await supabase.storage.from(STORY_MEDIA_BUCKET).upload(path, blob, {
            upsert: false,
            contentType: blob.type || undefined,
            cacheControl: `${60 * 60 * 24}`,
          });
          if (uploadError) throw uploadError;
        }

        const { data: publicUrlData } = supabase.storage.from(STORY_MEDIA_BUCKET).getPublicUrl(path);
        const { error: insertError } = await supabase.from('stories').insert({
          media_url: publicUrlData.publicUrl,
          media_type: media.type === 'video' ? 'video' : 'photo',
          created_by: user.id,
        });
        if (insertError) throw insertError;
        await fetchStories();
      } catch (err) {
        // PART 2 -- nothing optimistic was ever set above (the story list
        // is only ever updated by fetchStories, after a real successful
        // insert) -- postStory's own finally is the ENTIRE rollback this
        // needs: posting/uploadProgress reset to exactly their pre-attempt
        // values, with no stale story, no stuck spinner, no disabled
        // control left behind.
        showAlert("Couldn't Post Story", describeStoryFailure(err));
      }
    },
    [user, fetchStories]
  );

  // The plus shows it is working from the moment a file is chosen, not only
  // once the checks before the upload are done, and always goes back.
  const postStory = useCallback(
    async (media: MediaAttachment) => {
      if (postingRef.current) return;
      postingRef.current = true;
      setPosting(true);
      setUploadProgress('indeterminate');
      try {
        await checkAndPost(media);
      } finally {
        postingRef.current = false;
        setPosting(false);
        setUploadProgress(null);
      }
    },
    [checkAndPost]
  );

  // PART 4 -- admin-only in the UI (StoryViewer gates its own DELETE
  // control on isAdmin); the real enforcement is migration_036.sql's own
  // RLS delete policy on both the `stories` row and the storage object,
  // which this function relies on rather than duplicating client-side.
  // EDIT EVERYTHING ROUND, item 4: this used to be an immediate, awaited
  // hard delete behind a browser style confirm() alert -- the brief rules
  // that out ("do not use browser alert or confirm popups" for a delete)
  // and asks for the same shared undo bar every other delete in the app
  // now uses. The real complication, worked through directly rather than
  // skipped: StoryViewer's own navigation (advance to the next story, or
  // close if none remain) used to run only AFTER awaiting this function's
  // own success/failure -- with a deferred real delete, that result isn't
  // known until the undo window has already passed, by which point the
  // viewer may be showing something else entirely. The fix is to make the
  // navigation decision off the OPTIMISTIC removal instead, synchronously,
  // the instant this is called -- exactly the same shape every other
  // hard-delete site in this round already uses (ChallengeContext,
  // CommunityContext, WorkoutLogContext, DeckProgressContext): the real
  // row is removed from `stories` immediately, nothing is awaited, and the
  // real network DELETE only actually runs inside the undo bar's own
  // onCommit, never at all if the admin taps UNDO first.
  const deleteStory = useCallback(
    (id: string) => {
      const removed = stories.find((s) => s.id === id);
      if (!removed) return;
      deletingRef.current.add(id);
      const restoreLocally = () => {
        deletingRef.current.delete(id);
        setStories((prev) =>
          prev.some((s) => s.id === id) ? prev : [...prev, removed].sort((a, b) => a.createdAt - b.createdAt)
        );
      };
      setStories((prev) => prev.filter((s) => s.id !== id));
      showUndoToast('Story deleted.', restoreLocally, async () => {
        const { error } = await supabase.from('stories').delete().eq('id', id);
        if (error) {
          // The real delete failed after the undo window already closed --
          // restore it locally so the ring/viewer don't silently disagree
          // with what the database actually has. The realtime subscription
          // above would eventually correct this too, but there's no reason
          // to wait on that round trip when the right answer is already
          // known here.
          restoreLocally();
          return;
        }
        // Best-effort: also remove the underlying Storage object. A failed
        // object delete never blocks anything -- the row being gone is
        // what makes the story invisible everywhere (RLS, the realtime
        // subscription above); an orphaned object left behind costs
        // nothing a member can ever see.
        const objectPath = removed.mediaUri.split(`/${STORY_MEDIA_BUCKET}/`)[1];
        if (objectPath) {
          await supabase.storage
            .from(STORY_MEDIA_BUCKET)
            .remove([objectPath])
            .catch(() => {});
        }
      });
    },
    [stories]
  );

  const value = useMemo<StoriesContextValue>(() => {
    const now = Date.now();
    const activeStories = stories.filter((s) => now - s.createdAt < STORY_TTL_MS);

    return {
      activeStories,
      hasUnviewed: activeStories.some((s) => !viewed[s.id]),
      isViewed: (id) => !!viewed[id],
      markViewed: (id) => {
        if (viewed[id]) return;
        // Only stories still showing are worth remembering.
        const next: Record<string, boolean> = { [id]: true };
        for (const story of activeStories) if (viewed[story.id]) next[story.id] = true;
        setViewed(next);
        saveJSON(VIEWED_KEY, next);
      },
      posting,
      uploadProgress,
      postStory,
      deleteStory,
      refetch: fetchStories,
    };
  }, [stories, viewed, posting, uploadProgress, postStory, deleteStory, fetchStories]);

  return <StoriesContext.Provider value={value}>{children}</StoriesContext.Provider>;
}

export function useStories() {
  const ctx = useContext(StoriesContext);
  if (!ctx) {
    throw new Error('useStories must be used within a StoriesProvider');
  }
  return ctx;
}

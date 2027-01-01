import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AttemptPostRef, findAttemptPost } from '../lib/attemptPost';
import { useAuth } from './AuthContext';
import { ViewableMedia } from '../lib/media';
import { uploadMedia } from '../lib/uploadMedia';
import { newAttemptId } from '../lib/useAttempts';
import { loadJSON, saveJSON } from '../lib/storage';
import { isBackendUnavailableError, supabase } from '../lib/supabaseClient';
import { showAlert } from '../lib/alert';
import { showUndoToast } from '../lib/undoToast';

const LAST_VIEWED_STORAGE_KEY = 'docsfitness.communityLastViewed.v1';

// Who placed one reaction. Newest first wherever there is a list of them.
export type Reactor = { id: string; name: string; emoji: string };

export type Comment = {
  id: string;
  author: string;
  // CHECKPOINT 8 TUNE UP 8, item 10 — the real author's id and photo, so
  // every viewer sees the same avatar for a given member's comment, not
  // just whichever device originally rendered it. See POST_SELECT below.
  authorId: string;
  authorAvatarUrl: string | null;
  text: string;
  timeLabel: string;
  // Full five-emoji reaction set (migration_018.sql), replacing the old
  // single-heart like — same shape as Post's own reactions/myReactions
  // below, just scoped to this one comment.
  reactions: Record<string, number>;
  myReactions: string[];
  reactors: Reactor[];
  // GIPHY-powered (see lib/giphy.ts) — the only media kind a comment
  // supports. GIPHY's own CDN URL, never uploaded anywhere.
  mediaUrl?: string | null;
  // EDIT EVERYTHING ROUND, item 3 — true once this comment has ever been
  // edited after its own first post (never reset back to false). Shown as
  // a small "Edited" label.
  edited?: boolean;
  // CHECKPOINT 8 TUNE UP 8, item 9 — null for a top-level comment, set to
  // that top-level comment's own id for a reply. Always the real top-level
  // ancestor's id, never a second reply's id — both this app's own client
  // (see PostDetailModal's replyTarget flattening) and the database's own
  // flatten_comment_reply_depth() trigger (migration_060.sql) enforce one
  // level only, the same shape Instagram's own replies use.
  parentCommentId: string | null;
  // Just sent and not confirmed by the server yet.
  pending?: boolean;
};

export type WodPostMeta = {
  workoutTitle: string;
  dateLabel: string;
  notes: string;
  resultsLine?: string;
  // Round 44 — a small gold PB marker on the post, read off the already-
  // persisted is_pb flag on the member's own completion row at POST TO
  // COMMUNITY time (see LogResultsModal's own isPbNow) and persisted here
  // because another member's feed has no way to recompute a PB from the
  // poster's own private completion history.
  isPb?: boolean;
  // Which saved attempt this post is for (see lib/attemptPost.ts). Posting
  // that attempt again updates its post instead of adding a second one.
  attempt: AttemptPostRef;
  // TUNE UP 14, item 6 -- members picked from the @mention list in NOTES.
  mentionedIds?: string[];
};

export type Post = {
  id: string;
  author: string;
  authorId: string;
  // CHECKPOINT 8 TUNE UP 8, item 10 — see Comment.authorAvatarUrl above.
  authorAvatarUrl: string | null;
  // Only an admin's links are tappable, see MentionText.
  authorIsAdmin: boolean;
  timeLabel: string;
  createdAt: number;
  title: string;
  text: string;
  category: string;
  media?: ViewableMedia | null;
  reactions: Record<string, number>;
  // Which of REACTION_EMOJIS this viewer has already placed — drives the
  // "active" pill styling and lets a tap toggle a reaction off (see
  // addReaction below). The heart ❤️ is just REACTION_EMOJIS[0]; there's no
  // separate "like" concept anymore.
  myReactions: string[];
  reactors: Reactor[];
  comments: Comment[];
  pinned: boolean;
  kind: 'text' | 'wod';
  meta?: Omit<WodPostMeta, 'attempt'>;
  // Unseen activity (new post or new comment) — shows the gold dot / "New comment" label.
  unread: boolean;
  // Round 47 — true only for the automatic Sunday-night "THE NEW WEEK IS
  // LIVE" post (release_scheduled_weeks_if_due(), migration_031.sql). Gates
  // the per-line `|wod:YYYY-MM-DD` / `|cow` link-parsing in PostCard/
  // PostDetailModal so an ordinary member's own post text (which could in
  // principle contain a literal "|") is never run through that parser.
  isWeeklyRelease: boolean;
  // EDIT EVERYTHING ROUND, item 3 — see Comment.edited above.
  edited?: boolean;
  // Which workout a logged result is for, see isPostForWorkout in
  // workoutWeek.ts.
  workoutKey: string | null;
};

// Was ['🤙', '🔥', '💪', '❤️'] (and before that ['👍', '🔥', '💪', '❤️']) —
// heart now leads since it's the one that used to live as its own separate
// "like" button; migration_014.sql converts every stored 🤙 row (the old
// like button's emoji) to ❤️ so no like is lost. Nothing else about the
// reaction mechanism changed; this is purely order + which emoji strings
// are valid. The feed card's old dedicated heart "like" button is gone
// (see PostCard / PostDetailModal) — the ❤️ pill in this same row is now
// the only way to like a post, exactly like every other reaction. 😂 added
// at the end (round after GIF support) — both the cheers (group chat) and
// reactions (Community) tables store the emoji character itself in a plain
// text column with no check constraint on which characters are allowed, so
// adding a fifth value here is the entire change; nothing in the database
// needed to move.
export const REACTION_EMOJIS = ['❤️', '🤙', '🔥', '💪', '😂'] as const;

type CommunityContextValue = {
  loading: boolean;
  error: string | null;
  posts: Post[];
  // `author` is accepted for compatibility with existing call sites, but
  // ignored — the real author is always the signed-in member (author_id =
  // auth.uid(), enforced by RLS), never whatever string is passed in.
  addTextPost: (author: string, title: string, text: string, category?: string, media?: ViewableMedia | null, mentionedIds?: string[]) => Promise<boolean>;
  addWodResultPost: (author: string, title: string, meta: WodPostMeta, media?: ViewableMedia | null, isPb?: boolean) => Promise<void>;
  updateTextPost: (postId: string, title: string, text: string, media?: ViewableMedia | null) => Promise<void>;
  // EDIT EVERYTHING ROUND, item 3 — a logged-workout-result post's own
  // editable fields: its title and notes (the free text a member typed),
  // never the structured resultsLine, which is a snapshot of the real
  // completion row, not something retyped here. Same media-upload handling
  // as updateTextPost.
  // A saved workout was changed: the member's own post about it, if there is
  // one, gets the same change. Throws if the post could not be updated.
  updateWodPostFor: (
    attempt: AttemptPostRef,
    change: { title?: string; notes?: string; media?: ViewableMedia | null }
  ) => Promise<void>;
  updateWodPostNotes: (postId: string, title: string, notes: string, media?: ViewableMedia | null) => Promise<void>;
  // Immediate, local-only removal + the shared undo bar — the real DELETE
  // only runs if the bar's own window expires with no undo (see
  // undoToast.ts). Never a confirm-before-delete popup.
  deletePost: (postId: string) => void;
  // Toggles the given reaction off if this viewer already placed it, on
  // otherwise — the ❤️ pill is this feed's "like," using the exact same
  // call as every other emoji.
  // Resolves once the feed shows the change.
  addReaction: (postId: string, emoji: string) => Promise<void>;
  // CHECKPOINT 8 TUNE UP 8, item 9 — parentCommentId, when set, is always
  // the real top-level ancestor's id (the comment this reply attaches
  // under), never a second reply's id. PostDetailModal flattens a
  // reply-to-a-reply to its own top-level ancestor before calling this;
  // the database's own flatten_comment_reply_depth() trigger enforces the
  // identical rule server-side too, as defense in depth.
  // The comment shows at once, before the server has it. Resolves to false,
  // with the comment taken back off the screen, if the server refused it.
  addComment: (postId: string, author: { name: string; avatarUrl: string | null }, text: string, gifUrl?: string, parentCommentId?: string, mentionedIds?: string[]) => Promise<boolean>;
  updateComment: (postId: string, commentId: string, text: string) => void;
  // Same immediate-removal + shared undo bar shape as deletePost above.
  deleteComment: (postId: string, commentId: string) => void;
  // Same toggle-on/toggle-off mechanism as addReaction, scoped to one
  // comment (migration_018.sql's community_comment_reactions) — replaces
  // the old single-heart like, which was decorative only and never had a
  // working tap handler.
  addCommentReaction: (postId: string, commentId: string, emoji: string) => Promise<void>;
  // Resolves true if the pin/unpin actually went through — false if the
  // database rejected it (pin limit reached, or not actually an admin).
  togglePin: (postId: string) => Promise<boolean>;
  markRead: (postId: string) => void;
  // Round 69: the existing internal refetch(), already called after every
  // write below — exposed on the public API so Community's own
  // pull-to-refresh gesture can trigger a real refresh through this same
  // mechanism rather than a second, parallel fetch.
  refetch: () => PromiseLike<void>;
};

const CommunityContext = createContext<CommunityContextValue | undefined>(undefined);

// SPEED ROUND: everything a post card can DO, on its own, with an identity
// that never changes. A card that only needs these is not drawn again every
// time any post anywhere changes.
export type CommunityActions = Pick<
  CommunityContextValue,
  'addReaction' | 'togglePin' | 'deletePost' | 'markRead' | 'refetch'
>;
const CommunityActionsContext = createContext<CommunityActions | undefined>(undefined);

// CHECKPOINT 8 TUNE UP 8, item 10 — avatar_url added so every viewer gets
// the real author's own photo from the database directly, never a
// per-viewer "is this my own post/comment" guess (see PostDetailModal's
// old `uri={post.author === displayName ? photoUri : undefined}` pattern,
// which only ever worked for the signed-in member's own content).
type AuthorProfile = { display_name: string; avatar_url: string | null; is_admin?: boolean };
type ProfileRef = AuthorProfile | AuthorProfile[] | null;

function nameOf(ref: ProfileRef): string {
  const profile = Array.isArray(ref) ? ref[0] : ref;
  return profile?.display_name?.trim() || 'Member';
}

function avatarUrlOf(ref: ProfileRef): string | null {
  const profile = Array.isArray(ref) ? ref[0] : ref;
  return profile?.avatar_url ?? null;
}

type ReactionRow = { emoji: string; author_id: string; created_at?: string; profiles?: ProfileRef };

type CommentRow = {
  id: string;
  body: string;
  created_at: string;
  author_id: string;
  media_url: string | null;
  // EDIT EVERYTHING ROUND, migration_050 — null until the first edit, then
  // set and never cleared again.
  edited_at: string | null;
  // CHECKPOINT 8 TUNE UP 8, item 9 — already existed in the schema from
  // day one (never added by a migration); never read into Comment until
  // now. Null for a top-level comment, set to the real top-level
  // ancestor's id for a reply.
  parent_comment_id: string | null;
  profiles: ProfileRef;
  community_comment_reactions: ReactionRow[];
  // Only on this device: shown before the server has answered.
  pending?: boolean;
};

// Shared by posts and comments (same shape: a row with an emoji + who
// placed it) — tallies per-emoji counts and which of them this viewer
// placed themselves.
function reactionsOf(rows: ReactionRow[], userId: string | undefined): Pick<Post, 'reactions' | 'myReactions' | 'reactors'> {
  const reactions: Record<string, number> = {};
  for (const emoji of REACTION_EMOJIS) reactions[emoji] = 0;
  const myReactions: string[] = [];
  for (const r of rows) {
    reactions[r.emoji] = (reactions[r.emoji] ?? 0) + 1;
    if (r.author_id === userId) myReactions.push(r.emoji);
  }
  const reactors = [...rows]
    .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))
    .map((r) => ({ id: r.author_id, name: nameOf(r.profiles ?? null), emoji: r.emoji }));
  return { reactions, myReactions, reactors };
}

type PostRow = {
  id: string;
  title: string;
  body: string;
  category: string;
  kind: 'text' | 'wod';
  media_url: string | null;
  media_type: ViewableMedia['type'] | null;
  workout_title: string | null;
  workout_notes: string | null;
  workout_results_line: string | null;
  is_pb: boolean;
  linked_workout_day_key?: string | null;
  pinned: boolean;
  is_weekly_release: boolean;
  created_at: string;
  // EDIT EVERYTHING ROUND, migration_050 — see CommentRow's own comment.
  edited_at: string | null;
  author_id: string;
  profiles: ProfileRef;
  community_comments: CommentRow[];
  community_reactions: ReactionRow[];
};

// CHECKPOINT 8 TUNE UP 8, item 10 — avatar_url added to both the
// post-author and comment-author profile embeds (was display_name alone),
// and parent_comment_id added to the comments embed (item 9) — the one
// shared select string every read in this file goes through, so both
// fixes land everywhere a post or comment renders at once.
// Names come with the feed itself. Photos do not: only the sheet of who
// reacted shows them, and it has the shared member list (memberDirectory.ts).
const REACTION_SELECT = 'emoji, author_id, created_at, profiles(display_name)';
const COMMENT_SELECT =
  `id, body, created_at, author_id, media_url, edited_at, parent_comment_id, profiles(display_name, avatar_url), community_comment_reactions(${REACTION_SELECT})`;
const POST_SELECT =
  `id, title, body, category, kind, media_url, media_type, workout_title, workout_notes, workout_results_line, is_pb, pinned, is_weekly_release, linked_workout_day_key, created_at, edited_at, author_id, profiles(display_name, avatar_url, is_admin), community_comments(${COMMENT_SELECT}), community_reactions(${REACTION_SELECT})`;

function relativeTimeLabel(ms: number): string {
  const diffMs = Date.now() - ms;
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function rowToPost(row: PostRow, userId: string | undefined, lastViewedAt: Record<string, number>): Post {
  const { reactions, myReactions, reactors } = reactionsOf(row.community_reactions, userId);

  const comments: Comment[] = [...row.community_comments]
    .sort((a, b) => Number(!!a.pending) - Number(!!b.pending) || new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
    .map((c) => {
      const commentReactions = reactionsOf(c.community_comment_reactions, userId);
      return {
        id: c.id,
        author: nameOf(c.profiles),
        authorId: c.author_id,
        authorAvatarUrl: avatarUrlOf(c.profiles),
        text: c.body,
        timeLabel: relativeTimeLabel(new Date(c.created_at).getTime()),
        reactions: commentReactions.reactions,
        myReactions: commentReactions.myReactions,
        reactors: commentReactions.reactors,
        mediaUrl: c.media_url ?? null,
        edited: !!c.edited_at,
        parentCommentId: c.parent_comment_id ?? null,
        pending: c.pending,
      };
    });

  const createdAt = new Date(row.created_at).getTime();
  const latestActivity = comments.length > 0 ? Math.max(createdAt, new Date(row.community_comments[row.community_comments.length - 1].created_at).getTime()) : createdAt;

  return {
    id: row.id,
    author: nameOf(row.profiles),
    authorId: row.author_id,
    authorAvatarUrl: avatarUrlOf(row.profiles),
    authorIsAdmin: !!(Array.isArray(row.profiles) ? row.profiles[0] : row.profiles)?.is_admin,
    timeLabel: relativeTimeLabel(createdAt),
    createdAt,
    title: row.title,
    text: row.body,
    category: row.category,
    media: row.media_url ? { uri: row.media_url, type: row.media_type ?? 'image' } : null,
    reactions,
    myReactions,
    reactors,
    comments,
    pinned: row.pinned,
    kind: row.kind,
    workoutKey: row.linked_workout_day_key ?? null,
    meta:
      row.kind === 'wod'
        ? {
            workoutTitle: row.workout_title ?? row.title,
            dateLabel: '',
            notes: row.workout_notes ?? '',
            resultsLine: row.workout_results_line ?? undefined,
            isPb: row.is_pb,
          }
        : undefined,
    unread: latestActivity > (lastViewedAt[row.id] ?? 0),
    isWeeklyRelease: !!row.is_weekly_release,
    edited: !!row.edited_at,
  };
}

// Every member reads the same feed from the `community_posts` /
// `community_comments` / `community_reactions` tables — see
// supabase/setup.sql for the schema and the RLS/trigger rules (max 3
// pinned, pin/moderate-any is admin only) enforced in the database itself,
// not just here in the UI.
// SPEED ROUND: the same post stays the same object until something about it
// really changes, so opening one post, reacting to it or reloading the feed
// draws one card again instead of every card. The "5m ago" labels are worked
// out again once a minute.
type CachedPost = { post: Post; userId: string | undefined; viewedAt: number; minute: number };

function cachedPost(
  cache: WeakMap<PostRow, CachedPost>,
  row: PostRow,
  userId: string | undefined,
  lastViewedAt: Record<string, number>
): Post {
  const viewedAt = lastViewedAt[row.id] ?? 0;
  const minute = Math.floor(Date.now() / 60000);
  const hit = cache.get(row);
  if (hit && hit.userId === userId && hit.viewedAt === viewedAt && hit.minute === minute) return hit.post;
  const fresh = rowToPost(row, userId, lastViewedAt);
  const post = hit && JSON.stringify(hit.post) === JSON.stringify(fresh) ? hit.post : fresh;
  cache.set(row, { post, userId, viewedAt, minute });
  return post;
}

// A comment still on its way to the server stays on screen when anything
// reloads in the meantime.
function keepPending(before: CommentRow[], after: CommentRow[]): CommentRow[] {
  const waiting = before.filter((c) => c.pending && !after.some((a) => a.id === c.id));
  return waiting.length > 0 ? [...after, ...waiting] : after;
}

function keepUnchanged(before: PostRow[], after: PostRow[]): PostRow[] {
  const byId = new Map(before.map((row) => [row.id, row]));
  return after.map((fresh) => {
    const old = byId.get(fresh.id);
    const row = old ? { ...fresh, community_comments: keepPending(old.community_comments, fresh.community_comments) } : fresh;
    return old && JSON.stringify(old) === JSON.stringify(row) ? old : row;
  });
}

export function CommunityProvider({ children }: { children: React.ReactNode }) {
  const { user, authReady } = useAuth();
  const [rows, setRows] = useState<PostRow[]>([]);
  const [lastViewedAt, setLastViewedAt] = useState<Record<string, number>>(() => loadJSON(LAST_VIEWED_STORAGE_KEY, {}));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = () => {
    if (!user) return Promise.resolve();
    return supabase
      .from('community_posts')
      .select(POST_SELECT)
      .order('created_at', { ascending: false })
      .then(({ data, error: fetchError }) => {
        if (fetchError) {
          setError(isBackendUnavailableError(fetchError) ? "Can't load the community feed right now." : fetchError.message);
          return;
        }
        setError(null);
        setRows((prev) => keepUnchanged(prev, (data as unknown as PostRow[]) ?? []));
      });
  };

  useEffect(() => {
    if (!authReady || !user) {
      if (authReady) setLoading(false);
      return;
    }
    setLoading(true);
    refetch().then(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user]);

  useEffect(() => {
    saveJSON(LAST_VIEWED_STORAGE_KEY, lastViewedAt);
  }, [lastViewedAt]);

  const postCache = useRef(new WeakMap<PostRow, CachedPost>());

  const value = useMemo<CommunityContextValue>(() => {
    const posts = [...rows]
      .map((row) => cachedPost(postCache.current, row, user?.id, lastViewedAt))
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.createdAt - a.createdAt;
      });

    type NewPostFields = {
      title: string;
      body: string;
      category: string;
      kind: 'text' | 'wod';
      media_url?: string | null;
      media_type?: ViewableMedia['type'] | null;
      workout_title?: string | null;
      workout_notes?: string | null;
      workout_results_line?: string | null;
      is_pb?: boolean;
    };

    // TUNE UP 14, item 6 -- the exact members the author picked. Left out
    // entirely when nobody was, so the server's own by-hand name matching
    // (migration_062) still applies, and only ever sent on an insert: an
    // edit never notifies anyone.
    const mentionField = (ids?: string[]) => (ids && ids.length > 0 ? { mentioned_user_ids: ids } : {});

    const insertPost = async (fields: NewPostFields, mentionedIds?: string[]): Promise<boolean> => {
      if (!user) return false;
      const { error: insertError } = await supabase.from('community_posts').insert({ author_id: user.id, ...fields, ...mentionField(mentionedIds) });
      refetch();
      return !insertError;
    };

    // The post one saved workout already has, asked of the database so a feed
    // that is still loading can never lead to a second post.
    const findWodPost = async (attempt: AttemptPostRef): Promise<string | undefined> => {
      const { data, error: findError } = await supabase
        .from('community_posts')
        .select('id, title, workout_title, linked_workout_day_key, created_at')
        .eq('author_id', user!.id)
        .eq('kind', 'wod')
        .order('created_at', { ascending: false });
      if (findError) throw findError;
      const own = (data ?? []).map((p) => ({
        id: p.id as string,
        key: p.linked_workout_day_key as string | null,
        title: p.title as string,
        workoutTitle: (p.workout_title ?? p.title) as string,
        createdAt: new Date(p.created_at).getTime(),
      }));
      return findAttemptPost(own, attempt)?.id;
    };

    // One saved workout has one post: found, it is updated in place (same id,
    // reactions, comments and place in the feed); otherwise it is added.
    // Throws if either the lookup or the write fails, so nothing is added on
    // a guess and nothing says POSTED that is not.
    const upsertWodPost = async (fields: NewPostFields, attempt: AttemptPostRef, mentionedIds?: string[]) => {
      if (!user) return;
      const existing = await findWodPost(attempt);
      const { error: writeError } = existing
        ? await supabase
            .from('community_posts')
            .update({ ...fields, linked_workout_day_key: attempt.key, edited_at: new Date().toISOString() })
            .eq('id', existing)
        : await supabase
            .from('community_posts')
            .insert({ author_id: user.id, linked_workout_day_key: attempt.key, ...fields, ...mentionField(mentionedIds) });
      if (writeError) throw writeError;
      refetch();
    };

    // Shared by every write path below -- uploads a locally-picked (blob:)
    // attachment to real Storage first, and tells the member plainly if
    // that upload itself fails (a real new failure mode this round
    // introduces, distinct from the write afterward) rather than silently
    // posting with no media or leaving them guessing why POST never
    // completed.
    const resolveMedia = async (media: ViewableMedia | null | undefined): Promise<ViewableMedia | null> => {
      if (!media || !user) return media ?? null;
      try {
        return await uploadMedia(user.id, media);
      } catch (uploadError) {
        showAlert('Photo Didn’t Upload', "Your post's photo or video couldn't be uploaded. Try again.");
        throw uploadError;
      }
    };

    return {
      loading,
      error,
      posts,
      addTextPost: async (_author, title, text, category = 'General', media = null, mentionedIds) => {
        const resolved = await resolveMedia(media);
        return insertPost({
          title: title.trim() || text.trim().slice(0, 60),
          body: text,
          category,
          kind: 'text',
          media_url: resolved?.uri ?? null,
          media_type: resolved?.type ?? null,
        }, mentionedIds);
      },
      addWodResultPost: async (_author, title, meta, media = null, isPb = false) => {
        const resolved = await resolveMedia(media);
        await upsertWodPost(
          {
            title: title.trim() || meta.workoutTitle,
            body: '',
            category: 'Workout',
            kind: 'wod',
            media_url: resolved?.uri ?? null,
            media_type: resolved?.type ?? null,
            workout_title: meta.workoutTitle,
            workout_notes: meta.notes,
            workout_results_line: meta.resultsLine ?? null,
            is_pb: isPb,
          },
          meta.attempt,
          meta.mentionedIds
        );
      },
      updateTextPost: async (postId, title, text, media) => {
        if (!user) return;
        const patch: Record<string, unknown> = {
          title: title.trim() || text.trim().slice(0, 60),
          body: text,
          edited_at: new Date().toISOString(),
        };
        if (media !== undefined) {
          const resolved = await resolveMedia(media);
          patch.media_url = resolved?.uri ?? null;
          patch.media_type = resolved?.type ?? null;
        }
        await supabase.from('community_posts').update(patch).eq('id', postId);
        refetch();
      },
      updateWodPostFor: async (attempt, change) => {
        if (!user) return;
        const id = await findWodPost(attempt);
        if (!id) return;
        const patch: Partial<PostRow> = {
          edited_at: new Date().toISOString(),
          ...(change.title !== undefined && { title: change.title }),
          ...(change.notes !== undefined && { workout_notes: change.notes }),
          ...(change.media !== undefined && { media_url: change.media?.uri ?? null, media_type: change.media?.type ?? null }),
        };
        const { error: updateError } = await supabase.from('community_posts').update(patch).eq('id', id);
        if (updateError) throw updateError;
        setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
      },
      updateWodPostNotes: async (postId, title, notes, media) => {
        if (!user) return;
        const patch: Record<string, unknown> = {
          title: title.trim() || notes.trim().slice(0, 60),
          workout_title: title.trim(),
          workout_notes: notes,
          edited_at: new Date().toISOString(),
        };
        if (media !== undefined) {
          const resolved = await resolveMedia(media);
          patch.media_url = resolved?.uri ?? null;
          patch.media_type = resolved?.type ?? null;
        }
        await supabase.from('community_posts').update(patch).eq('id', postId);
        refetch();
      },
      // EDIT EVERYTHING ROUND, item 4 — removed from `rows` right away, with
      // the shared undo bar as the only safety net: the real DELETE only
      // runs once the bar's own window expires with no undo (showUndoToast,
      // the identical pattern ChallengeContext's own deleteEntry already
      // uses). Restoring on undo just drops the row back in — refetch()
      // would also work, but this is instant and never races a slow network
      // round trip against the bar's own 6-second window.
      deletePost: (postId) => {
        const removed = rows.find((r) => r.id === postId);
        if (!removed) return;
        setRows((prev) => prev.filter((r) => r.id !== postId));
        showUndoToast(
          'Post deleted.',
          () => setRows((prev) => (prev.some((r) => r.id === postId) ? prev : [...prev, removed])),
          async () => {
            await supabase.from('community_posts').delete().eq('id', postId);
          }
        );
      },
      // Tapping a reaction pill toggles it off if this viewer already
      // placed it — same mechanism as group chat's toggleReaction (see
      // useGroupChat.ts). The heart ❤️ is just REACTION_EMOJIS[0]; there's
      // no separate like button or like-specific code path anymore.
      addReaction: async (postId, emoji) => {
        if (!user) return;
        const row = rows.find((r) => r.id === postId);
        const alreadyReacted = row?.community_reactions.some((r) => r.emoji === emoji && r.author_id === user.id);
        if (alreadyReacted) {
          await supabase.from('community_reactions').delete().eq('post_id', postId).eq('author_id', user.id).eq('emoji', emoji);
        } else {
          await supabase.from('community_reactions').insert({ post_id: postId, author_id: user.id, emoji });
        }
        await refetch();
      },
      addComment: async (postId, author, text, gifUrl, parentCommentId, mentionedIds) => {
        if (!user) return false;
        const comments = rows.find((r) => r.id === postId)?.community_comments ?? [];
        const setComments = (change: (prev: CommentRow[]) => CommentRow[]) =>
          setRows((prev) => prev.map((r) => (r.id === postId ? { ...r, community_comments: change(r.community_comments) } : r)));
        // The id is made here, so the row on screen is the same one before
        // and after the server confirms it.
        const row = {
          id: newAttemptId(),
          body: text,
          author_id: user.id,
          media_url: gifUrl ?? null,
          // CHECKPOINT 8 TUNE UP 8, item 9: one level deep. The database's own
          // flatten_comment_reply_depth() trigger does the same.
          parent_comment_id: comments.find((c) => c.id === parentCommentId)?.parent_comment_id ?? parentCommentId ?? null,
        };
        setComments((prev) => [
          ...prev,
          {
            ...row,
            created_at: new Date().toISOString(),
            edited_at: null,
            profiles: { display_name: author.name, avatar_url: author.avatarUrl },
            community_comment_reactions: [],
            pending: true,
          },
        ]);
        const { error: insertError } = await supabase
          .from('community_comments')
          .insert({ ...row, post_id: postId, media_type: gifUrl ? 'gif' : null, ...mentionField(mentionedIds) });
        if (insertError) {
          setComments((prev) => prev.filter((c) => c.id !== row.id));
          return false;
        }
        // Only this post's comments, never the whole feed.
        supabase
          .from('community_comments')
          .select(COMMENT_SELECT)
          .eq('post_id', postId)
          .then(({ data }) => {
            const fresh = (data ?? []) as unknown as CommentRow[];
            setComments((prev) =>
              fresh.some((c) => c.id === row.id)
                ? keepPending(prev, fresh)
                : prev.map((c) => (c.id === row.id ? { ...c, pending: undefined } : c))
            );
          });
        return true;
      },
      updateComment: async (postId, commentId, text) => {
        await supabase.from('community_comments').update({ body: text, edited_at: new Date().toISOString() }).eq('id', commentId);
        refetch();
      },
      // Same toggle shape as addReaction above, just scoped to one comment
      // (community_comment_reactions, migration_018.sql) instead of a
      // post. No live Realtime push here either -- same refetch-after-
      // write behavior every other Community write already uses.
      addCommentReaction: async (postId, commentId, emoji) => {
        if (!user) return;
        const post = rows.find((r) => r.id === postId);
        const comment = post?.community_comments.find((c) => c.id === commentId);
        const alreadyReacted = comment?.community_comment_reactions.some((r) => r.emoji === emoji && r.author_id === user.id);
        if (alreadyReacted) {
          await supabase.from('community_comment_reactions').delete().eq('comment_id', commentId).eq('author_id', user.id).eq('emoji', emoji);
        } else {
          await supabase.from('community_comment_reactions').insert({ comment_id: commentId, author_id: user.id, emoji });
        }
        await refetch();
      },
      // EDIT EVERYTHING ROUND, item 4 — same immediate-removal + shared undo
      // bar shape as deletePost above, just reaching one level deeper into
      // the nested community_comments array a comment actually lives in.
      deleteComment: (postId, commentId) => {
        const post = rows.find((r) => r.id === postId);
        const removed = post?.community_comments.find((c) => c.id === commentId);
        if (!post || !removed) return;
        setRows((prev) =>
          prev.map((r) => (r.id === postId ? { ...r, community_comments: r.community_comments.filter((c) => c.id !== commentId) } : r))
        );
        showUndoToast(
          'Comment deleted.',
          () =>
            setRows((prev) =>
              prev.map((r) =>
                r.id === postId && !r.community_comments.some((c) => c.id === commentId)
                  ? { ...r, community_comments: [...r.community_comments, removed] }
                  : r
              )
            ),
          async () => {
            await supabase.from('community_comments').delete().eq('id', commentId);
          }
        );
      },
      togglePin: async (postId) => {
        const row = rows.find((r) => r.id === postId);
        if (!row) return false;
        const { error: pinError } = await supabase
          .from('community_posts')
          .update({ pinned: !row.pinned })
          .eq('id', postId);
        if (pinError) return false;
        refetch();
        return true;
      },
      markRead: (postId) => {
        setLastViewedAt((prev) => ({ ...prev, [postId]: Date.now() }));
      },
      refetch,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, lastViewedAt, loading, error, user]);

  const latest = useRef(value);
  latest.current = value;
  const actions = useRef<CommunityActions>({
    addReaction: (...args) => latest.current.addReaction(...args),
    togglePin: (...args) => latest.current.togglePin(...args),
    deletePost: (...args) => latest.current.deletePost(...args),
    markRead: (...args) => latest.current.markRead(...args),
    refetch: () => latest.current.refetch(),
  }).current;

  return (
    <CommunityActionsContext.Provider value={actions}>
      <CommunityContext.Provider value={value}>{children}</CommunityContext.Provider>
    </CommunityActionsContext.Provider>
  );
}

export function useCommunityActions() {
  const ctx = useContext(CommunityActionsContext);
  if (!ctx) {
    throw new Error('useCommunityActions must be used within a CommunityProvider');
  }
  return ctx;
}

export function useCommunity() {
  const ctx = useContext(CommunityContext);
  if (!ctx) {
    throw new Error('useCommunity must be used within a CommunityProvider');
  }
  return ctx;
}

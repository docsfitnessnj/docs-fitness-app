import { useEffect, useState } from 'react';

// Mirrors movementVaultModal.ts / deckCardModal.ts's module-level-ref
// pattern -- lets a search result open a specific community post's detail
// view from App.tsx, regardless of which tab is active, without needing
// the Community tab itself to be mounted. CommunityScreen.tsx keeps its own
// local `detailPostId` state for posts opened from the feed directly;
// this is the separate "open from anywhere else" entry point.
let openRef: ((postId: string, commentId?: string) => void) | null = null;

export function openPostDetail(postId: string, commentId?: string) {
  openRef?.(postId, commentId);
}

// Closes every open post, including the one Community's own feed opened, so
// a tapped notification's screen is never left hidden behind it.
const closeRefs = new Set<() => void>();

export function closePostDetails() {
  closeRefs.forEach((close) => close());
}

export function useClosePostDetail(close: () => void) {
  useEffect(() => {
    closeRefs.add(close);
    return () => {
      closeRefs.delete(close);
    };
    // Callers only ever pass a state setter reset, so the first one is good
    // for the component's whole life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

export function usePostDetailModalState() {
  const [postId, setPostId] = useState<string | null>(null);
  const [scrollToCommentId, setScrollToCommentId] = useState<string | undefined>(undefined);

  // CHECKPOINT 8 TUNE UP 8, item 8 -- assigned directly during render, not
  // inside a useEffect. A cold-load push notification's own deep link is
  // consumed from NavigationContainer's onReady callback, which (as a
  // descendant component's own internal effect) always fires before
  // MainApp's own effects commit, per React's "children's effects fire
  // before their parent's" rule -- the exact same ordering class Round
  // 63's AlertHost fix already documented, just between a parent and its
  // own child here rather than two siblings, so reordering JSX (that
  // round's own fix) can't help: a child's effect always beats its
  // ancestor's, regardless of declaration order. A useEffect-gated
  // registration here would still read null the very first time
  // openPostDetail is called from onReady. setPostId/setScrollToCommentId
  // are stable across renders (React's own state-setter guarantee), so
  // reassigning this on every render is harmless and always correct by
  // the time any effect anywhere could possibly call it.
  openRef = (id, commentId) => {
    setScrollToCommentId(commentId);
    setPostId(id);
  };

  useClosePostDetail(() => setPostId(null));

  useEffect(() => {
    return () => {
      openRef = null;
    };
  }, []);

  return [postId, setPostId, scrollToCommentId] as const;
}

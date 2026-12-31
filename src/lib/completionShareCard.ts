import { useEffect, useState } from 'react';
import type { Post } from '../context/CommunityContext';
import type { BadgeId } from '../data/badges';
import { DeckCardData } from '../data/deckCards';

// Round 33: THE COMPLETION SHARE CARD. Mirrors deckCardModal.ts's
// module-level-ref pattern so any of the four completion call sites
// (marking a Doc's WOD complete, marking a deck card complete, saving or
// posting logged results, posting a COW score) can open this from
// anywhere -- DocsWodsScreen, DayPanel, LogResultsModal, DeckScreen,
// App.tsx's own global DeckCardDetailModal singleton, DocsCowsScreen --
// without prop-drilling. The card itself (App.tsx's one global
// <CompletionShareCardOverlay>) reads the badge/deck counts live via
// context at render time rather than taking them as payload fields, so it
// always reflects the just-applied optimistic completion, never a number
// computed a tick too early.
// CHECKPOINT 7 TUNE UP 1, item 4: `dayKey` is optional, not required, since
// it only exists for a real wod_completions row (the trigger sites already
// have it in scope regardless -- DayPanel.tsx/WeekDayDetail.tsx's own
// `dayKey` local, the exact same string wod_completions stores as its own
// primary key) -- it is the one fixed, DB-free identifier that lets the
// card's own colorway stay the same color every time this same completion
// is opened again later, instead of a fresh random pick per open.
export type ShareCardSource =
  | { kind: 'wod'; title: string; date: Date; dayKey?: string }
  | { kind: 'logged'; title: string; date: Date }
  | { kind: 'cow'; title: string; date: Date }
  | { kind: 'deck'; card: DeckCardData; date: Date }
  // Share, on a member's own workout post. See postShareCard.ts.
  | { kind: 'post'; post: Post }
  // SHARE on a badge celebration, or on an earned badge in the Trophy Case.
  // cowChampCount is only passed from the Trophy Case.
  | { kind: 'badge'; badgeId: BadgeId; memberName: string; legacyMilestone: number; cowChampCount?: number; date: Date };

let openRef: ((source: ShareCardSource) => void) | null = null;

export function openCompletionShareCard(source: ShareCardSource) {
  openRef?.(source);
}

let open = false;
export const isCompletionShareCardOpen = () => open;

export function useCompletionShareCardState() {
  const [source, setSource] = useState<ShareCardSource | null>(null);
  open = source !== null;

  useEffect(() => {
    openRef = (next) => setSource(next);
    return () => {
      openRef = null;
    };
  }, []);

  return [source, setSource] as const;
}

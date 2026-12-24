import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from './AuthContext';
import { Attempt, rowToAttempt } from './WorkoutLogContext';
import { DECK_CARDS } from '../data/deckCards';
import { loadJSON, saveJSON } from '../lib/storage';
import { describeChatFailure, supabase } from '../lib/supabaseClient';
import { getDraft, LogDraft } from '../lib/logDrafts';
import { useAttempts } from '../lib/useAttempts';

const UPSELL_STORAGE_KEY = 'docsfitness.deckUpsell.v1';
// No longer this context's own source of truth — the browse grid order now
// lives in `deck_browse_order` (migration_020), keyed to the account like
// completedAt below, not this device. The key is still exported so
// localImport.ts can do a one-time rescue of whatever was sitting here from
// before this round into the database on first sign-in.
export const DECK_SHUFFLE_ORDER_RESCUE_KEY = 'docsfitness.deckShuffleOrder.v1';
const UPSELL_MIN_INTERVAL_MS = 30 * 24 * 60 * 60 * 1000;

function shuffle<T>(items: T[]): T[] {
  const shuffled = [...items];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

function shuffledCardIds(): string[] {
  return shuffle(DECK_CARDS.map((c) => c.id));
}

function isValidOrder(order: string[]): boolean {
  const knownIds = new Set(DECK_CARDS.map((c) => c.id));
  return order.length === DECK_CARDS.length && order.every((id) => knownIds.has(id));
}

// Reshuffles only the positions held by not-yet-complete cards — a completed
// card keeps the grid slot it was in the moment it got marked complete,
// forever, while the face-down cards around it keep moving.
function reshuffleUncompletedPositions(order: string[], completed: Record<string, boolean>): string[] {
  const shuffledIncomplete = shuffle(order.filter((id) => !completed[id]));
  let cursor = 0;
  return order.map((id) => (completed[id] ? id : shuffledIncomplete[cursor++]));
}

type DeckProgressContextValue = {
  loading: boolean;
  error: string | null;
  isComplete: (id: string) => boolean;
  // MARK COMPLETE. Returns true when it recorded a new attempt. It never
  // removes one: that only happens from My Completed Workouts.
  markComplete: (id: string) => boolean;
  completedCount: number;
  totalCount: number;
  pickRandomUncompleted: () => string | null;
  // Browse-mode card order/positions. Completed cards are frozen in place;
  // only the not-yet-complete slots move on reshuffle. Keyed to the
  // account (deck_browse_order, migration_020) — the same grid layout shows
  // up on every device a member signs into, not just whichever one last
  // reshuffled it.
  browseOrder: string[];
  reshuffleBrowseOrder: () => void;
  // Every attempt at every card, newest first. `key` is the card's id.
  attempts: Attempt[];
  saveAttempt: (cardId: string, log: LogDraft) => Promise<Attempt>;
  updateAttempt: (id: string, log: LogDraft, markEdited: boolean) => Promise<Attempt>;
  deleteAttempt: (id: string) => void;
  // "Complete your first card, then at most once a month" upsell for the physical deck.
  shouldOfferUpsell: boolean;
  recordUpsellShown: () => void;
  // A completion (or browse-order) write that didn't actually land in the
  // database — surfaced so the screen can show a quiet, honest note instead
  // of leaving a card marked complete that silently reverts the next time
  // the member signs in. Rolled back automatically on failure.
  writeError: string | null;
  clearWriteError: () => void;
};

const DeckProgressContext = createContext<DeckProgressContextValue | undefined>(undefined);

export function DeckProgressProvider({ children }: { children: React.ReactNode }) {
  const { authReady } = useAuth();
  const { user, attempts: rows, loading, error, writeError, setWriteError, create, update, remove } = useAttempts('deck', {
    load: "Can't load your Deck progress right now.",
    save: "Couldn't save that. Check your connection and try again.",
    remove: "Couldn't delete that card. Check your connection and try again.",
    deleted: 'Deck card completion deleted.',
  });
  const [lastUpsellShownAt, setLastUpsellShownAt] = useState<number | null>(() =>
    loadJSON<number | null>(UPSELL_STORAGE_KEY, null)
  );
  // Always has something to render immediately (no empty-grid flash while
  // the account's real order loads) — replaced by the account's own order
  // the moment the fetch below resolves, and persisted to the database from
  // then on rather than back to localStorage.
  const [browseOrder, setBrowseOrder] = useState<string[]>(() => shuffledCardIds());

  useEffect(() => {
    if (!authReady || !user) return;
    let cancelled = false;
    supabase.from('deck_browse_order').select('card_order').eq('user_id', user.id).maybeSingle().then(({ data, error: orderError }) => {
      if (cancelled || orderError) return;
      const storedOrder = (data as { card_order: string[] } | null)?.card_order ?? null;
      if (storedOrder && isValidOrder(storedOrder)) {
        setBrowseOrder(storedOrder);
        return;
      }
      // First time this account has ever had a browse order (or localImport
      // hasn't run yet): this device's freshly generated order becomes the
      // account's order from now on.
      const fresh = shuffledCardIds();
      setBrowseOrder(fresh);
      supabase.from('deck_browse_order').upsert({ user_id: user.id, card_order: fresh }, { onConflict: 'user_id' });
    });
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  useEffect(() => {
    saveJSON(UPSELL_STORAGE_KEY, lastUpsellShownAt);
  }, [lastUpsellShownAt]);

  const value = useMemo<DeckProgressContextValue>(() => {
    const completed: Record<string, boolean> = {};
    for (const row of rows) completed[row.key] = true;
    const completedCount = DECK_CARDS.filter((c) => completed[c.id]).length;
    const shouldOfferUpsell =
      completedCount >= 1 &&
      (lastUpsellShownAt === null || Date.now() - lastUpsellShownAt >= UPSELL_MIN_INTERVAL_MS);
    return {
      loading,
      error,
      isComplete: (id) => !!completed[id],
      markComplete: (id) => {
        if (!user || completed[id]) return false;
        create(id, getDraft('deck', id) ?? { notes: '', media: null }).catch((e: Error) => setWriteError(e.message));
        return true;
      },
      attempts: rows.map(rowToAttempt),
      saveAttempt: async (cardId, log) => rowToAttempt(await create(cardId, log)),
      updateAttempt: async (id, log, markEdited) => rowToAttempt(await update(id, log, markEdited)),
      deleteAttempt: remove,
      completedCount,
      totalCount: DECK_CARDS.length,
      browseOrder,
      reshuffleBrowseOrder: () => {
        if (!user) return;
        const previousOrder = browseOrder;
        const nextOrder = reshuffleUncompletedPositions(previousOrder, completed);
        setBrowseOrder(nextOrder);
        supabase
          .from('deck_browse_order')
          .upsert({ user_id: user.id, card_order: nextOrder }, { onConflict: 'user_id' })
          .then(({ error: upsertError }) => {
            if (upsertError) {
              setBrowseOrder(previousOrder);
              setWriteError(describeChatFailure(upsertError, "Couldn't save your new card order. Check your connection and try again."));
            }
          });
      },
      pickRandomUncompleted: () => {
        const pool = DECK_CARDS.filter((c) => !completed[c.id]);
        if (pool.length === 0) return null;
        return pool[Math.floor(Math.random() * pool.length)].id;
      },
      shouldOfferUpsell,
      recordUpsellShown: () => setLastUpsellShownAt(Date.now()),
      writeError,
      clearWriteError: () => setWriteError(null),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, lastUpsellShownAt, browseOrder, loading, error, writeError, user]);

  return <DeckProgressContext.Provider value={value}>{children}</DeckProgressContext.Provider>;
}

export function useDeckProgress() {
  const ctx = useContext(DeckProgressContext);
  if (!ctx) {
    throw new Error('useDeckProgress must be used within a DeckProgressProvider');
  }
  return ctx;
}

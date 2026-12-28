import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from './AuthContext';
import { Attempt, rowToAttempt } from './WorkoutLogContext';
import { DECK_CARDS } from '../data/deckCards';
import { loadJSON, saveJSON } from '../lib/storage';
import { describeChatFailure, supabase } from '../lib/supabaseClient';
import { getDraft, LogDraft } from '../lib/logDrafts';
import { useAttempts } from '../lib/useAttempts';
import { useCollectedCards } from '../lib/cardCollected';
import { openCompletionShareCard } from '../lib/completionShareCard';

const UPSELL_STORAGE_KEY = 'docsfitness.deckUpsell.v1';
// Browse once kept its own shuffled order here. It now always shows the deck
// in the same set order; localImport.ts still copies an old saved one across.
export const DECK_SHUFFLE_ORDER_RESCUE_KEY = 'docsfitness.deckShuffleOrder.v1';
const UPSELL_MIN_INTERVAL_MS = 30 * 24 * 60 * 60 * 1000;

type DeckProgressContextValue = {
  loading: boolean;
  error: string | null;
  isComplete: (id: string) => boolean;
  // MARK COMPLETE. The first time ever for a card it opens CARD COLLECTED,
  // any later time the usual share card. It never removes an attempt: that
  // only happens from My Completed Workouts.
  markComplete: (id: string) => void;
  completedCount: number;
  totalCount: number;
  pickRandomUncompleted: () => string | null;
  // Every attempt at every card, newest first. `key` is the card's id.
  attempts: Attempt[];
  saveAttempt: (cardId: string, log: LogDraft) => Promise<Attempt>;
  updateAttempt: (id: string, log: LogDraft, markEdited: boolean) => Promise<Attempt>;
  deleteAttempt: (id: string) => void;
  // "Complete your first card, then at most once a month" upsell for the physical deck.
  shouldOfferUpsell: boolean;
  recordUpsellShown: () => void;
  // A completion write that didn't actually land in the database — surfaced so the screen can show a quiet, honest note instead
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
  const collected = useCollectedCards(user?.id, rows.map((r) => r.key), loading);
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
        const card = DECK_CARDS.find((c) => c.id === id);
        if (!user || !card || completed[id]) return;
        create(id, getDraft('deck', id) ?? { notes: '', media: null })
          .then(() => collected.remember(id))
          .catch((e: Error) => setWriteError(e.message));
        if (collected.isFirstTime(id)) collected.celebrate(id);
        else openCompletionShareCard({ kind: 'deck', card, date: new Date() });
      },
      attempts: rows.map(rowToAttempt),
      saveAttempt: async (cardId, log) => {
        const saved = await create(cardId, log);
        if (collected.isFirstTime(cardId)) collected.celebrate(cardId);
        collected.remember(cardId);
        return rowToAttempt(saved);
      },
      updateAttempt: async (id, log, markEdited) => rowToAttempt(await update(id, log, markEdited)),
      deleteAttempt: remove,
      completedCount,
      totalCount: DECK_CARDS.length,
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
  }, [rows, lastUpsellShownAt, loading, error, writeError, user]);

  return <DeckProgressContext.Provider value={value}>{children}</DeckProgressContext.Provider>;
}

export function useDeckProgress() {
  const ctx = useContext(DeckProgressContext);
  if (!ctx) {
    throw new Error('useDeckProgress must be used within a DeckProgressProvider');
  }
  return ctx;
}

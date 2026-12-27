import { useCallback, useEffect, useRef, useState } from 'react';
import { loadJSON, saveJSON } from './storage';
import { supabase } from './supabaseClient';

// CARD COLLECTED: shown once per member per Deck card, the first time that
// card is completed. CardCollectedOverlay draws it.

let openRef: ((cardId: string) => void) | null = null;
let open = false;
export const isCardCollectedOpen = () => open;

export function useCardCollectedState() {
  const [cardId, setCardId] = useState<string | null>(null);
  open = cardId !== null;
  useEffect(() => {
    openRef = setCardId;
    return () => {
      openRef = null;
    };
  }, []);
  return [cardId, setCardId] as const;
}

// Which cards have had their moment. Deleting a completion must not bring it
// back, so this is remembered apart from deck_completions: on the device, and
// in badge_celebrations as "card:A-spade", so other devices know too.
const PREFIX = 'card:';
const storageKey = (userId: string) => `docsfitness.cardsCollected.v1:${userId}`;

const sendCollected = (userId: string, cardIds: string[]) =>
  supabase
    .from('badge_celebrations')
    .upsert(
      cardIds.map((id) => ({ user_id: userId, badge_id: PREFIX + id })),
      { onConflict: 'user_id,badge_id', ignoreDuplicates: true }
    )
    .then(() => {});

export function useCollectedCards(userId: string | undefined, completedIds: string[], loading: boolean) {
  const known = useRef(new Set<string>());

  // Once the saved completions are in: every card already done counts as
  // collected, along with whatever this device and the server remember.
  useEffect(() => {
    if (!userId || loading) return;
    let current = true;
    const here = new Set([...loadJSON<string[]>(storageKey(userId), []), ...completedIds]);
    known.current = here;
    saveJSON(storageKey(userId), [...here]);
    supabase
      .from('badge_celebrations')
      .select('badge_id')
      .eq('user_id', userId)
      .like('badge_id', `${PREFIX}%`)
      .then(({ data, error }) => {
        if (!current || error || !data) return;
        const saved = new Set(data.map((row) => String(row.badge_id)).filter((id) => id.startsWith(PREFIX)).map((id) => id.slice(PREFIX.length)));
        saved.forEach((id) => known.current.add(id));
        const unsent = [...here].filter((id) => !saved.has(id));
        if (unsent.length) sendCollected(userId, unsent);
      });
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, loading]);

  const isFirstTime = useCallback((cardId: string) => !known.current.has(cardId), []);
  const celebrate = useCallback((cardId: string) => openRef?.(cardId), []);
  // Only once the completion is really saved.
  const remember = useCallback(
    (cardId: string) => {
      if (!userId || known.current.has(cardId)) return;
      known.current.add(cardId);
      saveJSON(storageKey(userId), [...known.current]);
      sendCollected(userId, [cardId]);
    },
    [userId]
  );
  return { isFirstTime, celebrate, remember };
}

// STABILITY ROUND, owner decision, final: the price is removed from this
// block entirely, and the order flips -- the button comes first, with the
// supporting line now directly BELOW it (reworded in parentheses) instead
// of above a price that no longer shows. The old, un-parenthesized line
// above the price is retired -- the new one, below the button, is the
// only one ever shown, never both. The button's own label and real link
// (the regular $52 checkout) are completely unchanged by this round.
export const DECK_STORE_URL = 'https://docs-fitness-merch.myshopify.com/products/doc-s-deck-of-wods';
export const DECK_BUTTON_LABEL = 'GET THE PHYSICAL CARDS HERE';
// POLISH ROUND 2, owner decision: the Joker badge's own button (reached
// only from TrophyCaseScreen.tsx and BadgeDetailModal.tsx, both already
// gated to badgeId === 'joker') gets a different label naming the real
// product -- same link, same DECK_PHONE_BREAK_LINE underneath it. Every
// other entry point (DeckScreen.tsx, DeckUpsellModal.tsx) keeps
// DECK_BUTTON_LABEL above, untouched.
export const DECK_JOKER_BUTTON_LABEL = 'GET DECK OF WODS HERE';
export const DECK_PHONE_BREAK_LINE = '(For when you need a break from the phone.)';

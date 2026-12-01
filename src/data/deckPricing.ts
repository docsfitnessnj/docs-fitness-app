// FIX ROUND, owner decision, final: the standing member discount Round 65
// gave the physical Deck of WODs ($37 struck against $52, the MEMBERPRICE
// Shopify discount link, the "Members get the deck for $15 off."/"Members
// pay $37." notes, and the follow-up checkout-applies-automatically note)
// is gone. Every GET THE PHYSICAL DECK entry point now shows the same
// flat $52 price, for every tier, with no note of any kind, and opens the
// same plain product page — no tier branching left to express.
export const DECK_REGULAR_PRICE = '$52';
export const DECK_STORE_URL = 'https://docs-fitness-merch.myshopify.com/products/doc-s-deck-of-wods';

// PERFORMANCE ROUND, final copy, word for word: a short supporting line
// shown directly above the price at every one of the four entry points
// below, and the button's own label everywhere it appears. The button
// still links to DECK_STORE_URL above — the regular $52 checkout — nothing
// about the price or the link changed, only this text.
export const DECK_PHONE_BREAK_LINE = 'For when you need a break from the phone.';
export const DECK_BUTTON_LABEL = 'GET THE PHYSICAL CARDS HERE';

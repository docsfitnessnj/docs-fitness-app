// Every Stripe Price this app sells, as LIVE mode ids: real cards, real
// money. Safe to embed (these identify a price, not a secret). They only
// work with the live STRIPE_SECRET_KEY, so never mix in a test mode id.
// This is the one and only place in the app that reads them: checkout is
// entirely server driven (the client only ever sends a plain plan label
// string, never a Price id), and there is no client side Stripe SDK, so
// there is no second copy to keep in sync.
//
// Founding 50 $17/mo, Monthly $27/mo, Annual $243/yr.
export const PRICE_IDS = {
  monthly: 'price_1Uk6LwGXGEukyyooZKZpPUXv',
  founding: 'price_1Uk6LwGXGEukyyoohGFqSNeO',
  annual: 'price_1Uk6LwGXGEukyyoobc120Amp',
  // IN PERSON, live mode price ids too: Monthly Unlimited, 10 Class Pack, Drop In.
  in_person_monthly: 'price_1Uk6LwGXGEukyyooLdZFEtvw',
  ten_pack: 'price_1Uk6LwGXGEukyyoojEYrjofJ',
  drop_in: 'price_1Uk6LwGXGEukyyooir80j8Vj',
  // DOWNBEACH PILATES WITH MARINA — a separate guest class, not included in
  // any Doc's Fitness membership (see migration_023). Everyone pays this,
  // including Monthly Unlimited.
  pilates_guest: 'price_1Uk6LwGXGEukyyoosqZ5D0QG',
} as const;

export type PlanKey = keyof typeof PRICE_IDS;

export function planForPriceId(priceId: string | null | undefined): PlanKey | null {
  if (!priceId) return null;
  for (const [plan, id] of Object.entries(PRICE_IDS)) {
    if (id === priceId) return plan as PlanKey;
  }
  return null;
}

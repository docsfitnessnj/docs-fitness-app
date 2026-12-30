-- STRIPE LIVE MODE: the pilates class carries the live Stripe price id.
-- Safe to run any number of times.
--
-- Checkout never reads this column. It takes its price from
-- supabase/functions/_shared/prices.ts. This only keeps the database from
-- showing an old sandbox id. Class sessions copy the id from the template
-- when they are made, so the ones already made are updated too.
update public.class_templates
set stripe_price_id = 'price_1Uk6LwGXGEukyyoosqZ5D0QG'
where class_key = 'pilates-wed-830a'
  and stripe_price_id is distinct from 'price_1Uk6LwGXGEukyyoosqZ5D0QG';

update public.class_sessions
set stripe_price_id = 'price_1Uk6LwGXGEukyyoosqZ5D0QG'
where class_key = 'pilates-wed-830a'
  and stripe_price_id is distinct from 'price_1Uk6LwGXGEukyyoosqZ5D0QG';

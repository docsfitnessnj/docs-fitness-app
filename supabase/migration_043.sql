-- Doc's Fitness — migration 043
-- ============================================================================
-- PR #221 FOLLOW-UP: a permanent "has this account ever trialed" flag,
-- closing a real double-trial exploit in subscriptions.trial_end.
--
-- FINDING, confirmed by reading supabase/functions/stripe-webhook/index.ts
-- directly: upsertSubscription() upserts the FULL subscription row,
-- including trial_end, with onConflict: 'user_id' — the SAME row every
-- time, for checkout.session.completed, customer.subscription.created,
-- customer.subscription.updated, and invoice.payment_failed alike. A real
-- cancellation (customer.subscription.deleted) only ever flips `status`,
-- never touching trial_end — but a RESUBSCRIBE (Stripe always creates a
-- brand-new subscription object, never a renewal of the old one) runs
-- straight through upsertSubscription() again, with that NEW subscription's
-- own trial_end (null, since create-checkout correctly refused a second
-- trial on it) overwriting whatever trial_end this row used to hold. That
-- silently erases the one piece of evidence create-checkout's own
-- `hasEverTrialed = existingSub?.trial_end != null` check and
-- MembershipsScreen's identical client-side check both relied on.
--
-- The exploit this enables, exactly as described: trial -> cancel ->
-- resubscribe paid (correctly refused a second trial, since trial_end was
-- still set at that moment) -> cancel again -> resubscribe a THIRD time.
-- By the third attempt, trial_end has already been cleared to null by the
-- second resubscribe's own webhook event, so hasEverTrialed reads false and
-- a second real trial is granted. CONFIRMED, not a false alarm.
--
-- THE FIX: profiles.has_used_trial, a permanent, append-only record. Set
-- exactly once, in stripe-webhook's upsertSubscription(), the moment a real
-- trial is first granted (subscription.trial_end truthy) — using the
-- service-role admin client, so it passes the guard trigger below. Never
-- cleared by anything after that, enforced structurally, not just by
-- convention: the trigger only ever blocks an ordinary member's own
-- `authenticated` PostgREST session from writing this column directly (the
-- same shape as enforce_in_person_plan_service_role_only, migration_019,
-- for in_person_plan), and separately, unconditionally, reverts any attempt
-- — by ANYONE, service role included — to flip it back from true to false.
-- Both create-checkout and MembershipsScreen now read this flag as their
-- real gate, with the old trial_end read kept only as extra, strictly-more-
-- restrictive margin (see both files' own comments).
--
-- BACKFILL: every account that has ever had a trial, inferred two ways —
-- (1) the live, current subscriptions.trial_end (the common case, not yet
-- clobbered), and (2) stripe_events' own durable JSONB history, which the
-- webhook logs for EVERY event it ever receives, unconditionally, before
-- upsertSubscription can touch anything — so even an account whose
-- trial_end has ALREADY been cleared by the exploit above still has its
-- original trial recorded in a customer.subscription.created/updated
-- event's own payload, matched back to the right member by
-- metadata.supabase_user_id when present, or by the subscription's own
-- `customer` id against this account's current stripe_customer_id
-- otherwise. This can only recover what stripe_events has actually logged
-- — an account whose trial predates this webhook's own deployment, if any
-- such account exists, is outside what any backfill query run today can
-- see; there is no further signal left to recover it from.
--
-- Idempotent: every statement is safe to run any number of times.
-- ============================================================================

alter table public.profiles add column if not exists has_used_trial boolean not null default false;

-- Guard trigger: an ordinary member's own "members can update their own
-- profile" session is blocked from setting this directly (the generic
-- self-update policy has no per-column carve-out, same reasoning as
-- legacy_starting_count/in_person_plan above it). The Stripe webhook's
-- service-role writes, and a raw migration-time backfill run with no JWT
-- context at all (auth.role() reads null there, and null <> 'service_role'
-- is null, which a plpgsql `if` treats as not-true — the exact same
-- NULL-propagation enforce_in_person_plan_service_role_only already relies
-- on), both pass through untouched. Separately and unconditionally: once
-- true, this can never go back to false, for any reason, by anyone.
create or replace function public.enforce_has_used_trial_permanent()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.has_used_trial is distinct from old.has_used_trial then
    if old.has_used_trial then
      new.has_used_trial := true;
    elsif auth.role() <> 'service_role' then
      new.has_used_trial := old.has_used_trial;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_has_used_trial_permanent on public.profiles;
create trigger profiles_has_used_trial_permanent
  before update on public.profiles
  for each row execute function public.enforce_has_used_trial_permanent();

-- Backfill every account this environment's own data can show has ever
-- trialed, by either signal described above.
update public.profiles p
set has_used_trial = true
where p.has_used_trial is distinct from true
  and (
    exists (
      select 1
      from public.subscriptions s
      where s.user_id = p.id
        and s.trial_end is not null
    )
    or exists (
      select 1
      from public.stripe_events e
      where e.type in ('customer.subscription.created', 'customer.subscription.updated')
        and (e.payload -> 'data' -> 'object' ->> 'trial_end') is not null
        and (
          (e.payload -> 'data' -> 'object' -> 'metadata' ->> 'supabase_user_id') = p.id::text
          or (e.payload -> 'data' -> 'object' ->> 'customer') in (
            select s2.stripe_customer_id
            from public.subscriptions s2
            where s2.user_id = p.id
              and s2.stripe_customer_id is not null
          )
        )
    )
  );

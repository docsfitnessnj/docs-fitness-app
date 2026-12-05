-- Doc's Fitness — migration 052
-- ============================================================================
-- LEAD MAGNET FIX ROUND.
--
-- Root cause, confirmed directly against Resend's own current, published
-- API spec and migration guide (fetched live during this round — see the
-- PR's own writeup for the exact evidence): in November 2025 Resend
-- replaced the audience-scoped Contacts model this app's own
-- lead-magnet-signup/sync-newsletter-contact/notify-new-signup functions
-- were built against with a GLOBAL Contacts model plus Segments (the
-- renamed former Audiences). The exact endpoints this app's own
-- _shared/resend.ts called — POST /audiences/{id}/contacts, GET/PATCH
-- /audiences/{id}/contacts/{email} — do not exist anywhere in Resend's own
-- current OpenAPI spec at all; every one of those calls has been 404ing
-- silently, swallowed by this app's own best-effort try/catch, since the
-- day this change landed. This migration's own schema change is purely
-- about making a future failure VISIBLE, never silent again — the actual
-- Segments/Contacts API switch lives entirely in _shared/resend.ts and the
-- three functions that call it, none of which need a migration at all.
--
-- Two pieces:
--
-- 1. Three new columns on lead_magnet_signups: contact_synced, email_sent
-- (both booleans, default false — a brand new row starts out exactly as
-- "not yet confirmed to have worked," which is the honest starting state;
-- the signup function flips each to true only once the matching real
-- Resend call actually succeeded), and error (nullable text, the real
-- error message(s) from whichever step(s) failed, for Doc's own
-- troubleshooting — never shown to the visitor, who still always gets the
-- same generic success state regardless of what happened server-side).
-- These are updated in place on the SAME row the signup already inserted,
-- never a second row, so lead_magnet_signup_counts()'s own "all_time"
-- total still means exactly what it always has.
--
-- 2. lead_magnet_signup_counts() grows a fourth number, `failed` — the
-- count of signups where NOT (contact_synced AND email_sent), i.e. a real
-- signup that never fully landed in the segment and/or never actually got
-- the guide email. Its own RETURNS TABLE shape is changing, which Postgres
-- refuses via CREATE OR REPLACE once the return columns themselves differ
-- (the same limitation documented since migration_021/045/042/048's own
-- identical drop-then-create pattern), so this is a plain drop then
-- create, not an in-place replace.
--
-- Idempotent and safe to re-run: `add column if not exists` for the three
-- new columns, drop-then-create for the function.
-- ============================================================================

alter table public.lead_magnet_signups add column if not exists contact_synced boolean not null default false;
alter table public.lead_magnet_signups add column if not exists email_sent boolean not null default false;
alter table public.lead_magnet_signups add column if not exists error text;

drop function if exists public.lead_magnet_signup_counts();

create function public.lead_magnet_signup_counts()
returns table (today bigint, this_week bigint, all_time bigint, failed bigint)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today_start timestamptz;
  v_week_start timestamptz;
begin
  if not public.is_admin(auth.uid()) then
    return;
  end if;

  v_today_start := date_trunc('day', now() at time zone 'America/New_York') at time zone 'America/New_York';
  v_week_start := v_today_start - (extract(isodow from (now() at time zone 'America/New_York'))::int - 1) * interval '1 day';

  return query
    select
      (select count(*) from public.lead_magnet_signups where created_at >= v_today_start),
      (select count(*) from public.lead_magnet_signups where created_at >= v_week_start),
      (select count(*) from public.lead_magnet_signups),
      (select count(*) from public.lead_magnet_signups where not (contact_synced and email_sent));
end;
$$;

grant execute on function public.lead_magnet_signup_counts() to authenticated;

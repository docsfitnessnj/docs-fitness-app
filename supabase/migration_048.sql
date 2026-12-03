-- Doc's Fitness — migration 048
-- ============================================================================
-- FIX ROUND, item 11: NEWSLETTER SYNC, both directions
--
-- Direction A (app -> Resend) needed no new database object at all. A
-- member's own newsletter toggle already writes profiles.newsletter_opt_in
-- directly, through the existing "members can update their own profile"
-- policy -- confirmed directly, no column-level guard trigger of any kind
-- sits on this column (unlike in_person_plan/legacy_starting_count, which
-- genuinely are admin/service-role-only). What was missing was the actual
-- Resend API call alongside that write -- see
-- supabase/functions/sync-newsletter-contact/index.ts, called from
-- ProfileContext.tsx's setNewsletterOptIn.
--
-- Direction B (Resend -> app) is the one piece that needs real database
-- support: when a member unsubscribes directly from a Resend email (the
-- footer's own unsubscribe link, or Resend's own preference center),
-- Resend fires a `contact.updated`/`contact.deleted` webhook carrying only
-- that contact's own EMAIL -- never a Supabase user id. profiles has no
-- email column at all (email lives in auth.users, Supabase's own managed
-- table, readable only through a function like this one) -- so there is no
-- way for the webhook handler to find "which member is this" without a
-- server-side lookup. find_profile_id_by_email() is that lookup: a plain,
-- narrow, SECURITY DEFINER function granted ONLY to service_role (the
-- same "a real Supabase project gives a newly created function no implicit
-- PUBLIC execute" finding this house already confirmed for
-- weekly_release_email_recipients() in migration_033/044) -- an ordinary
-- member's own browser session can never call this, only the webhook's own
-- Edge Function (running with the service-role key) can.
--
-- A webhook was chosen over a scheduled polling job for this direction:
-- Resend already fires a real-time event the instant a contact's own
-- subscribed state changes, so a webhook reflects it within seconds with
-- no wasted work; a scheduled job would instead have to list the WHOLE
-- audience on every run and diff it against every member's own stored
-- state just to notice the rare unsubscribe, which is both slower (laggy
-- by however long the schedule's own interval is) and wasteful (a full
-- audience listing on a timer, for an event that might not have happened
-- at all). See supabase/functions/resend-contact-webhook/index.ts.
-- ============================================================================

create or replace function public.find_profile_id_by_email(p_email text)
returns uuid
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_id uuid;
begin
  select u.id into v_id
  from auth.users u
  where lower(u.email) = lower(p_email)
  limit 1;
  return v_id;
end;
$$;

-- Deliberately no grant to authenticated/anon at all -- only the
-- resend-contact-webhook Edge Function (service_role) ever calls this.
grant execute on function public.find_profile_id_by_email(text) to service_role;

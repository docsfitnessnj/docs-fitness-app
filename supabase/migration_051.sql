-- Doc's Fitness — migration 051
-- ============================================================================
-- LEAD MAGNET ROUND: the KB Size Guide landing page (docsfitnessnj.github.io
-- /docs-fitness-app/kb), a standalone static page with no login of any kind
-- — ManyChat sends Instagram traffic there, a visitor enters a first name
-- and email, and the new lead-magnet-signup Edge Function (public,
-- verify_jwt = false, called directly from that page with no Supabase
-- session/apikey at all) adds them to The Weekly Kettlebell Resend audience
-- and emails them the guide.
--
-- Three pieces:
--
-- 1. public-files — a genuinely public Storage bucket, separate from
-- every existing media bucket (community-media, group-chat-media, story-
-- media), none of which fit here: those are all member-authored content
-- with per-uploader-folder ownership; this one bucket is for Doc's own
-- static downloadable files, uploaded by hand through the Supabase
-- dashboard (which authenticates as the project owner, not through
-- PostgREST/Storage's own anon/authenticated roles, so it is never gated
-- by the INSERT/UPDATE/DELETE policies below at all — those exist purely
-- as defense in depth / future-proofing, in case a later round ever adds
-- an in-app admin upload flow for this same bucket). SELECT is genuinely
-- public (to anon, not just authenticated) since the whole point is a
-- fixed URL anyone can open with zero sign-in, exactly like a member's own
-- community-media photo URL is already public once posted.
--
-- 2. lead_magnet_signups — one row per real signup (email, first_name,
-- the submitting IP, created_at), written ONLY by the Edge Function's own
-- service-role client, which bypasses RLS entirely. RLS is enabled with
-- NO policies of any kind for anon/authenticated — not even SELECT — since
-- this table holds real visitors' email addresses and the IP they signed
-- up from, and nothing about this feature needs any ordinary client
-- session, including a signed-in member's own, to read it directly. The
-- two indexes back the Edge Function's own per-IP and per-email rate-limit
-- lookups (see lead-magnet-signup/index.ts) and the admin count function's
-- own range scans.
--
-- 3. lead_magnet_signup_counts() — the one way anything outside the Edge
-- Function ever sees this table's own data: a plain, admin-gated SQL
-- function (is_admin(auth.uid()) checked inside, the exact same
-- `if not ... then return; end if;` shape admin_pilates_month_summary()
-- already uses — a non-admin caller gets zero rows back, never an
-- exception) returning three aggregate counts, never a single row of real
-- signups. "This week" is the Monday-anchored week this app's own
-- getWeekStart()/getCurrentWeek() (src/data/content.ts) already use
-- everywhere outside the COW cycle's own deliberately different Sunday-
-- 6pm-ET window — the generic house convention for "this week," not a
-- new one invented for this feature. Explicitly granted EXECUTE to
-- authenticated (a real Supabase project gives a newly created function no
-- implicit PUBLIC execute, confirmed directly in this codebase's own
-- earlier rounds), which is what actually lets Member Manager's own admin
-- session call it at all.
--
-- Idempotent and safe to re-run: `on conflict (id) do nothing` for the
-- bucket, `create table if not exists`/`create index if not exists` for
-- the table/indexes, and `create or replace function` plus a drop-then-
-- create on every policy for everything else.
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit)
values ('public-files', 'public-files', true, 52428800)
on conflict (id) do nothing;

drop policy if exists "public files are publicly viewable" on storage.objects;
create policy "public files are publicly viewable"
  on storage.objects for select
  to public
  using (bucket_id = 'public-files');

drop policy if exists "only admin can upload a public file" on storage.objects;
create policy "only admin can upload a public file"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'public-files' and public.is_admin(auth.uid()));

drop policy if exists "only admin can replace a public file" on storage.objects;
create policy "only admin can replace a public file"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'public-files' and public.is_admin(auth.uid()))
  with check (bucket_id = 'public-files' and public.is_admin(auth.uid()));

drop policy if exists "only admin can delete a public file" on storage.objects;
create policy "only admin can delete a public file"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'public-files' and public.is_admin(auth.uid()));

create table if not exists public.lead_magnet_signups (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  first_name text,
  ip_address text,
  created_at timestamptz not null default now()
);

alter table public.lead_magnet_signups enable row level security;
-- Deliberately zero policies — see this file's own top comment.

create index if not exists lead_magnet_signups_email_created_at_idx
  on public.lead_magnet_signups (email, created_at desc);
create index if not exists lead_magnet_signups_ip_created_at_idx
  on public.lead_magnet_signups (ip_address, created_at desc);

create or replace function public.lead_magnet_signup_counts()
returns table (today bigint, this_week bigint, all_time bigint)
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
      (select count(*) from public.lead_magnet_signups);
end;
$$;

grant execute on function public.lead_magnet_signup_counts() to authenticated;

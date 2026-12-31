-- Doc's Fitness — Tier 1 backend foundation
-- ============================================================================
-- Run this ENTIRE file (except the block at the very bottom) once, in the
-- Supabase SQL Editor for this project, before using real accounts in the
-- app. It creates every table, security rule, and storage bucket the app
-- needs. It is safe to re-run: every statement uses "if not exists" /
-- "or replace" / "drop ... if exists" so running it twice does not duplicate
-- anything or wipe data that already exists.
--
-- After running this file, read the block at the very bottom of this file —
-- it must be run separately, after Doc has created his own account in the
-- app, to make that account an admin.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- PROFILES
-- One row per member, keyed to their real login (auth.users). Stores the
-- stuff people see about each other: display name, Instagram handle,
-- favorite quote, profile photo, whether they train online or at the
-- Boathouse, and whether they're an admin (Doc).
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  instagram_handle text not null default '',
  favorite_quote text not null default '',
  avatar_url text,
  how_train text check (how_train in ('online', 'boathouse')),
  -- Monthly Unlimited (IN PERSON) is a real Stripe subscription (see the
  -- `subscriptions` table and the stripe-webhook Edge Function below) —
  -- this column mirrors that onto the profile so RLS (has_group_chat_access
  -- below) and Member Manager's roster can key off it directly. 'ten_pack'
  -- and 'drop_in' are written by the webhook too, for Member Manager's
  -- grouping, but neither one gates any real access by itself — see
  -- MembershipContext's tier computation for what actually does. Locked to
  -- service-role-only writes by the trigger further down (migration_019) —
  -- no authenticated member can set their own in_person_plan.
  in_person_plan text check (in_person_plan in ('monthly_unlimited', 'ten_pack', 'drop_in')),
  is_admin boolean not null default false,
  -- Monthly Unlimited's SHOW TOMORROW'S WORKOUT setting (Settings &
  -- Notifications > IN PERSON). Defaults on so nobody's view changes until
  -- they deliberately turn it off; every other membership tier ignores it.
  show_tomorrows_workout boolean not null default true,
  -- The spotlight tour's once-ever flag, moved here (from browser
  -- localStorage) by migration_010 — set the moment the tour is completed
  -- or explicitly skipped, so it never fires again for this account on any
  -- device it signs into. NULL means "never completed or skipped."
  tour_completed_at timestamptz,
  -- Admin's per-member mute flag for DOC'S GROUP CHAT (Member Manager),
  -- added by migration_012. Blocks posting only — a muted member can still
  -- read the chat and react.
  group_chat_muted boolean not null default false,
  -- LEGACY badge (Round 45, migration_029) — how many classes this member
  -- took on the old, pre-app system, carried over by Doc in Member Manager.
  -- Admin-only write (see profiles_legacy_starting_count_admin_only below);
  -- added to the member's own real in-app class_bookings count to get their
  -- full lifetime total.
  legacy_starting_count integer not null default 0 check (legacy_starting_count >= 0),
  -- Round 56 (migration_033): which door signup came through -- captured
  -- via Supabase Auth's own signUp() options.data, landing here straight
  -- off auth.users.raw_user_meta_data in the same trigger that creates
  -- this row (see handle_new_user below), so there's no race and no
  -- second write. The most "reliably known" thing signup actually has at
  -- the moment an account is created -- feeds the owner's New Member
  -- Alert.
  signup_path text check (signup_path is null or signup_path in ('online_trial', 'book_class', 'undecided')),
  -- Opted in to The Weekly Kettlebell newsletter -- closes a real,
  -- pre-existing gap: the Welcome screen's pre-checked box used to persist
  -- nowhere at all (pure client-local state in MembershipContext). Set at
  -- signup the same way as signup_path above; editable later in Settings.
  -- Defaults false at the column level as a safety net for any row
  -- created outside the normal signup path -- the real signup flow always
  -- writes an explicit true/false from the checkbox regardless.
  newsletter_opt_in boolean not null default false,
  -- The Sunday Drop email's own opt-out (separate audience/decision from
  -- the newsletter above) -- defaults true, since every signed-in member
  -- gets this email unless they turn it off in Settings.
  weekly_email_opt_in boolean not null default true,
  -- PR #221 follow-up: a permanent record that this account has had a
  -- Stripe trial at least once, on any plan -- set once, the first time
  -- any real trial actually starts (stripe-webhook's upsertSubscription),
  -- and never cleared again (profiles_has_used_trial_permanent below).
  -- subscriptions.trial_end alone is NOT permanent -- the webhook's own
  -- upsert (onConflict: 'user_id') genuinely overwrites it to null the
  -- moment a later, trial-less resubscribe lands on that same row, which
  -- would otherwise let a trial -> cancel -> resubscribe paid -> cancel
  -- cycle earn a second real trial. This is the real gate create-checkout
  -- and MembershipsScreen both read now.
  has_used_trial boolean not null default false,
  -- EMAIL ROUND (migration_044): the one permanent flag every welcome-email
  -- send path claims atomically (an UPDATE guarded on "where ... and
  -- welcome_sent_at is null") before dispatching anything -- the in-person
  -- door's own immediate send (handle_new_user below), stripe-webhook's
  -- own CREW send the instant real online access is granted, and
  -- send_neutral_welcome_emails_if_due()'s 30-minute sweep. Null means
  -- "nothing sent yet."
  welcome_sent_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profiles are readable by any signed-in member" on public.profiles;
create policy "profiles are readable by any signed-in member"
  on public.profiles for select
  to authenticated
  using (true);

drop policy if exists "members can insert their own profile" on public.profiles;
create policy "members can insert their own profile"
  on public.profiles for insert
  to authenticated
  with check (id = auth.uid());

drop policy if exists "members can update their own profile" on public.profiles;
create policy "members can update their own profile"
  on public.profiles for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- Checks whether a given user is an admin — used throughout the policies
-- and triggers below. Ordinary SQL function (not security definer): every
-- signed-in member can already read every row of profiles (see the select
-- policy above), so this never needs elevated privileges.
create or replace function public.is_admin(uid uuid)
returns boolean
language sql
stable
as $$
  select coalesce((select p.is_admin from public.profiles p where p.id = uid), false);
$$;

-- Admin needs to write OTHER members' rows too — group_chat_muted from
-- Member Manager, added by migration_012. Same shape as "own post or admin
-- can edit" on community_posts.
drop policy if exists "admin can update any profile" on public.profiles;
create policy "admin can update any profile"
  on public.profiles for update
  to authenticated
  using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

-- in_person_plan (above) is a real, money-backed access switch from this
-- round on — RLS alone can't express "every column but this one" for an
-- otherwise-broad self-update policy, so this trigger (migration_019)
-- silently reverts any change to it that didn't come from the Stripe
-- webhook's service-role key, no matter what else is being updated in the
-- same request.
create or replace function public.enforce_in_person_plan_service_role_only()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.in_person_plan is distinct from old.in_person_plan and auth.role() <> 'service_role' then
    new.in_person_plan := old.in_person_plan;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_in_person_plan_service_role_only on public.profiles;
create trigger profiles_in_person_plan_service_role_only
  before update on public.profiles
  for each row execute function public.enforce_in_person_plan_service_role_only();

-- legacy_starting_count (migration_029) — same shape as the guard above,
-- but trusts an ordinary signed-in ADMIN session (Member Manager), never a
-- service-role key: the "members can update their own profile" policy has
-- no per-column carve-out, so without this a member could inflate their
-- own LEGACY milestone by writing this column directly. The one other writer
-- is apply_legacy_count_pending (migration_076), which turns on the setting
-- below for its own update only. Nothing a browser can call can turn it on.
create or replace function public.enforce_legacy_starting_count_admin_only()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.legacy_starting_count is distinct from old.legacy_starting_count and not public.is_admin(auth.uid())
     and coalesce(current_setting('docsfitness.applying_legacy_count', true), '') <> 'on' then
    new.legacy_starting_count := old.legacy_starting_count;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_legacy_starting_count_admin_only on public.profiles;
create trigger profiles_legacy_starting_count_admin_only
  before update on public.profiles
  for each row execute function public.enforce_legacy_starting_count_admin_only();

-- has_used_trial (PR #221 follow-up, migration_043) -- same shape as the
-- service-role-only guard above, plus a second, unconditional rule: once
-- true, this can never go back to false, for any reason, by anyone. An
-- ordinary member's own session is blocked from writing it directly (no
-- per-column carve-out on "members can update their own profile"); the
-- Stripe webhook's service-role writes, and a raw migration-time backfill
-- run with no JWT context at all (auth.role() reads null there, and
-- null <> 'service_role' is null, which a plpgsql `if` treats as
-- not-true -- the same NULL-propagation enforce_in_person_plan_service_
-- role_only already relies on), both pass through untouched.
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

-- A brand-new login (sign-up) automatically gets a blank profile row, so the
-- rest of the app never has to special-case "no profile yet." Round 56
-- (migration_033) extended this to persist signup_path/newsletter_opt_in
-- from the client's own signUp() options.data (landing in
-- raw_user_meta_data atomically with account creation) and to dispatch the
-- owner's New Member Alert (and, if opted in, the newsletter Audience add)
-- over pg_net -- see migration_033.sql's own top comment for the full
-- design, including the one-time Vault secret setup this depends on. The
-- vault secret read and the net.http_post() call are both wrapped in their
-- own exception handler: a missing pg_net/Vault setup (a fresh local test
-- database, or before the owner's own one-time Vault step) can only ever
-- skip the email side effect, never block real account creation above it.
-- EMAIL ROUND (migration_044): also claims welcome_sent_at atomically, as
-- part of this same insert, for a book_class (IN PERSON door) signup
-- only -- the one door whose own welcome email still sends immediately.
-- Every other door is deliberately left unclaimed (null), waiting on
-- stripe-webhook's own CREW send or send_neutral_welcome_emails_if_due()'s
-- 30-minute sweep -- see migration_044.sql's own top comment for the full
-- design. notify-new-signup is now also told the real user id (never
-- passed before) and whether this trigger claimed the send, so it knows
-- whether to dispatch anything at all.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_display_name text;
  v_signup_path text;
  v_newsletter boolean;
  v_secret text;
  v_welcome_claimed_at timestamptz;
begin
  v_display_name := coalesce(nullif(split_part(new.email, '@', 1), ''), 'Member');
  v_signup_path := new.raw_user_meta_data->>'signup_path';
  v_newsletter := coalesce((new.raw_user_meta_data->>'newsletter_opt_in')::boolean, false);
  v_welcome_claimed_at := case when v_signup_path = 'book_class' then now() else null end;

  insert into public.profiles (id, display_name, created_at, signup_path, newsletter_opt_in, welcome_sent_at)
  values (new.id, v_display_name, now(), v_signup_path, v_newsletter, v_welcome_claimed_at)
  on conflict (id) do nothing;

  begin
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'db_webhook_secret';
    if v_secret is not null then
      perform net.http_post(
        url := 'https://qooezwnskaqvmquydijg.supabase.co/functions/v1/notify-new-signup',
        body := jsonb_build_object(
          'user_id', new.id,
          'email', new.email,
          'display_name', v_display_name,
          'signup_path', v_signup_path,
          'newsletter_opt_in', v_newsletter,
          'welcome_claimed', v_welcome_claimed_at is not null
        ),
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret)
      );
    end if;
  exception when others then
    raise warning 'handle_new_user: could not dispatch notify-new-signup (%)', sqlerrm;
  end;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- COMMUNITY: posts, comments, reactions
-- Every member reads the same feed. Posting/commenting/reacting is limited
-- to your own rows; pinning and moderating other members' posts is admin
-- only — enforced here in the database, not just hidden in the UI.
-- ----------------------------------------------------------------------------
create table if not exists public.community_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles (id) on delete cascade,
  title text not null default '',
  body text not null default '',
  category text not null default 'General',
  kind text not null default 'text' check (kind in ('text', 'wod')),
  media_url text,
  media_type text check (media_type in ('image', 'video', 'gif')),
  -- Only meaningful when kind = 'wod' — mirrors the app's WodPostMeta.
  workout_title text,
  workout_notes text,
  workout_results_line text,
  linked_workout_day_key text,
  pinned boolean not null default false,
  -- Round 44 / migration_028 — a personal-best marker, written once by the
  -- posting member's own client at POST TO COMMUNITY time (see
  -- wod_completions.is_pb below for why this can't be recomputed live by
  -- another member's feed).
  is_pb boolean not null default false,
  -- Round 46 / migration_030 — true only for the one auto-generated "YOUR
  -- NEW WEEK OF WORKOUTS IS HERE" post
  -- release_scheduled_weeks_if_due() creates each Sunday 6pm ET, so that
  -- job can reliably find and unpin its own previous post without
  -- guessing from author/pinned alone. A plain
  -- boolean rather than a new `kind` value, since CommunityContext.tsx's
  -- own Post.kind is a narrow 'text'|'wod' union a third value would
  -- collide with for no real benefit — this post renders exactly like any
  -- other text post.
  is_weekly_release boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.community_posts enable row level security;

drop policy if exists "posts are readable by any signed-in member" on public.community_posts;
create policy "posts are readable by any signed-in member"
  on public.community_posts for select
  to authenticated
  using (true);

drop policy if exists "members can post as themselves" on public.community_posts;
create policy "members can post as themselves"
  on public.community_posts for insert
  to authenticated
  with check (author_id = auth.uid());

drop policy if exists "own post or admin can edit" on public.community_posts;
create policy "own post or admin can edit"
  on public.community_posts for update
  to authenticated
  using (author_id = auth.uid() or public.is_admin(auth.uid()))
  with check (author_id = auth.uid() or public.is_admin(auth.uid()));

drop policy if exists "own post or admin can delete" on public.community_posts;
create policy "own post or admin can delete"
  on public.community_posts for delete
  to authenticated
  using (author_id = auth.uid() or public.is_admin(auth.uid()));

-- Pinning rules that must hold no matter what: only an admin can change
-- `pinned`, and at most 3 posts can be pinned at once. A blanket UPDATE
-- policy can't express "this one column, only for admins" — a trigger can.
create or replace function public.enforce_post_pin_rules()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  pin_is_changing boolean;
  other_pinned_count integer;
begin
  if tg_op = 'INSERT' then
    pin_is_changing := new.pinned;
  else
    pin_is_changing := new.pinned is distinct from old.pinned;
  end if;

  if not pin_is_changing then
    return new;
  end if;

  -- Round 46: auth.uid() is null when this fires from a security-definer
  -- server job with no end-user session at all (release_scheduled_weeks_
  -- if_due running via pg_cron) — that can only be a server-initiated
  -- action, never a request through PostgREST (every authenticated request
  -- carries a real uid, and this table's insert policy is `to authenticated`
  -- only, so anon has no path here at all), so it's treated the same as an
  -- admin action — consistent with every other security-definer job in
  -- this file already running with elevated privilege.
  if auth.uid() is not null and not public.is_admin(auth.uid()) then
    raise exception 'Only an admin can pin or unpin a post.';
  end if;

  if new.pinned then
    if tg_op = 'INSERT' then
      select count(*) into other_pinned_count from public.community_posts where pinned = true;
    else
      select count(*) into other_pinned_count
      from public.community_posts
      where pinned = true and id <> old.id;
    end if;

    if other_pinned_count >= 3 then
      raise exception 'At most 3 posts can be pinned at a time.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists community_posts_pin_rules on public.community_posts;
create trigger community_posts_pin_rules
  before insert or update on public.community_posts
  for each row execute function public.enforce_post_pin_rules();

create table if not exists public.community_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.community_posts (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  -- Non-null for a reply to another comment — makes the thread structure
  -- real in the data, even though today's UI only shows one flat level.
  parent_comment_id uuid references public.community_comments (id) on delete cascade,
  body text not null,
  -- Added by migration_017.sql — a comment's only supported media kind is
  -- a GIF (GIPHY-powered), not a general photo/video attachment feature;
  -- media_url is GIPHY's own CDN URL, same shape (url + type) as every
  -- other media-bearing table in this schema, just narrower in what
  -- media_type allows for now.
  media_url text,
  media_type text check (media_type in ('gif')),
  created_at timestamptz not null default now()
);

alter table public.community_comments enable row level security;

drop policy if exists "comments are readable by any signed-in member" on public.community_comments;
create policy "comments are readable by any signed-in member"
  on public.community_comments for select
  to authenticated
  using (true);

drop policy if exists "members can comment as themselves" on public.community_comments;
create policy "members can comment as themselves"
  on public.community_comments for insert
  to authenticated
  with check (author_id = auth.uid());

drop policy if exists "own comment or admin can edit" on public.community_comments;
create policy "own comment or admin can edit"
  on public.community_comments for update
  to authenticated
  using (author_id = auth.uid() or public.is_admin(auth.uid()))
  with check (author_id = auth.uid() or public.is_admin(auth.uid()));

drop policy if exists "own comment or admin can delete" on public.community_comments;
create policy "own comment or admin can delete"
  on public.community_comments for delete
  to authenticated
  using (author_id = auth.uid() or public.is_admin(auth.uid()));

create table if not exists public.community_reactions (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.community_posts (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  emoji text not null,
  created_at timestamptz not null default now(),
  unique (post_id, author_id, emoji)
);

alter table public.community_reactions enable row level security;

drop policy if exists "reactions are readable by any signed-in member" on public.community_reactions;
create policy "reactions are readable by any signed-in member"
  on public.community_reactions for select
  to authenticated
  using (true);

drop policy if exists "members can react as themselves" on public.community_reactions;
create policy "members can react as themselves"
  on public.community_reactions for insert
  to authenticated
  with check (author_id = auth.uid());

drop policy if exists "members can remove their own reaction" on public.community_reactions;
create policy "members can remove their own reaction"
  on public.community_reactions for delete
  to authenticated
  using (author_id = auth.uid());

-- Added by migration_018.sql — the same five-emoji reaction set posts use
-- (REACTION_EMOJIS in CommunityContext.tsx), on comments too, replacing the
-- old single-heart like (which was always decorative client-side only —
-- never backed by a database column, so there was nothing to carry over
-- when this table was introduced; see migration_018.sql for the full
-- explanation). Same shape and RLS as community_reactions above.
create table if not exists public.community_comment_reactions (
  id uuid primary key default gen_random_uuid(),
  comment_id uuid not null references public.community_comments (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  emoji text not null,
  created_at timestamptz not null default now(),
  unique (comment_id, author_id, emoji)
);

alter table public.community_comment_reactions enable row level security;

drop policy if exists "comment reactions are readable by any signed-in member" on public.community_comment_reactions;
create policy "comment reactions are readable by any signed-in member"
  on public.community_comment_reactions for select
  to authenticated
  using (true);

drop policy if exists "members can react to comments as themselves" on public.community_comment_reactions;
create policy "members can react to comments as themselves"
  on public.community_comment_reactions for insert
  to authenticated
  with check (author_id = auth.uid());

drop policy if exists "members can remove their own comment reaction" on public.community_comment_reactions;
create policy "members can remove their own comment reaction"
  on public.community_comment_reactions for delete
  to authenticated
  using (author_id = auth.uid());

-- STORAGE: community-media bucket (migration_026.sql) — same public-read /
-- owner-write shape as group-chat-media above. Fixes the real root cause
-- of "photos don't render in the feed": a locally-picked attachment's
-- `media_url` used to be written as a page-local blob: URL with no upload
-- step at all (see CommunityContext.tsx's uploadCommunityMedia), which
-- rendered fine for the posting member in that same browser session and
-- came up blank for anyone else, forever, the moment that session ended.
-- No chat-access-style gating here — posting to Community is already open
-- to every signed-in tier (Round 27), so any authenticated member may
-- upload into their own folder.
insert into storage.buckets (id, name, public, file_size_limit)
values ('community-media', 'community-media', true, 52428800)
on conflict (id) do nothing;

drop policy if exists "community post photos are publicly viewable" on storage.objects;
create policy "community post photos are publicly viewable"
  on storage.objects for select
  to public
  using (bucket_id = 'community-media');

drop policy if exists "a member uploads community media into their own folder" on storage.objects;
create policy "a member uploads community media into their own folder"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'community-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "the uploader or admin can delete a community media file" on storage.objects;
create policy "the uploader or admin can delete a community media file"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'community-media'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin(auth.uid()))
  );

-- ----------------------------------------------------------------------------
-- WORKOUT TRACKING: WOD completions, Deck completions, Weekly Challenge
-- entries. All strictly private to the member who logged them (this is
-- "My Workouts" data) — the one exception is Challenge entries, which also
-- feed the live, shared leaderboard, so every member can read every entry.
-- ----------------------------------------------------------------------------
create table if not exists public.wod_completions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  day_key text not null,
  workout_title text not null default '',
  date_label text not null default '',
  workout_timestamp bigint not null default 0,
  rounds text not null default '',
  time_taken text not null default '',
  -- Free text, not a number (migration_021) — "2x24", "16/20", "24kg" and
  -- plain pounds are all real, routine ways to write a kettlebell size.
  kettlebell_kg text,
  -- Round 44 / migration_028 — an overall AMRAP partial-reps count,
  -- alongside the existing `rounds`. Free text, same convention as every
  -- other score field in this app.
  reps text,
  notes text not null default '',
  media_url text,
  media_type text check (media_type in ('image', 'video', 'gif')),
  -- Round 44 / migration_028 — a per-movement weight entry grid the app
  -- briefly collected into this JSONB map. Round 44.5 (owner decision,
  -- final) removed that grid from the app entirely ("logging results must
  -- be as simple as humanly possible") — this column is left in place
  -- (no migration drops it) purely so an already-saved Round 44 row's own
  -- data isn't lost, but nothing writes to it from now on, and nothing
  -- reads it either; it simply stays `{}` (or whatever it already held)
  -- forever on from here.
  movement_weights jsonb not null default '{}'::jsonb,
  -- Round 44 / migration_028 — computed and written by the client at save
  -- time (faster time, or more rounds+reps, than this member's own prior
  -- history for this exact workout — Round 44.5, owner decision, final,
  -- dropped the original "heavier bell at the same-or-better score" axis;
  -- weight plays no part in PB detection at all now). Persisted (not only
  -- computed live) so a future recap job can query PB counts directly
  -- without re-deriving them from full history.
  is_pb boolean not null default false,
  completed_at timestamptz not null default now()
);

alter table public.wod_completions enable row level security;

drop policy if exists "members manage only their own WOD completions" on public.wod_completions;
create policy "members manage only their own WOD completions"
  on public.wod_completions for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Round 44 / migration_028 widened this table from a bare completion flag
-- to the same results shape wod_completions carries — deck cards get a
-- real Log Results form for the first time this round (reusing the exact
-- same LogResultsModal the WOD path already has), not just MARK COMPLETE.
-- Round 44.5 (owner decision, final) kept this form but dropped its
-- per-movement weight grid; see the matching movement_weights/is_pb
-- comments on wod_completions above, which apply identically here.
create table if not exists public.deck_completions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  card_id text not null,
  rounds text not null default '',
  time_taken text not null default '',
  kettlebell_kg text,
  reps text,
  notes text not null default '',
  media_url text,
  media_type text check (media_type in ('image', 'video', 'gif')),
  movement_weights jsonb not null default '{}'::jsonb,
  is_pb boolean not null default false,
  completed_at timestamptz not null default now()
);

alter table public.deck_completions enable row level security;

drop policy if exists "members manage only their own deck completions" on public.deck_completions;
create policy "members manage only their own deck completions"
  on public.deck_completions for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- One row per member: the Browse Deck grid's current card order, so a
-- reshuffled grid with completed cards frozen in place looks the same on
-- every device a member signs into (migration_020).
create table if not exists public.deck_browse_order (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  card_order jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.deck_browse_order enable row level security;

drop policy if exists "members manage only their own deck browse order" on public.deck_browse_order;
create policy "members manage only their own deck browse order"
  on public.deck_browse_order for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create table if not exists public.challenge_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  challenge_title text not null,
  -- Free text, not a number (migration_021) — see wod_completions above.
  kettlebell_kg text not null,
  rounds text not null default '',
  reps text,
  time_taken text not null default '',
  -- Vestigial: the app computes the Boathouse Crew / Online label live from
  -- each member's own profile (see ChallengeContext.tsx) rather than
  -- reading this column, but it's kept (with a harmless default) rather
  -- than dropped, since removing a column is a bigger, less reversible
  -- change than just not using one.
  tag text not null default 'Online' check (tag in ('Boathouse Crew', 'Online')),
  -- Round 39 / migration_027 — optional, free pick at score-entry time.
  -- Null means the member didn't say; the leaderboard then omits it.
  level text check (level in ('Rx', 'Scaled', 'Modified')),
  -- Round 44 / migration_028 — see wod_completions.is_pb above.
  is_pb boolean not null default false,
  -- Round 62 / migration_034 — optional Dawn vs Yawn Christmas Classic team
  -- pick, free at score-entry time. Null for every online member, every
  -- non-competitor, and every entry from before this round or outside the
  -- Classic's own window; the leaderboard then simply omits it. Plumbing
  -- only — team scoring itself is computed by the owner outside the app.
  -- Small round / migration_049 — widened to also allow 'ONLINE', a third,
  -- label-only option that never counts toward any team scoring or totals
  -- (that math has never lived in this schema at all). The app's own
  -- DAWN/YAWN display labels ("DAWN PATROL"/"YAWN PATROL") are client-side
  -- only; this column always stores the plain word.
  team text check (team in ('DAWN', 'YAWN', 'ONLINE')),
  created_at timestamptz not null default now()
);

alter table public.challenge_entries enable row level security;

drop policy if exists "challenge entries are readable by any signed-in member" on public.challenge_entries;
create policy "challenge entries are readable by any signed-in member"
  on public.challenge_entries for select
  to authenticated
  using (true);

-- Base ownership-only policies here -- the ACCESS ROUND follow-up's own
-- has_full_content_access(auth.uid()) gate is layered on top of these
-- same two policies further down this file (see "6. Lock Dockside out of
-- posting a COW score, server-side", right after has_full_content_access
-- itself is defined), since that function doesn't exist yet at this point
-- in the script -- CREATE POLICY resolves every function it references at
-- creation time, not lazily, so the gate can't be added here directly.
drop policy if exists "members can post their own challenge entry" on public.challenge_entries;
create policy "members can post their own challenge entry"
  on public.challenge_entries for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "members manage only their own challenge entries" on public.challenge_entries;
create policy "members manage only their own challenge entries"
  on public.challenge_entries for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Base ownership-only here too -- the EDIT EVERYTHING ROUND's own
-- cow_entry_is_still_open()/is_admin() gate is layered on top of this same
-- policy further down this file (see the EDIT EVERYTHING ROUND block, right
-- after that function is defined), for the identical "the function doesn't
-- exist yet at this point in the script" reason the UPDATE policy's own
-- comment above already explains.
drop policy if exists "members can delete their own challenge entry" on public.challenge_entries;
create policy "members can delete their own challenge entry"
  on public.challenge_entries for delete
  to authenticated
  using (user_id = auth.uid());

-- ----------------------------------------------------------------------------
-- CHALLENGES
-- One row per published Weekly Challenge (Doc's Content Library is
-- otherwise entirely on-device — see ContentLibraryContext.tsx), mirrored
-- here purely so the COW CHAMP award job below can determine a closed
-- challenge's own scoring type and week window without any client needing
-- to be open. `id` matches the Content Library entry's own id. Doc's admin
-- app upserts a row here the moment she publishes a Challenge.
-- ----------------------------------------------------------------------------
create table if not exists public.challenges (
  id text primary key,
  title text not null,
  -- 'emom' added Round 44 / migration_028 — an endless-EMOM Challenge scores
  -- on completed minutes (stored in challenge_entries.rounds, same column
  -- AMRAP uses for round count) plus the reps reached in the minute the
  -- member broke (challenge_entries.reps) — the identical "bigger number,
  -- then reps as tiebreaker" shape 'rounds_reps' already uses, just with
  -- member-facing labels of MINUTES / REPS instead of ROUNDS / +REPS. No
  -- new column needed on challenge_entries for this.
  scoring_type text not null check (scoring_type in ('time', 'rounds', 'rounds_reps', 'emom')),
  week_start timestamptz not null,
  week_end timestamptz not null,
  -- Set once the award job below has processed this challenge's close, so a
  -- later run never re-scores (and re-badges) the same week twice.
  champion_awarded_at timestamptz,
  -- Round 46 / migration_030 — set once post_last_call_if_due() has posted
  -- this cycle's Saturday 8am ET LAST CALL message, so a later run never
  -- double-posts it.
  last_call_posted_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.challenges enable row level security;

drop policy if exists "challenges are readable by any signed-in member" on public.challenges;
create policy "challenges are readable by any signed-in member"
  on public.challenges for select
  to authenticated
  using (true);

drop policy if exists "only admin can add a challenge" on public.challenges;
create policy "only admin can add a challenge"
  on public.challenges for insert
  to authenticated
  with check (public.is_admin(auth.uid()));

drop policy if exists "only admin can update a challenge" on public.challenges;
create policy "only admin can update a challenge"
  on public.challenges for update
  to authenticated
  using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

-- ----------------------------------------------------------------------------
-- BADGES
-- One row per badge a member holds. DAY ONE DOUG and HUNDRED DOWN are
-- permanent (period_key stays ''); ON FIRE, COW KILLER and THE REGULAR are
-- weekly (period_key is a stable id for that Monday-anchored week, currently
-- the week's start time in epoch milliseconds) so they naturally "reset"
-- every Monday without deleting anything — the app just checks for a row
-- matching the *current* week. COW CHAMP is permanent but stacks: one row
-- per week won, period_key set to that week's `challenges.id` so the same
-- challenge can never award it twice but a member can hold many rows over
-- time — the count of those rows is the "x2"/"x3" the app shows. Everyone
-- can see everyone's badges; members can only grant themselves the 7
-- badges that are computed from their own activity, and only for
-- themselves. THE JOKER can only be granted (to anyone) or revoked by an
-- admin — see Member Manager. COW CHAMP is never member-grantable at all —
-- only the award_cow_champ_for_closed_challenges() job below (running as a
-- security definer function, same as this file's other automated triggers)
-- can insert it.
--
-- LEGACY (Round 45, migration_029) is permanent but stacks like COW CHAMP —
-- one row per milestone crossed (50/100/250/500/750/1000), period_key
-- holding that milestone number as text, never deleted, so another member
-- viewing a post still sees "LEGACY 100" even after this member's own live
-- count later passes 100. UPSTAIRS is a plain weekly boolean, period_key =
-- the current week's start, same convention as ON FIRE/COW KILLER/
-- THE REGULAR.
-- ----------------------------------------------------------------------------
create table if not exists public.badge_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  badge_id text not null check (
    badge_id in (
      -- crew and founding_50 come from the plan itself. A row for either is
      -- only ever one Doc granted by hand (migration_081), for show: it gives
      -- no access and takes no Founding 50 spot.
      'joker', 'on_fire', 'cow_killer', 'the_regular', 'day_one_doug', 'hundred_down', 'cow_champ',
      'legacy', 'upstairs', 'og', 'crew', 'founding_50', 'horizon'
    )
  ),
  period_key text not null default '',
  granted_by uuid references public.profiles (id),
  granted_at timestamptz not null default now(),
  unique (user_id, badge_id, period_key)
);

alter table public.badge_grants enable row level security;

drop policy if exists "badges are readable by any signed-in member" on public.badge_grants;
create policy "badges are readable by any signed-in member"
  on public.badge_grants for select
  to authenticated
  using (true);

drop policy if exists "members can earn their own computed badges, admin can grant any" on public.badge_grants;
create policy "members can earn their own computed badges, admin can grant any"
  on public.badge_grants for insert
  to authenticated
  with check (
    public.is_admin(auth.uid())
    or (
      user_id = auth.uid()
      and badge_id in ('on_fire', 'cow_killer', 'the_regular', 'day_one_doug', 'hundred_down', 'legacy', 'upstairs')
    )
  );

drop policy if exists "only admin can revoke a badge" on public.badge_grants;
create policy "only admin can revoke a badge"
  on public.badge_grants for delete
  to authenticated
  using (public.is_admin(auth.uid()));

-- ----------------------------------------------------------------------------
-- COW CHAMP award — runs automatically when a Challenge closes (Saturday
-- 12:00pm ET). Backend logic, not client code: a scheduled job (pg_cron,
-- below) calls award_cow_champ_for_closed_challenges() on its own, so the
-- badge lands even if the winner never opens the app that day. It
-- replicates the same scoring math the live leaderboard uses on the client
-- (ChallengeContext.tsx's parseTimeToSeconds/parseRoundsReps) so the two
-- never disagree about who was in first place.
-- ----------------------------------------------------------------------------

-- Converts one challenge_entries row into a single comparable number, the
-- same way the app's own live leaderboard does: for 'time' scoring, lower
-- is better (an unparseable time sorts to +infinity, i.e. last place); for
-- 'rounds'/'rounds_reps', higher is better (an unparseable rounds value
-- sorts to -infinity, i.e. last place).
create or replace function public.cow_champ_sort_value(
  p_scoring_type text, p_time_taken text, p_rounds text, p_reps text
) returns numeric
language plpgsql
immutable
as $$
declare
  colon_match text[];
begin
  if p_scoring_type = 'time' then
    colon_match := regexp_match(trim(coalesce(p_time_taken, '')), '^(\d+):(\d{1,2})$');
    if colon_match is not null then
      return colon_match[1]::numeric * 60 + colon_match[2]::numeric;
    end if;
    begin
      return trim(p_time_taken)::numeric;
    exception when others then
      return 'infinity'::numeric;
    end;
  else
    declare
      rounds_num numeric;
      reps_num numeric;
    begin
      begin
        rounds_num := trim(p_rounds)::numeric;
      exception when others then
        return '-infinity'::numeric;
      end;
      begin
        reps_num := trim(coalesce(p_reps, '0'))::numeric;
      exception when others then
        reps_num := 0;
      end;
      return rounds_num * 1000 + reps_num;
    end;
  end if;
end;
$$;

-- For every challenge whose week has closed and hasn't been scored yet:
-- finds the best sort_value among its entries, grants COW CHAMP (period_key
-- = that challenge's id, so it can never double-award the same week) to
-- every entry tied for that value, then marks the challenge processed.
-- security definer (same as handle_new_user/enforce_post_pin_rules above)
-- so it can insert into badge_grants regardless of that table's own RLS,
-- which deliberately gives no one else insert access to 'cow_champ'.
create or replace function public.award_cow_champ_for_closed_challenges()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
  best_value numeric;
begin
  for c in
    select * from public.challenges
    where week_end <= now() and champion_awarded_at is null
  loop
    if c.scoring_type = 'time' then
      select min(public.cow_champ_sort_value(c.scoring_type, time_taken, rounds, reps))
        into best_value
      from public.challenge_entries
      where challenge_title = c.title
        and created_at >= c.week_start and created_at < c.week_end;
    else
      select max(public.cow_champ_sort_value(c.scoring_type, time_taken, rounds, reps))
        into best_value
      from public.challenge_entries
      where challenge_title = c.title
        and created_at >= c.week_start and created_at < c.week_end;
    end if;

    if best_value is not null and best_value not in ('infinity'::numeric, '-infinity'::numeric) then
      insert into public.badge_grants (user_id, badge_id, period_key)
      select distinct user_id, 'cow_champ', c.id
      from public.challenge_entries
      where challenge_title = c.title
        and created_at >= c.week_start and created_at < c.week_end
        and public.cow_champ_sort_value(c.scoring_type, time_taken, rounds, reps) = best_value
      on conflict (user_id, badge_id, period_key) do nothing;
    end if;

    -- CHECKPOINT 5: the same guarded-claim fix as
    -- release_scheduled_weeks_if_due/post_last_call_if_due, for
    -- consistency -- lower severity here since the badge grant's own
    -- "on conflict ... do nothing" above already makes a double run
    -- self-correcting, but a future round that ever adds a real side
    -- effect here (a "you won" push, say) should not have to
    -- rediscover this same class of bug from scratch.
    update public.challenges set champion_awarded_at = now() where id = c.id and champion_awarded_at is null;
  end loop;
end;
$$;

-- Schedules the function above to run every 15 minutes, year round.
-- Challenges now close Saturday 12:00pm ET, which is 4pm or 5pm UTC
-- depending on the time of year (EDT vs EST) — rather than hardcode a
-- fixed UTC cron time that would drift an hour off twice a year at each
-- Daylight Saving change, this runs often enough that the real close
-- instant recorded in `challenges.week_end` (a timestamptz, already
-- correct for whichever offset was in effect — see
-- lib/challengeSchedule.ts on the client, which computes it the same way)
-- is always caught within 15 minutes, in every season. Requires the
-- pg_cron extension — on Supabase this is usually turned on from the
-- dashboard (Database -> Extensions -> pg_cron) rather than by SQL alone;
-- if the "create extension" line below errors with a permission message,
-- enable it there first and then re-run just this block.
create extension if not exists pg_cron;

do $$
declare
  existing_job_id bigint;
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    -- Drop the old once-a-week Monday job this replaces, if present.
    select jobid into existing_job_id from cron.job where jobname = 'award-cow-champ-weekly';
    if existing_job_id is not null then
      perform cron.unschedule(existing_job_id);
    end if;

    select jobid into existing_job_id from cron.job where jobname = 'award-cow-champ-check';
    if existing_job_id is not null then
      perform cron.unschedule(existing_job_id);
    end if;
    perform cron.schedule(
      'award-cow-champ-check',
      '*/15 * * * *',
      $cron$select public.award_cow_champ_for_closed_challenges();$cron$
    );
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- SCHEDULED CONTENT (Round 46 / migration_030) — a genuinely server-side
-- scheduling system for a week's 4 real WODs (Mon/Tue/Thu/Fri) and its one
-- Challenge of the Week, invisible to every member/tier/search until its
-- own release instant, and released automatically with nobody's app open.
-- The existing Content Library above (ContentLibraryContext.tsx) is
-- entirely local-device localStorage and was never meant to carry these
-- guarantees — it keeps driving Steady State Saturday, Sunday Setup, and
-- any ad-hoc single-entry override exactly as before, untouched.
-- ----------------------------------------------------------------------------
create table if not exists public.scheduled_weeks (
  id uuid primary key default gen_random_uuid(),
  -- The Monday this week's 4 WODs cover (Tue/Thu/Fri follow by simple +1/
  -- +3/+4 day offsets, Wed is COW day) — a plain calendar date, matching
  -- how every other weekly boundary in this app already works
  -- (data/content.ts's own getWeekStart, local-device midnight). Not
  -- derived from release_at's own Eastern-time date, to avoid a
  -- cross-timezone mismatch between "the release instant" (always Eastern)
  -- and "which days this week covers" (always local-device).
  week_start_date date not null unique,
  -- The exact Sunday 6:00pm ET instant this week unlocks — always the
  -- Sunday immediately before week_start_date. A generated column, not
  -- client-computed, so it's always correct across a Daylight Saving
  -- change with zero chance of client drift — the same technique
  -- migration_023.sql's class_sessions.start_at already established.
  release_at timestamptz generated always as (
    ((week_start_date - 1) + time '18:00') at time zone 'America/New_York'
  ) stored,
  -- Set once release_scheduled_weeks_if_due() has processed this week, so a
  -- later run never re-releases (and re-posts) the same week twice.
  released_at timestamptz,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);

create table if not exists public.scheduled_wods (
  id uuid primary key default gen_random_uuid(),
  week_id uuid not null references public.scheduled_weeks (id) on delete cascade,
  day_of_week text not null check (day_of_week in ('mon', 'tue', 'thu', 'fri')),
  name text not null,
  format text not null default '',
  format_description text not null default '',
  movements text[] not null default '{}',
  video_url text not null default '',
  notes text not null default '',
  -- CHECKPOINT 6 TUNE UP 1 (migration_059.sql): null lets the client's own
  -- automatic On/Off/EMOM/Tabata/Interval rule decide from `format`;
  -- true/false is Doc's own manual override, always winning over it.
  numbered_list boolean,
  created_at timestamptz not null default now(),
  unique (week_id, day_of_week)
);

create table if not exists public.scheduled_cows (
  id uuid primary key default gen_random_uuid(),
  week_id uuid not null unique references public.scheduled_weeks (id) on delete cascade,
  name text not null,
  video_url text not null default '',
  scoring_type text not null default 'time' check (scoring_type in ('time', 'rounds_reps', 'emom')),
  -- Deliberately flatter than ContentWorkout's own COW-specific shape
  -- (Round 39's kettlebellsDudes/kettlebellsFemales split, catchIntro/
  -- catchPenalties/catchFollowUp split) — the Part 4 import spec's own
  -- COW columns are exactly these four plain-text fields (one "Prescribed
  -- kettlebells" column, one "The Catch" column), and inventing a
  -- dudes/females or intro/penalty/follow-up split from a single imported
  -- string would mean guessing at a parse the brief never specified. The
  -- COW room renders these as plain text blocks for a scheduled-system
  -- COW, a simpler but still clean treatment, alongside (not replacing)
  -- the richer local-system rendering Round 39/40 already built.
  kettlebells text,
  the_work text,
  the_catch text,
  finish_note text,
  created_at timestamptz not null default now()
);

alter table public.scheduled_weeks enable row level security;
alter table public.scheduled_wods enable row level security;
alter table public.scheduled_cows enable row level security;

create or replace function public.scheduled_week_is_released(p_week_id uuid)
returns boolean
language sql
stable
as $$
  select exists (
    select 1 from public.scheduled_weeks w
    where w.id = p_week_id and (w.release_at <= now() or public.is_admin(auth.uid()))
  );
$$;

drop policy if exists "scheduled weeks readable once released, admin always" on public.scheduled_weeks;
create policy "scheduled weeks readable once released, admin always"
  on public.scheduled_weeks for select
  to authenticated
  using (release_at <= now() or public.is_admin(auth.uid()));

drop policy if exists "only admin can insert scheduled weeks" on public.scheduled_weeks;
create policy "only admin can insert scheduled weeks"
  on public.scheduled_weeks for insert
  to authenticated
  with check (public.is_admin(auth.uid()));

drop policy if exists "only admin can update scheduled weeks" on public.scheduled_weeks;
create policy "only admin can update scheduled weeks"
  on public.scheduled_weeks for update
  to authenticated
  using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

drop policy if exists "only admin can delete scheduled weeks" on public.scheduled_weeks;
create policy "only admin can delete scheduled weeks"
  on public.scheduled_weeks for delete
  to authenticated
  using (public.is_admin(auth.uid()));

drop policy if exists "scheduled wods readable once their week is released" on public.scheduled_wods;
create policy "scheduled wods readable once their week is released"
  on public.scheduled_wods for select
  to authenticated
  using (public.scheduled_week_is_released(week_id));

drop policy if exists "only admin can insert scheduled wods" on public.scheduled_wods;
create policy "only admin can insert scheduled wods"
  on public.scheduled_wods for insert
  to authenticated
  with check (public.is_admin(auth.uid()));

drop policy if exists "only admin can update scheduled wods" on public.scheduled_wods;
create policy "only admin can update scheduled wods"
  on public.scheduled_wods for update
  to authenticated
  using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

drop policy if exists "only admin can delete scheduled wods" on public.scheduled_wods;
create policy "only admin can delete scheduled wods"
  on public.scheduled_wods for delete
  to authenticated
  using (public.is_admin(auth.uid()));

drop policy if exists "scheduled cows readable once their week is released" on public.scheduled_cows;
create policy "scheduled cows readable once their week is released"
  on public.scheduled_cows for select
  to authenticated
  using (public.scheduled_week_is_released(week_id));

drop policy if exists "only admin can insert scheduled cows" on public.scheduled_cows;
create policy "only admin can insert scheduled cows"
  on public.scheduled_cows for insert
  to authenticated
  with check (public.is_admin(auth.uid()));

drop policy if exists "only admin can update scheduled cows" on public.scheduled_cows;
create policy "only admin can update scheduled cows"
  on public.scheduled_cows for update
  to authenticated
  using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

drop policy if exists "only admin can delete scheduled cows" on public.scheduled_cows;
create policy "only admin can delete scheduled cows"
  on public.scheduled_cows for delete
  to authenticated
  using (public.is_admin(auth.uid()));

-- A narrow, member-safe peek at the one fact the countdown needs without
-- exposing anything about an unreleased week's own content: the soonest
-- upcoming release instant, or null if nothing is scheduled ahead. Security
-- definer (bypasses the SELECT RLS above on purpose, same convention as
-- founding_fifty_public_status()'s own anon-safe narrow read of an
-- otherwise-gated table) — the countdown is approved to show "all week
-- long, for paid tiers," which an ordinary member's own RLS-gated read of
-- scheduled_weeks could never satisfy on its own (an unreleased week's row
-- is invisible to them by design).
create or replace function public.next_scheduled_release_at()
returns timestamptz
language sql
security definer
set search_path = public
stable
as $$
  select min(release_at) from public.scheduled_weeks where released_at is null;
$$;

grant execute on function public.next_scheduled_release_at() to authenticated;

-- Round 48 — a plain, reusable "M/D/YY" date label, used by every line
-- of the release post's own schedule below.
create or replace function public.scheduled_week_date_label(d date)
returns text
language sql
immutable
as $$
  select trim(leading '0' from to_char(d, 'MM')) || '/' || trim(leading '0' from to_char(d, 'DD')) || '/' || to_char(d, 'YY');
$$;

-- Release moment: security definer (same as award_cow_champ_for_closed_
-- challenges above) so it can insert a pinned post as Doc's own admin
-- account and bypass RLS on every table it touches regardless of who (if
-- anyone) is signed in when pg_cron fires it.
create or replace function public.release_scheduled_weeks_if_due()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  w record;
  admin_id uuid;
  cow record;
  mon_wod record;
  tue_wod record;
  thu_wod record;
  fri_wod record;
  closer_idx int;
  closer text;
  wed_date date;
  wed_line text;
  wod_lines text;
  post_body text;
  v_secret text;
begin
  select id into admin_id from public.profiles where is_admin = true order by created_at asc limit 1;
  if admin_id is null then
    return;
  end if;

  for w in
    select * from public.scheduled_weeks
    where release_at <= now() and released_at is null
    order by release_at asc
  loop
    -- Round 48 — the closer rotates through a fixed 6-line library, one
    -- per real release event, wrapping after #6. Indexed by how many
    -- weeks this table has already released BEFORE this one -- a plain
    -- count of `released_at is not null` rows, read before this
    -- iteration's own `update` below marks it released -- so the
    -- rotation's whole memory is `released_at` itself, already this
    -- app's own standing idempotency flag, with nothing new to persist.
    select count(*) into closer_idx from public.scheduled_weeks where released_at is not null;
    closer := (array[
      'Start your week off strong.',
      'Never miss a Monday.',
      'The 2x Wednesday Protocol: get 2 workouts in by Wednesday. Any 2 count.',
      'See you Monday morning.',
      'The board runs on your wins. Post them.',
      'New week, clean slate. Badges reset Monday. Earn them again.'
    ])[(closer_idx % 6) + 1];

    update public.scheduled_weeks set released_at = now() where id = w.id;

    -- Mirror this week's COW into challenges — the same shape the client's
    -- own best-effort local mirror already writes for a Content-Library-
    -- published Challenge, so award_cow_champ_for_closed_challenges() (and
    -- the live leaderboard's own scoring) keep working unmodified for a
    -- scheduled-system COW too. week_start_date + 5 = Saturday of this
    -- same week; noon ET that day is always the real close instant.
    select * into cow from public.scheduled_cows where week_id = w.id;
    if cow.id is not null then
      insert into public.challenges (id, title, scoring_type, week_start, week_end)
      values (
        w.id::text,
        cow.name,
        cow.scoring_type,
        w.release_at,
        ((w.week_start_date + 5) + time '12:00') at time zone 'America/New_York'
      )
      on conflict (id) do update set
        title = excluded.title,
        scoring_type = excluded.scoring_type,
        week_start = excluded.week_start,
        week_end = excluded.week_end;
    end if;

    -- Unpin the previous auto-release post (there is at most one at a
    -- time) before inserting the new one, to stay under the 3-pin cap.
    update public.community_posts set pinned = false where is_weekly_release = true and pinned = true;

    select * into mon_wod from public.scheduled_wods where week_id = w.id and day_of_week = 'mon';
    select * into tue_wod from public.scheduled_wods where week_id = w.id and day_of_week = 'tue';
    select * into thu_wod from public.scheduled_wods where week_id = w.id and day_of_week = 'thu';
    select * into fri_wod from public.scheduled_wods where week_id = w.id and day_of_week = 'fri';

    -- Round 48 — one line per real weekday Mon-Fri, each
    -- carrying its own day name + M/D/YY date + the tappable name inside
    -- `[[`/`]]` markers (never the whole line -- see weeklyReleaseLinks.ts
    -- / WeeklyReleasePostBody.tsx's own segment parser). The Wednesday
    -- line always reads DOC'S COW, per the brief -- a scheduled week with
    -- no COW row at all (shouldn't happen in real operation) falls back
    -- to the same fixed label with no link rather than a broken line.
    wed_date := w.week_start_date + 2;
    if cow.id is not null then
      wed_line := 'WEDNESDAY ' || public.scheduled_week_date_label(wed_date) || ': DOC''S COW · [[' || cow.name || ']] (THE CHALLENGE OF THE WEEK)|cow';
    else
      wed_line := 'WEDNESDAY ' || public.scheduled_week_date_label(wed_date) || ': DOC''S COW';
    end if;

    wod_lines := '';
    if mon_wod.id is not null then
      wod_lines := wod_lines || 'MONDAY ' || public.scheduled_week_date_label(w.week_start_date) || ': [[' || mon_wod.name || ']]|wod:' || to_char(w.week_start_date, 'YYYY-MM-DD') || E'\n';
    end if;
    if tue_wod.id is not null then
      wod_lines := wod_lines || 'TUESDAY ' || public.scheduled_week_date_label(w.week_start_date + 1) || ': [[' || tue_wod.name || ']]|wod:' || to_char(w.week_start_date + 1, 'YYYY-MM-DD') || E'\n';
    end if;
    wod_lines := wod_lines || wed_line || E'\n';
    if thu_wod.id is not null then
      wod_lines := wod_lines || 'THURSDAY ' || public.scheduled_week_date_label(w.week_start_date + 3) || ': [[' || thu_wod.name || ']]|wod:' || to_char(w.week_start_date + 3, 'YYYY-MM-DD') || E'\n';
    end if;
    if fri_wod.id is not null then
      wod_lines := wod_lines || 'FRIDAY ' || public.scheduled_week_date_label(w.week_start_date + 4) || ': [[' || fri_wod.name || ']]|wod:' || to_char(w.week_start_date + 4, 'YYYY-MM-DD') || E'\n';
    end if;

    post_body := 'YOUR NEW WEEK OF WORKOUTS IS HERE' || E'\n\n' || rtrim(wod_lines, E'\n') || E'\n\n' || closer;

    insert into public.community_posts (author_id, title, body, kind, pinned, is_weekly_release)
    values (admin_id, '', post_body, 'text', true, true);

    -- Round 56 (migration_033) — the Sunday Drop email, same loop
    -- iteration, same exactly-once guarantee the post insert above
    -- already has (this whole loop body only ever runs once per week,
    -- guarded by `released_at is null` above) -- no separate idempotency
    -- flag needed. Wrapped exactly like handle_new_user()'s own dispatch:
    -- a missing pg_net/Vault setup must never roll back or interrupt the
    -- real release, which has already committed as part of this same
    -- function call by the time this runs.
    begin
      select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'db_webhook_secret';
      if v_secret is not null then
        perform net.http_post(
          url := 'https://qooezwnskaqvmquydijg.supabase.co/functions/v1/send-weekly-release-email',
          body := jsonb_build_object('week_id', w.id),
          headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret)
        );
      end if;
    exception when others then
      raise warning 'release_scheduled_weeks_if_due: could not dispatch send-weekly-release-email for week % (%)', w.id, sqlerrm;
    end;
  end loop;
end;
$$;

-- Saturday 8:00am ET, once per challenge cycle. Scoped to "the currently-
-- open cycle, inside its own last-call window" (week_end - 4h <= now() <
-- week_end) rather than a literal 8am check, so it's correct regardless of
-- how often the 15-minute cron actually lands inside that 4-hour window,
-- and never matches a long-past closed cycle (now() < week_end already
-- excludes those).
create or replace function public.post_last_call_if_due()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
  admin_id uuid;
begin
  select id into admin_id from public.profiles where is_admin = true order by created_at asc limit 1;
  if admin_id is null then
    return;
  end if;

  for c in
    select * from public.challenges
    where last_call_posted_at is null
      and now() >= week_end - interval '4 hours'
      and now() < week_end
  loop
    -- CHECKPOINT 5: claim first, atomically, checked with FOUND -- the
    -- old order posted the real LAST CALL community post FIRST, then
    -- claimed the row at the very end, so a second, overlapping cron
    -- tick over the same still-unclaimed row could post the identical
    -- LAST CALL a second time before either tick's own claim committed.
    update public.challenges set last_call_posted_at = now() where id = c.id and last_call_posted_at is null;
    if not found then
      continue;
    end if;

    insert into public.community_posts (author_id, title, body, kind, pinned)
    values (
      admin_id,
      '',
      'LAST CALL. The COW closes at noon. The leaderboard locks. Post your score or hold your peace.',
      'text',
      false
    );
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- Round 56 (migration_033): EMAIL. email_settings is the TEST/LIVE master
-- safety switch (same singleton shape as founding_fifty_settings just
-- below) -- defaults to 'test' so a fresh install can never accidentally
-- email a real member. Admin-only read/write; the two member-email-sending
-- Edge Functions read it with the service role, which bypasses RLS anyway.
-- weekly_release_email_recipients() is the one place "who gets the Sunday
-- Drop email" is decided -- see migration_033.sql's own top comment for the
-- full design and the confirmed exclusion rule.
-- ----------------------------------------------------------------------------
create extension if not exists pg_net;

create table if not exists public.email_settings (
  id int primary key default 1,
  mode text not null default 'test' check (mode in ('test', 'live')),
  constraint email_settings_singleton check (id = 1)
);

alter table public.email_settings enable row level security;

drop policy if exists "only admin can read email settings" on public.email_settings;
create policy "only admin can read email settings"
  on public.email_settings for select
  to authenticated
  using (public.is_admin(auth.uid()));

drop policy if exists "only admin can set email mode" on public.email_settings;
create policy "only admin can set email mode"
  on public.email_settings for update
  to authenticated
  using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

insert into public.email_settings (id, mode) values (1, 'test') on conflict (id) do nothing;

create or replace function public.weekly_release_email_recipients()
returns table(user_id uuid, email text, display_name text)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  select p.id, u.email, p.display_name
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.weekly_email_opt_in = true
    and not (
      exists (
        select 1 from public.class_packs cp
        where cp.user_id = p.id and cp.credits_remaining > 0 and cp.expires_at > now()
      )
      and not exists (
        select 1 from public.subscriptions s
        where s.user_id = p.id and s.status in ('trialing', 'active')
      )
    );
end;
$$;

grant execute on function public.weekly_release_email_recipients() to service_role;

-- FIX ROUND (migration_048): the resend-contact-webhook Edge Function's
-- own lookup -- Resend's webhook carries only an email, never a Supabase
-- user id, and profiles has no email column of its own. Deliberately no
-- grant to authenticated/anon -- only the webhook's own service-role
-- client ever calls this. See migration_048.sql's own comment for the
-- full reasoning (including why a webhook, not a scheduled poll).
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

grant execute on function public.find_profile_id_by_email(text) to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if not exists (select 1 from cron.job where jobname = 'release-scheduled-weeks-check') then
      perform cron.schedule(
        'release-scheduled-weeks-check',
        '*/15 * * * *',
        $cron$select public.release_scheduled_weeks_if_due();$cron$
      );
    end if;

    if not exists (select 1 from cron.job where jobname = 'post-last-call-check') then
      perform cron.schedule(
        'post-last-call-check',
        '*/15 * * * *',
        $cron$select public.post_last_call_if_due();$cron$
      );
    end if;
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- EMAIL ROUND (migration_044) -- the welcome email's own 30-minute
-- NEUTRAL fallback. See that migration's own top comment for the full
-- three-path design (the in-person door's own immediate send, stripe-
-- webhook's own CREW send, and this sweep). The vault-secret read happens
-- once, before the loop -- if it's missing, this returns immediately,
-- claiming nothing, so the next tick gets a genuine, unclaimed retry.
-- ----------------------------------------------------------------------------
create or replace function public.send_neutral_welcome_emails_if_due()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_secret text;
begin
  begin
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'db_webhook_secret';
  exception when others then
    v_secret := null;
  end;

  if v_secret is null then
    return;
  end if;

  for r in
    select p.id, u.email, p.display_name
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.welcome_sent_at is null
      and p.created_at <= now() - interval '30 minutes'
      and (p.signup_path is distinct from 'book_class')
      and not public.has_full_content_access(p.id)
  loop
    update public.profiles set welcome_sent_at = now()
    where id = r.id and welcome_sent_at is null;

    if found then
      begin
        perform net.http_post(
          url := 'https://qooezwnskaqvmquydijg.supabase.co/functions/v1/send-neutral-welcome-email',
          body := jsonb_build_object('email', r.email, 'display_name', r.display_name),
          headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret)
        );
      exception when others then
        raise warning 'send_neutral_welcome_emails_if_due: could not dispatch for % (%)', r.id, sqlerrm;
      end;
    end if;
  end loop;
end;
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if not exists (select 1 from cron.job where jobname = 'send-neutral-welcome-emails') then
      perform cron.schedule(
        'send-neutral-welcome-emails',
        '*/10 * * * *',
        $cron$select public.send_neutral_welcome_emails_if_due();$cron$
      );
    end if;
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- EMAIL ROUND (migration_046) -- the trial ending reminder's own daily
-- backstop. See that migration's own top comment for why both this and
-- the real-time customer.subscription.trial_will_end webhook case
-- (stripe-webhook/index.ts) exist, and why there is real evidence (not
-- just an inability to check) that the live Stripe dashboard isn't
-- currently subscribed to that event.
-- ----------------------------------------------------------------------------
create or replace function public.send_trial_ending_reminders_if_due()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_secret text;
begin
  begin
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'db_webhook_secret';
  exception when others then
    v_secret := null;
  end;

  if v_secret is null then
    return;
  end if;

  for r in
    select s.user_id
    from public.subscriptions s
    where s.status = 'trialing'
      and s.plan = 'monthly'
      and s.cancel_at_period_end = false
      and s.trial_reminder_sent_at is null
      and s.trial_end is not null
      and (s.trial_end at time zone 'America/New_York')::date = ((now() at time zone 'America/New_York')::date + 3)
  loop
    update public.subscriptions set trial_reminder_sent_at = now()
    where user_id = r.user_id and trial_reminder_sent_at is null;

    if found then
      begin
        perform net.http_post(
          url := 'https://qooezwnskaqvmquydijg.supabase.co/functions/v1/send-trial-reminder-email',
          body := jsonb_build_object('user_id', r.user_id),
          headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret)
        );
      exception when others then
        raise warning 'send_trial_ending_reminders_if_due: could not dispatch for % (%)', r.user_id, sqlerrm;
      end;
    end if;
  end loop;
end;
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if not exists (select 1 from cron.job where jobname = 'send-trial-ending-reminders') then
      perform cron.schedule(
        'send-trial-ending-reminders',
        '0 15 * * *',
        $cron$select public.send_trial_ending_reminders_if_due();$cron$
      );
    end if;
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- FOUNDING 50 LAUNCH OFFER
-- The first 50 online members to claim a spot during a launch window Doc
-- sets (see FOUNDING 50 LAUNCH in the admin area) get MONTHLY (ONLINE)
-- locked at $37/month instead of $57. One settings row holds the window
-- (starts_at/ends_at, both real UTC instants converted from whatever
-- Eastern-time date+time Doc enters); one row per member who's actually
-- claimed a spot — real, permanent database rows, not a number the app
-- just makes up, so the live count on the Memberships screen is always
-- exactly right no matter which device or account is looking at it.
-- ----------------------------------------------------------------------------
create table if not exists public.founding_fifty_settings (
  id int primary key default 1,
  starts_at timestamptz,
  ends_at timestamptz,
  -- Explicit master switch, independent of the dates above -- OFF (the
  -- default, so a fresh install can never accidentally launch anything)
  -- disables the entire founding experience everywhere regardless of what
  -- the dates say; ON behaves exactly as the dates/spots alone always have.
  -- See migration_022.sql.
  enabled boolean not null default false,
  constraint founding_fifty_settings_singleton check (id = 1)
);

alter table public.founding_fifty_settings enable row level security;

drop policy if exists "founding fifty settings readable by any signed-in member" on public.founding_fifty_settings;
create policy "founding fifty settings readable by any signed-in member"
  on public.founding_fifty_settings for select
  to authenticated
  using (true);

drop policy if exists "only admin can set the founding fifty launch window" on public.founding_fifty_settings;
create policy "only admin can set the founding fifty launch window"
  on public.founding_fifty_settings for update
  to authenticated
  using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

insert into public.founding_fifty_settings (id, starts_at, ends_at)
values (1, null, null)
on conflict (id) do nothing;

create table if not exists public.founding_fifty_members (
  id uuid primary key references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now()
);

alter table public.founding_fifty_members enable row level security;

drop policy if exists "founding fifty roster readable by any signed-in member" on public.founding_fifty_members;
create policy "founding fifty roster readable by any signed-in member"
  on public.founding_fifty_members for select
  to authenticated
  using (true);

-- Claiming a spot used to be a plain member-initiated insert (the original
-- launch-offer round). Once real Stripe billing exists (see the STRIPE
-- SUBSCRIPTIONS section below), claiming a spot is a side effect of a real,
-- completed Checkout at the founding price, done by the Stripe webhook
-- (service role, bypasses RLS) — never something a signed-in member's own
-- browser session can insert directly anymore. An admin can still add
-- someone by hand (e.g. comping a spot).
drop policy if exists "members can claim their own founding fifty spot" on public.founding_fifty_members;
drop policy if exists "an admin can add a founding fifty member" on public.founding_fifty_members;
create policy "an admin can add a founding fifty member"
  on public.founding_fifty_members for insert
  to authenticated
  with check (public.is_admin(auth.uid()));

-- Hard server-side cap at 50 — the app itself already stops offering the
-- card once 50 are claimed, but this guarantees it even if two members
-- somehow claim the very last spot at the same instant.
create or replace function public.enforce_founding_fifty_capacity()
returns trigger
language plpgsql
as $$
begin
  if (select count(*) from public.founding_fifty_members) >= 50 then
    raise exception 'The Founding 50 is sold out.';
  end if;
  return new;
end;
$$;

drop trigger if exists founding_fifty_capacity_check on public.founding_fifty_members;
create trigger founding_fifty_capacity_check
  before insert on public.founding_fifty_members
  for each row execute function public.enforce_founding_fifty_capacity();

-- founding_fifty_public_status(): the launch window, claimed COUNT, and the
-- enabled switch (see migration_022.sql) are public marketing facts — the
-- About page (the one screen a logged-out stranger sees) needs them to show
-- the founding offer during launch weekend, but a signed-out client can't
-- read either table above at all (both are `to authenticated` only). This
-- narrow function returns just starts_at/ends_at/claimed_count/enabled —
-- never the founding_fifty_members roster itself, so no member's name, id,
-- or join date is ever exposed to an anonymous visitor.
create or replace function public.founding_fifty_public_status()
returns table (
  starts_at timestamptz,
  ends_at timestamptz,
  claimed_count integer,
  enabled boolean
)
language sql
security definer
set search_path = public
stable
as $$
  select
    (select s.starts_at from public.founding_fifty_settings s where s.id = 1),
    (select s.ends_at from public.founding_fifty_settings s where s.id = 1),
    (select count(*)::integer from public.founding_fifty_members),
    (select s.enabled from public.founding_fifty_settings s where s.id = 1);
$$;

grant execute on function public.founding_fifty_public_status() to anon, authenticated;

-- ----------------------------------------------------------------------------
-- MESSAGE DOC — one real, private inbox thread per member
-- Scope is strictly member <-> Doc, never member <-> member. One thread per
-- member (keyed by their own id, doc_threads.member_id), holding both sides'
-- "last read" timestamps so the gold unread dot (member's MESSAGE DOC row,
-- and Doc's inbox list) is real, shared, per-account state instead of a
-- device-local guess. doc_messages holds the actual back-and-forth; a
-- member can only read/write their own thread, admin can read/write every
-- thread — exactly the same shape as every other admin-vs-member table in
-- this file.
-- ----------------------------------------------------------------------------
create table if not exists public.doc_threads (
  member_id uuid primary key references public.profiles (id) on delete cascade,
  member_last_read_at timestamptz not null default now(),
  admin_last_read_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.doc_threads enable row level security;

drop policy if exists "a member reads their own thread, admin reads every thread" on public.doc_threads;
create policy "a member reads their own thread, admin reads every thread"
  on public.doc_threads for select
  to authenticated
  using (member_id = auth.uid() or public.is_admin(auth.uid()));

drop policy if exists "a member's thread is created by themselves or by admin" on public.doc_threads;
create policy "a member's thread is created by themselves or by admin"
  on public.doc_threads for insert
  to authenticated
  with check (member_id = auth.uid() or public.is_admin(auth.uid()));

drop policy if exists "a member marks their own thread read, admin marks any thread read" on public.doc_threads;
create policy "a member marks their own thread read, admin marks any thread read"
  on public.doc_threads for update
  to authenticated
  using (member_id = auth.uid() or public.is_admin(auth.uid()))
  with check (member_id = auth.uid() or public.is_admin(auth.uid()));

create table if not exists public.doc_messages (
  id uuid primary key default gen_random_uuid(),
  -- Whose thread this belongs to — the member's own messages AND Doc's
  -- replies to them both carry this same member_id, so the whole
  -- conversation is one simple "where member_id = X" query either side.
  member_id uuid not null references public.profiles (id) on delete cascade,
  -- Who actually wrote this particular message — the member themselves, or
  -- whichever admin account replied as Doc.
  sender_id uuid not null references public.profiles (id) on delete cascade,
  body text not null default '',
  media_url text,
  media_type text check (media_type in ('image', 'video')),
  voice_url text,
  voice_duration_ms integer,
  created_at timestamptz not null default now(),
  -- CHECKPOINT 8 TUNE UP 12 (migration_061.sql): set the moment the
  -- sender's own later edit genuinely changes `body` — only the original
  -- sender may ever do this (see "the sender can edit their own message"
  -- below and enforce_doc_message_edit_rules()). Null for every message
  -- that has never been edited.
  edited_at timestamptz
);

alter table public.doc_messages enable row level security;

drop policy if exists "a member reads their own thread's messages, admin reads every thread's messages" on public.doc_messages;
create policy "a member reads their own thread's messages, admin reads every thread's messages"
  on public.doc_messages for select
  to authenticated
  using (member_id = auth.uid() or public.is_admin(auth.uid()));

-- A member can only ever post into their own thread, and only as
-- themselves — never as "Doc". An admin can post as themselves into any
-- member's thread (that's Doc replying).
drop policy if exists "members write into their own thread as themselves, admin replies into any thread" on public.doc_messages;
create policy "members write into their own thread as themselves, admin replies into any thread"
  on public.doc_messages for insert
  to authenticated
  with check (sender_id = auth.uid() and (member_id = auth.uid() or public.is_admin(auth.uid())));

drop policy if exists "the sender or admin can unsend a message" on public.doc_messages;
create policy "the sender or admin can unsend a message"
  on public.doc_messages for delete
  to authenticated
  using (sender_id = auth.uid() or public.is_admin(auth.uid()));

-- CHECKPOINT 8 TUNE UP 12 (migration_061.sql) — editing, on top of the
-- unsend above. Only the original sender may ever change their own
-- message, in either direction (member's own reply, or Doc's own reply as
-- admin editing their own words) — admin editing a MEMBER's own message is
-- deliberately never granted here, matching the brief's own scoping
-- exactly ("Members can only edit or unsend their own messages").
drop policy if exists "the sender can edit their own message" on public.doc_messages;
create policy "the sender can edit their own message"
  on public.doc_messages for update
  to authenticated
  using (sender_id = auth.uid())
  with check (sender_id = auth.uid());

-- Nothing but `body` may ever change via that policy — enforced here, not
-- just by convention, the same split every other edit-rules trigger in
-- this schema already uses.
create or replace function public.enforce_doc_message_edit_rules()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.member_id is distinct from old.member_id
     or new.sender_id is distinct from old.sender_id
     or new.media_url is distinct from old.media_url
     or new.media_type is distinct from old.media_type
     or new.voice_url is distinct from old.voice_url
     or new.voice_duration_ms is distinct from old.voice_duration_ms
     or new.created_at is distinct from old.created_at then
    raise exception 'That part of a message can never change.';
  end if;

  if new.body is distinct from old.body then
    new.edited_at := now();
  end if;

  return new;
end;
$$;

drop trigger if exists doc_messages_edit_rules on public.doc_messages;
create trigger doc_messages_edit_rules
  before update on public.doc_messages
  for each row execute function public.enforce_doc_message_edit_rules();

-- MESSAGE DOC ROUND (migration_047) -- speeds up both the per-thread
-- pagination fetch (useDocThread.ts) and the lateral join inside
-- doc_thread_summaries() just below.
create index if not exists doc_messages_member_id_created_at_idx
  on public.doc_messages (member_id, created_at desc);

-- doc_thread_summaries() -- the admin-only, lightweight thread list.
-- Returns one row per member who has ever sent or received at least one
-- message, with that thread's own real latest message and both read
-- timestamps -- everything DocsInboxScreen's list view and the hamburger
-- drawer's "DOC'S INBOX" unread dot need, computed server-side instead of
-- scanning every message in the whole table on the client. See
-- migration_047.sql's own header comment for the full reasoning.
create or replace function public.doc_thread_summaries()
returns table (
  member_id uuid,
  member_name text,
  member_avatar_url text,
  last_message_id uuid,
  last_text text,
  last_has_voice boolean,
  last_media_type text,
  last_sender_id uuid,
  last_created_at timestamptz,
  member_last_read_at timestamptz,
  admin_last_read_at timestamptz
)
language sql
security definer
set search_path = public
stable
as $$
  select
    t.member_id,
    coalesce(p.display_name, 'Member') as member_name,
    p.avatar_url as member_avatar_url,
    m.id as last_message_id,
    m.body as last_text,
    (m.voice_url is not null) as last_has_voice,
    m.media_type as last_media_type,
    m.sender_id as last_sender_id,
    m.created_at as last_created_at,
    t.member_last_read_at,
    t.admin_last_read_at
  from public.doc_threads t
  join public.profiles p on p.id = t.member_id
  join lateral (
    select dm.id, dm.body, dm.voice_url, dm.media_type, dm.sender_id, dm.created_at
    from public.doc_messages dm
    where dm.member_id = t.member_id
    order by dm.created_at desc
    limit 1
  ) m on true
  where public.is_admin(auth.uid())
  order by m.created_at desc;
$$;

grant execute on function public.doc_thread_summaries() to authenticated;

-- migration_080: new and unsent messages reach an open app live. Row level
-- security above still decides who is sent what.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'doc_messages'
  ) then
    alter publication supabase_realtime add table public.doc_messages;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- STORAGE: message-media bucket
-- Photo/video attachments and voice notes sent through MESSAGE DOC, so a
-- photo a member sends is actually visible to Doc from her own device (not
-- just a local file URI that never leaves the sender's phone). Same public-
-- read-but-owner-write shape as the avatars bucket, except "owner" here
-- means the member who owns that thread's folder OR an admin replying into
-- it — files live at "<member id>/<filename>", same folder-ownership check
-- as avatars.
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('message-media', 'message-media', true)
on conflict (id) do nothing;

drop policy if exists "message attachments are publicly viewable" on storage.objects;
create policy "message attachments are publicly viewable"
  on storage.objects for select
  to public
  using (bucket_id = 'message-media');

drop policy if exists "a member uploads into their own thread, admin uploads into any thread" on storage.objects;
create policy "a member uploads into their own thread, admin uploads into any thread"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'message-media'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin(auth.uid()))
  );

drop policy if exists "the sender or admin can delete a message attachment" on storage.objects;
create policy "the sender or admin can delete a message attachment"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'message-media'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin(auth.uid()))
  );

-- ----------------------------------------------------------------------------
-- STRIPE SUBSCRIPTIONS (ONLINE TIERS)
-- Real billing for the three ONLINE plans (Monthly $57, the Founding 50
-- rate $37, Annual $513) via Stripe Checkout + a webhook. In-person plans
-- (Monthly Unlimited, 10 Class Pack, Drop In) are untouched and stay
-- simulated — this section is online-only.
--
-- subscriptions: one row per member, the real truth about their online
-- billing. Written ONLY by the stripe-webhook Edge Function's service role
-- key, which bypasses RLS entirely — there is deliberately no write policy
-- for a signed-in member's own session below, so a member's access can
-- never change from anything other than a real Stripe event.
--
-- stripe_events: a permanent log of every webhook event received, for
-- Doc's future Command Center and for debugging — admin-readable only,
-- also service-role-write-only.
-- ----------------------------------------------------------------------------
create table if not exists public.subscriptions (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  stripe_customer_id text,
  stripe_subscription_id text,
  price_id text,
  -- 'in_person_monthly' (migration_019) is Monthly Unlimited (IN PERSON) —
  -- a real Stripe subscription exactly like the online plans, just a
  -- different price. See upsertSubscription() in the stripe-webhook Edge
  -- Function, which also keeps profiles.in_person_plan in sync for it.
  plan text check (plan in ('monthly', 'annual', 'founding', 'in_person_monthly')),
  -- Mirrors Stripe's own subscription.status values verbatim (trialing,
  -- active, past_due, canceled, incomplete, incomplete_expired, unpaid).
  status text,
  current_period_end timestamptz,
  trial_end timestamptz,
  cancel_at_period_end boolean not null default false,
  -- EMAIL ROUND (migration_046): the one permanent, append-only flag
  -- behind "exactly one trial-ending reminder per trial, ever" — never
  -- included in upsertSubscription()'s own .upsert() payload, so a later
  -- subscription-state write for this same account can never clobber it.
  -- See that migration's own top comment for why one column here is
  -- enough (has_used_trial already makes a second real trial impossible).
  trial_reminder_sent_at timestamptz,
  -- SOMBLE SWITCHOVER ROUND (migration_053): true whenever this
  -- subscription's own Stripe metadata carried switchover: 'true' at
  -- create-checkout time -- a Somble member moving over, whose "trial" is
  -- never a real trial, just a deferred first charge to their real Somble
  -- paid-through date. Set once, by upsertSubscription(), the moment the
  -- real Stripe subscription object's own metadata confirms it; every
  -- trial code path in the app (has_used_trial, the trial reminder email,
  -- every trial banner/countdown) is written to check this first and skip
  -- a switchover subscription entirely. Read-only to any client (the same
  -- "no insert/update policy for authenticated" rule as every other column
  -- on this table) -- never something a member could set for themselves.
  is_switchover boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.subscriptions enable row level security;

drop policy if exists "a member reads their own subscription, admin reads every subscription" on public.subscriptions;
create policy "a member reads their own subscription, admin reads every subscription"
  on public.subscriptions for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin(auth.uid()));

-- No insert/update/delete policy for `authenticated` at all — only the
-- Stripe webhook's service role key can ever write here.

create table if not exists public.stripe_events (
  id text primary key,
  type text not null,
  payload jsonb not null,
  received_at timestamptz not null default now()
);

alter table public.stripe_events enable row level security;

drop policy if exists "only admin can read the stripe event log" on public.stripe_events;
create policy "only admin can read the stripe event log"
  on public.stripe_events for select
  to authenticated
  using (public.is_admin(auth.uid()));

-- Same as subscriptions above: no write policy for `authenticated` — only
-- the webhook's service-role key ever inserts here. The event id itself is
-- the primary key, so a redelivered event (Stripe retries on timeout) is
-- safely ignored rather than double-processed.

-- ----------------------------------------------------------------------------
-- CLASS_PACKS (migration_019) — 10 Class Pack credits. One row per pack
-- purchased — a member can buy more than once, and the two RPCs below
-- always spend/refund against whichever of their packs expires soonest but
-- still has room. `total_credits` exists only so refund_class_pack_credit()
-- can cap a refund at this pack's own original size instead of a hardcoded
-- constant, in case a different pack size ever ships later.
-- ----------------------------------------------------------------------------
create table if not exists public.class_packs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  total_credits integer not null default 10,
  credits_remaining integer not null default 10 check (credits_remaining >= 0),
  purchased_at timestamptz not null default now(),
  expires_at timestamptz not null,
  stripe_checkout_session_id text unique,
  created_at timestamptz not null default now()
);

alter table public.class_packs enable row level security;

drop policy if exists "a member reads their own class packs" on public.class_packs;
create policy "a member reads their own class packs"
  on public.class_packs for select
  to authenticated
  using (user_id = auth.uid());

-- No insert/update/delete policy for `authenticated` at all — only the
-- Stripe webhook's service-role key ever grants a pack, and the two
-- security-definer RPCs below are the only way credits ever move, each one
-- scoped to auth.uid()'s own pack(s).

-- Spends one credit from whichever of the caller's own packs expires
-- soonest among those that still have credit left — used the moment a 10
-- Class Pack member books a class. Raises if they have no active pack with
-- credit left, so a client bug can never silently book against nothing.
create or replace function public.use_class_pack_credit()
returns table (credits_remaining integer, expires_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  target_pack_id uuid;
begin
  select cp.id into target_pack_id
  from public.class_packs cp
  where cp.user_id = auth.uid()
    and cp.credits_remaining > 0
    and cp.expires_at > now()
  order by cp.expires_at asc
  limit 1
  for update;

  if target_pack_id is null then
    raise exception 'No active class pack with credits remaining.';
  end if;

  -- The explicit table alias (not just `public.class_packs`) is required
  -- here, not stylistic — this function's RETURNS TABLE(credits_remaining,
  -- expires_at) declares OUT parameters of those exact names, which would
  -- otherwise shadow the bare column names in the SET/RETURNING clauses
  -- below and fail with "column reference is ambiguous".
  --
  -- CHECKPOINT 5: the SELECT above now locks the row (for update) --
  -- the real fix, closing a genuine race where two concurrent callers
  -- (two open tabs, a double tap) could both pass the SELECT's own
  -- credits_remaining > 0 check against the same stale row before
  -- either UPDATE ran, then both decrement unconditionally, driving the
  -- real balance negative. book_class() already uses this identical
  -- for-update lock on class_sessions for the same class of problem.
  -- The WHERE clause's own credits_remaining > 0 re-check is defense in
  -- depth on top of the lock, not the primary fix.
  return query
    update public.class_packs cp
    set credits_remaining = cp.credits_remaining - 1
    where cp.id = target_pack_id
      and cp.credits_remaining > 0
    returning cp.credits_remaining, cp.expires_at;
end;
$$;

grant execute on function public.use_class_pack_credit() to authenticated;

-- The inverse — cancelling a 10 Class Pack booking refunds the credit.
-- Silently does nothing (returns zero rows) if the caller has no pack with
-- room for a refund, rather than erroring — a cancel should never be able
-- to fail the whole action over bookkeeping.
create or replace function public.refund_class_pack_credit()
returns table (credits_remaining integer, expires_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  target_pack_id uuid;
begin
  select cp.id into target_pack_id
  from public.class_packs cp
  where cp.user_id = auth.uid()
    and cp.credits_remaining < cp.total_credits
    and cp.expires_at > now()
  order by cp.expires_at asc
  limit 1;

  if target_pack_id is null then
    return;
  end if;

  return query
    update public.class_packs cp
    set credits_remaining = least(cp.credits_remaining + 1, cp.total_credits)
    where cp.id = target_pack_id
    returning cp.credits_remaining, cp.expires_at;
end;
$$;

grant execute on function public.refund_class_pack_credit() to authenticated;

-- Round 65 (migration_035) — an admin-only starting balance, for migrating
-- existing Somble members who still have classes left on their old packs.
-- One admin-granted row per member, identified by
-- `stripe_checkout_session_id is null` (a real Stripe purchase always
-- carries a real session id) -- never ambiguous with a real purchased
-- pack, and use_class_pack_credit()/refund_class_pack_credit() above
-- already treat it exactly like one.
create or replace function public.admin_grant_class_pack_credits(p_user_id uuid, p_credits integer)
returns table (credits_remaining integer, expires_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  target_pack_id uuid;
  new_expires_at timestamptz := now() + interval '1 year';
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'FORBIDDEN';
  end if;
  if p_credits is null or p_credits < 0 then
    raise exception 'Credits must be zero or more.';
  end if;

  select cp.id into target_pack_id
  from public.class_packs cp
  where cp.user_id = p_user_id
    and cp.stripe_checkout_session_id is null;

  if target_pack_id is null then
    insert into public.class_packs (user_id, total_credits, credits_remaining, purchased_at, expires_at, stripe_checkout_session_id)
    values (p_user_id, p_credits, p_credits, now(), new_expires_at, null)
    returning id into target_pack_id;
  else
    update public.class_packs cp
    set total_credits = p_credits, credits_remaining = p_credits, expires_at = new_expires_at
    where cp.id = target_pack_id;
  end if;

  return query
    select cp.credits_remaining, cp.expires_at
    from public.class_packs cp
    where cp.id = target_pack_id;
end;
$$;

grant execute on function public.admin_grant_class_pack_credits(uuid, integer) to authenticated;

-- ----------------------------------------------------------------------------
-- SWITCHOVER_LIST (migration_053) — the SOMBLE SWITCHOVER ROUND's own
-- admin-maintained roster of Doc's 39 in-person Monthly Unlimited members
-- and 21 class-pack holders moving over from Somble. See migration_053.sql
-- for the full design rationale (why email is always stored lowercased,
-- the matching precedence every function below shares, and why signup
-- status is computed live rather than stored).
-- ----------------------------------------------------------------------------
create table if not exists public.switchover_list (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  name text not null,
  type text not null check (type in ('monthly', 'class_pack')),
  paid_through date,
  discount text not null default 'none' check (discount in ('none', 'family', 'hybrid')),
  credits integer,
  linked_user_id uuid references public.profiles (id) on delete set null,
  done boolean not null default false,
  done_at timestamptz,
  -- When Doc ticked that he cancelled this person's old Somble plan (migration_078).
  somble_cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists switchover_list_email_type_idx
  on public.switchover_list (email, type);

alter table public.switchover_list enable row level security;

drop policy if exists "admin manages switchover list" on public.switchover_list;
create policy "admin manages switchover list"
  on public.switchover_list for all
  to authenticated
  using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

create or replace function public.admin_switchover_status()
returns table (
  id uuid,
  email text,
  name text,
  type text,
  paid_through date,
  discount text,
  credits integer,
  linked_user_id uuid,
  linked_display_name text,
  done boolean,
  done_at timestamptz,
  created_at timestamptz,
  signup_status text,
  somble_cancelled_at timestamptz
)
language sql
security definer
set search_path = public
stable
as $$
  select
    sl.id,
    sl.email,
    sl.name,
    sl.type,
    sl.paid_through,
    sl.discount,
    sl.credits,
    sl.linked_user_id,
    lp.display_name as linked_display_name,
    sl.done,
    sl.done_at,
    sl.created_at,
    case
      when sl.done then 'done'
      when sl.linked_user_id is not null then 'signed_up'
      when exists (select 1 from auth.users u where lower(u.email) = sl.email) then 'signed_up'
      else 'not_signed_up'
    end as signup_status,
    sl.somble_cancelled_at
  from public.switchover_list sl
  left join public.profiles lp on lp.id = sl.linked_user_id
  where public.is_admin(auth.uid())
  order by sl.created_at asc;
$$;

grant execute on function public.admin_switchover_status() to authenticated;

create or replace function public.admin_switchover_replace_pending(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
  v_ticks jsonb;
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'FORBIDDEN';
  end if;

  -- The rows below are replaced, so Doc's own SOMBLE CANCELLED ticks are
  -- remembered first and put back on the same email and type.
  select coalesce(jsonb_agg(jsonb_build_object('email', email, 'type', type, 'at', somble_cancelled_at)), '[]'::jsonb)
  into v_ticks
  from public.switchover_list
  where done = false and somble_cancelled_at is not null;

  delete from public.switchover_list where done = false;

  insert into public.switchover_list (email, name, type, paid_through, discount, credits)
  select
    lower(trim(r ->> 'email')),
    trim(r ->> 'name'),
    r ->> 'type',
    case when coalesce(r ->> 'paid_through', '') <> '' then (r ->> 'paid_through')::date else null end,
    coalesce(r ->> 'discount', 'none'),
    case when coalesce(r ->> 'credits', '') <> '' then (r ->> 'credits')::integer else null end
  from jsonb_array_elements(p_rows) as r
  on conflict (email, type) do update set
    name = excluded.name,
    paid_through = excluded.paid_through,
    discount = excluded.discount,
    credits = excluded.credits,
    updated_at = now()
  where switchover_list.done = false;

  update public.switchover_list sl
  set somble_cancelled_at = (t ->> 'at')::timestamptz
  from jsonb_array_elements(v_ticks) as t
  where sl.email = t ->> 'email' and sl.type = t ->> 'type' and sl.somble_cancelled_at is null;

  select count(*) into v_count from public.switchover_list where done = false;
  return v_count;
end;
$$;

grant execute on function public.admin_switchover_replace_pending(jsonb) to authenticated;

-- Doc's own tick for "I cancelled this person's old Somble plan" (migration_078).
-- Nothing else reads it.
create or replace function public.admin_switchover_set_somble_cancelled(p_row_id uuid, p_cancelled boolean)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_at timestamptz;
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'FORBIDDEN';
  end if;

  update public.switchover_list
  set somble_cancelled_at = case when p_cancelled then coalesce(somble_cancelled_at, now()) end
  where id = p_row_id
  returning somble_cancelled_at into v_at;
  if not found then
    raise exception 'NOT_FOUND';
  end if;
  return v_at;
end;
$$;

revoke execute on function public.admin_switchover_set_somble_cancelled(uuid, boolean) from public, anon;
grant execute on function public.admin_switchover_set_somble_cancelled(uuid, boolean) to authenticated;

-- Shared grant logic for a class_pack row -- not granted to
-- authenticated/anon at all, reachable only via a function-to-function
-- call from inside another SECURITY DEFINER function (same
-- not-exposed-over-PostgREST shape as _promote_waitlist_spend_pack_credit,
-- migration_023).
create or replace function public._switchover_grant_class_pack(p_row_id uuid, p_target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_credits integer;
  v_active_pack_id uuid;
  v_new_expires_at timestamptz := now() + interval '1 year';
begin
  -- CHECKPOINT 5: claim the row FIRST, atomically, before granting any
  -- credit -- the old order (check done = false, THEN grant credits,
  -- THEN mark done = true at the very end) let two concurrent calls for
  -- the same row both pass the initial check and both grant a free
  -- class pack before either one's own final claim update ran. This one
  -- guarded UPDATE is both the check and the claim -- only the call that
  -- actually flips done false -> true (confirmed by v_credits coming
  -- back non-null) ever touches class_packs at all.
  update public.switchover_list
  set done = true, done_at = now(), linked_user_id = p_target_user_id, updated_at = now()
  where id = p_row_id and type = 'class_pack' and done = false
  returning credits into v_credits;

  if v_credits is null then
    return;
  end if;

  select cp.id into v_active_pack_id
  from public.class_packs cp
  where cp.user_id = p_target_user_id
    and cp.credits_remaining > 0
    and cp.expires_at > now()
  order by cp.expires_at asc
  limit 1
  for update;

  if v_active_pack_id is not null then
    update public.class_packs
    set credits_remaining = credits_remaining + v_credits,
        total_credits = total_credits + v_credits
    where id = v_active_pack_id;
  else
    insert into public.class_packs (user_id, total_credits, credits_remaining, purchased_at, expires_at, stripe_checkout_session_id)
    values (p_target_user_id, v_credits, v_credits, now(), v_new_expires_at, null);
  end if;
end;
$$;

create or replace function public.switchover_claim_class_pack_for_me()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_row_id uuid;
begin
  if auth.uid() is null then
    return;
  end if;

  select lower(email) into v_email from auth.users where id = auth.uid();
  if v_email is null then
    return;
  end if;

  select id into v_row_id
  from public.switchover_list
  where type = 'class_pack'
    and done = false
    and (linked_user_id = auth.uid() or (linked_user_id is null and email = v_email))
  limit 1;

  if v_row_id is not null then
    perform public._switchover_grant_class_pack(v_row_id, auth.uid());
  end if;
end;
$$;

grant execute on function public.switchover_claim_class_pack_for_me() to authenticated;

create or replace function public.admin_switchover_link(p_row_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type text;
  v_done boolean;
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'FORBIDDEN';
  end if;

  select type, done into v_type, v_done from public.switchover_list where id = p_row_id;
  if v_type is null then
    raise exception 'NOT_FOUND';
  end if;
  if v_done then
    raise exception 'ALREADY_DONE';
  end if;

  update public.switchover_list set linked_user_id = p_user_id, updated_at = now() where id = p_row_id;

  if v_type = 'class_pack' then
    perform public._switchover_grant_class_pack(p_row_id, p_user_id);
  end if;
end;
$$;

grant execute on function public.admin_switchover_link(uuid, uuid) to authenticated;

create or replace function public.switchover_find_match_for_me(p_type text)
returns table (id uuid, paid_through_noon_et timestamptz, discount text, credits integer)
language sql
security definer
set search_path = public
stable
as $$
  select
    sl.id,
    case when sl.paid_through is not null
      then (sl.paid_through + time '12:00') at time zone 'America/New_York'
      else null
    end as paid_through_noon_et,
    sl.discount,
    sl.credits
  from public.switchover_list sl
  join auth.users u on u.id = auth.uid()
  where sl.type = p_type
    and sl.done = false
    and (sl.linked_user_id = auth.uid() or (sl.linked_user_id is null and sl.email = lower(u.email)))
  limit 1;
$$;

grant execute on function public.switchover_find_match_for_me(text) to authenticated;

-- ----------------------------------------------------------------------------
-- IN_PERSON_PURCHASES (migration_019) — the webhook's confirmation record
-- for a one-time in-person purchase (10 Class Pack or Drop In), keyed by
-- the Stripe Checkout Session id (not the event id — session id is what
-- the browser's own success redirect carries back, and what the client
-- polls for). Also Doc's own audit trail of every in-person one-time sale,
-- same spirit as stripe_events above.
-- ----------------------------------------------------------------------------
create table if not exists public.in_person_purchases (
  id text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  plan text not null check (plan in ('ten_pack', 'drop_in')),
  amount_cents integer,
  created_at timestamptz not null default now()
);

alter table public.in_person_purchases enable row level security;

drop policy if exists "a member reads their own in-person purchases" on public.in_person_purchases;
create policy "a member reads their own in-person purchases"
  on public.in_person_purchases for select
  to authenticated
  using (user_id = auth.uid());

-- No write policy for `authenticated` — only the webhook's service-role key
-- ever inserts here, same convention as stripe_events/subscriptions above.

-- admin_list_members(): the one call Member Manager needs for its full
-- roster in a single round trip — profile fields, the member's real email
-- (profiles never stores email; only auth.users does, which an ordinary
-- signed-in client can't query directly), their Founding 50 membership, and
-- their real online subscription row, all joined together. Security
-- definer so it can read auth.users, but it enforces its own admin check
-- inside rather than relying on RLS, and returns zero rows for anyone who
-- isn't an admin — never an error a non-admin caller could use to probe for
-- admin-only data.
create or replace function public.admin_list_members()
returns table (
  id uuid,
  display_name text,
  email text,
  how_train text,
  in_person_plan text,
  is_admin boolean,
  created_at timestamptz,
  founding_member boolean,
  sub_status text,
  sub_plan text,
  sub_current_period_end timestamptz,
  sub_trial_end timestamptz,
  sub_cancel_at_period_end boolean,
  group_chat_muted boolean,
  legacy_starting_count integer,
  -- Round 65 (migration_035) -- the real balance on this member's own
  -- admin-granted class-pack row (stripe_checkout_session_id is null),
  -- 0 if they've never had one granted. Lets Member Manager's own input
  -- field prefill with the real saved number, the same convention
  -- legacy_starting_count already established.
  pack_credits_remaining integer
)
language sql
security definer
set search_path = public
stable
as $$
  select
    p.id,
    p.display_name,
    u.email,
    p.how_train,
    p.in_person_plan,
    p.is_admin,
    p.created_at,
    (f.id is not null) as founding_member,
    s.status,
    s.plan,
    s.current_period_end,
    s.trial_end,
    s.cancel_at_period_end,
    p.group_chat_muted,
    p.legacy_starting_count,
    coalesce(gp.credits_remaining, 0) as pack_credits_remaining
  from public.profiles p
  join auth.users u on u.id = p.id
  left join public.founding_fifty_members f on f.id = p.id
  left join public.subscriptions s on s.user_id = p.id
  left join (
    select cp.user_id, cp.credits_remaining
    from public.class_packs cp
    where cp.stripe_checkout_session_id is null
  ) gp on gp.user_id = p.id
  where public.is_admin(auth.uid())
  order by p.created_at asc;
$$;

grant execute on function public.admin_list_members() to authenticated;

-- ----------------------------------------------------------------------------
-- STORAGE: avatars bucket
-- Judgment call: the bucket is public for *viewing* (a plain image URL, the
-- same approach essentially every app takes for profile photos, and it
-- avoids every avatar everywhere in the app needing a refreshed signed URL)
-- — but only the owner can ever upload, replace, or delete their own photo,
-- enforced below. Files are stored as "<user id>/<filename>" so ownership
-- can be checked directly from the path.
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do nothing;

drop policy if exists "avatar images are publicly viewable" on storage.objects;
create policy "avatar images are publicly viewable"
  on storage.objects for select
  to public
  using (bucket_id = 'avatars');

drop policy if exists "members can upload their own avatar" on storage.objects;
create policy "members can upload their own avatar"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "members can replace their own avatar" on storage.objects;
create policy "members can replace their own avatar"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "members can delete their own avatar" on storage.objects;
create policy "members can delete their own avatar"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- ----------------------------------------------------------------------------
-- DOC'S GROUP CHAT
-- One shared, live group chat for the whole paid membership (migration_012),
-- updated by migration_013. WHO CAN USE IT: exactly the members
-- MembershipContext's `fullContentAccess` already treats as full access —
-- admin, an active trial, or any paying plan (online monthly/annual/
-- founding, or in-person Monthly Unlimited). `has_group_chat_access` mirrors
-- that exact rule in SQL so access is enforced by RLS, not just hidden in
-- the UI.
-- ----------------------------------------------------------------------------
create or replace function public.has_group_chat_access(uid uuid)
returns boolean
language sql
stable
as $$
  select
    public.is_admin(uid)
    or exists (
      select 1 from public.profiles p
      where p.id = uid and p.in_person_plan = 'monthly_unlimited'
    )
    or exists (
      select 1 from public.subscriptions s
      where s.user_id = uid and s.status in ('trialing', 'active')
    );
$$;

create or replace function public.is_group_chat_muted(uid uuid)
returns boolean
language sql
stable
as $$
  select coalesce((select p.group_chat_muted from public.profiles p where p.id = uid), false);
$$;

-- Messages: text, an optional photo or video, or both. No titles, no
-- threads, no editing — a message can only ever be soft-deleted (the
-- `deleted` flag), never changed, enforced below by a trigger (RLS alone
-- can't express "this column only"). Was photo_url-only (text, no type)
-- until migration_014.sql renamed it and added media_type — same shape as
-- community_posts.media_url/media_type and doc_messages.media_url/media_type.
create table if not exists public.group_chat_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles (id) on delete cascade,
  body text not null default '',
  media_url text,
  -- 'gif' added by migration_017.sql — a GIF message's media_url is
  -- GIPHY's own CDN URL, never a Supabase Storage path (GIPHY's terms
  -- prohibit rehosting their media), so nothing is ever uploaded for it.
  media_type text check (media_type in ('image', 'video', 'gif')),
  -- A lightweight poster frame for a video message, captured client-side
  -- at send time and uploaded alongside the video (migration_015.sql) —
  -- the message list renders only this, never the video file itself,
  -- until a member taps through to play it. Null for a photo message (the
  -- photo is its own thumbnail) or a video sent before this column existed.
  thumbnail_url text,
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  -- PERFORMANCE ROUND (migration_045.sql): the real dimensions of a
  -- photo/video's uploaded media, captured client-side at send time, so
  -- the message list can reserve its exact box before the image itself
  -- loads. Null for a GIF (GIPHY's own CDN URL, never uploaded through
  -- this app) and for any message sent before this column existed --
  -- both fall back to the app's original fixed-square box.
  media_width integer,
  media_height integer,
  -- CHECKPOINT 8 TUNE UP 12 (migration_061.sql): set the moment the
  -- sender's own later edit genuinely changes `body` — never touched by a
  -- soft delete (the `deleted` flip alone), and never settable by anyone
  -- but the sender (see enforce_group_chat_message_edit_rules() below).
  -- Null for every message that has never been edited.
  edited_at timestamptz
);

create index if not exists group_chat_messages_created_at_idx
  on public.group_chat_messages (created_at desc);

alter table public.group_chat_messages enable row level security;

drop policy if exists "paid, trial, and admin members can read group chat messages" on public.group_chat_messages;
create policy "paid, trial, and admin members can read group chat messages"
  on public.group_chat_messages for select
  to authenticated
  using (public.has_group_chat_access(auth.uid()));

drop policy if exists "paid or trial members post as themselves, muted members cannot post" on public.group_chat_messages;
create policy "paid or trial members post as themselves, muted members cannot post"
  on public.group_chat_messages for insert
  to authenticated
  with check (
    sender_id = auth.uid()
    and public.has_group_chat_access(auth.uid())
    and not public.is_group_chat_muted(auth.uid())
  );

drop policy if exists "own message or admin can soft delete" on public.group_chat_messages;
create policy "own message or admin can soft delete"
  on public.group_chat_messages for update
  to authenticated
  using (sender_id = auth.uid() or public.is_admin(auth.uid()))
  with check (sender_id = auth.uid() or public.is_admin(auth.uid()));

-- A member can delete their own message; admin can delete any message —
-- "delete" is always this soft-delete update, never a real DELETE (no
-- delete policy exists below, so an actual DELETE is rejected outright).
-- CHECKPOINT 8 TUNE UP 12 (migration_061.sql) added real editing on top
-- of that: the sender — never admin, on their own behalf only — may now
-- also change `body`, stamping edited_at the moment it genuinely does.
-- Nothing else about a message may ever change, a deleted message can't be
-- undeleted, and an already-deleted message can't be edited either.
create or replace function public.enforce_group_chat_message_edit_rules()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.sender_id is distinct from old.sender_id
     or new.media_url is distinct from old.media_url
     or new.media_type is distinct from old.media_type
     or new.thumbnail_url is distinct from old.thumbnail_url
     or new.created_at is distinct from old.created_at then
    raise exception 'That part of a group chat message can never change.';
  end if;

  if old.deleted and not new.deleted then
    raise exception 'A deleted group chat message cannot be restored.';
  end if;

  if new.body is distinct from old.body then
    if old.deleted then
      raise exception 'A deleted group chat message cannot be edited.';
    end if;
    if auth.uid() is distinct from old.sender_id then
      raise exception 'Only the sender can edit a group chat message.';
    end if;
    new.edited_at := now();
  end if;

  return new;
end;
$$;

drop trigger if exists group_chat_messages_delete_only on public.group_chat_messages;
drop trigger if exists group_chat_messages_edit_rules on public.group_chat_messages;
create trigger group_chat_messages_edit_rules
  before update on public.group_chat_messages
  for each row execute function public.enforce_group_chat_message_edit_rules();

-- Reactions: the same 4-emoji set as the Community feed (🤙 shaka, 🔥 fire,
-- 💪 flex, ❤️ heart — see REACTION_EMOJIS in CommunityContext.tsx). A
-- member can place at most one of each emoji on a given message (the unique
-- constraint below is what toggling on the client relies on) and can only
-- ever remove their own reaction. Originally shipped (migration_012) as a
-- single undifferentiated "cheer"; migration_013 added the `emoji` column
-- and widened the unique constraint from (message_id, member_id) to
-- (message_id, member_id, emoji) — this table definition is that end state.
create table if not exists public.group_chat_cheers (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.group_chat_messages (id) on delete cascade,
  member_id uuid not null references public.profiles (id) on delete cascade,
  emoji text not null default '🤙',
  created_at timestamptz not null default now(),
  unique (message_id, member_id, emoji)
);

create index if not exists group_chat_cheers_message_id_idx
  on public.group_chat_cheers (message_id);

alter table public.group_chat_cheers enable row level security;

drop policy if exists "paid, trial, and admin members can read cheers" on public.group_chat_cheers;
create policy "paid, trial, and admin members can read cheers"
  on public.group_chat_cheers for select
  to authenticated
  using (public.has_group_chat_access(auth.uid()));

-- Reacting is allowed even while muted — muting only turns off posting
-- messages. Blocked on an already-deleted message (nothing to react to).
drop policy if exists "members can cheer a message as themselves" on public.group_chat_cheers;
create policy "members can cheer a message as themselves"
  on public.group_chat_cheers for insert
  to authenticated
  with check (
    member_id = auth.uid()
    and public.has_group_chat_access(auth.uid())
    and exists (
      select 1 from public.group_chat_messages m
      where m.id = message_id and not m.deleted
    )
  );

drop policy if exists "members can remove their own cheer" on public.group_chat_cheers;
create policy "members can remove their own cheer"
  on public.group_chat_cheers for delete
  to authenticated
  using (member_id = auth.uid());

-- Pinned prompt: one settings row (same singleton-row pattern as
-- founding_fifty_settings) holding the single admin-set prompt shown
-- pinned under the chat header. Null/blank means "nothing pinned."
create table if not exists public.group_chat_settings (
  id int primary key default 1,
  pinned_prompt text,
  updated_at timestamptz not null default now(),
  constraint group_chat_settings_singleton check (id = 1)
);

alter table public.group_chat_settings enable row level security;

drop policy if exists "paid, trial, and admin members can read the pinned prompt" on public.group_chat_settings;
create policy "paid, trial, and admin members can read the pinned prompt"
  on public.group_chat_settings for select
  to authenticated
  using (public.has_group_chat_access(auth.uid()));

drop policy if exists "only admin can set or clear the pinned prompt" on public.group_chat_settings;
create policy "only admin can set or clear the pinned prompt"
  on public.group_chat_settings for update
  to authenticated
  using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

insert into public.group_chat_settings (id, pinned_prompt)
values (1, null)
on conflict (id) do nothing;

-- STORAGE: group-chat-media bucket — same public-read / owner-write shape
-- as avatars and message-media. file_size_limit (migration_016.sql) caps a
-- single upload at Supabase's current plan maximum (50MB) explicitly,
-- instead of relying solely on the platform's own enforcement — keep in
-- sync with MAX_GROUP_CHAT_UPLOAD_BYTES in src/lib/useGroupChat.ts.
insert into storage.buckets (id, name, public, file_size_limit)
values ('group-chat-media', 'group-chat-media', true, 52428800)
on conflict (id) do nothing;

drop policy if exists "group chat photos are publicly viewable" on storage.objects;
create policy "group chat photos are publicly viewable"
  on storage.objects for select
  to public
  using (bucket_id = 'group-chat-media');

drop policy if exists "a member with chat access uploads into their own folder" on storage.objects;
create policy "a member with chat access uploads into their own folder"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'group-chat-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.has_group_chat_access(auth.uid())
    and not public.is_group_chat_muted(auth.uid())
  );

drop policy if exists "the uploader or admin can delete a group chat photo" on storage.objects;
create policy "the uploader or admin can delete a group chat photo"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'group-chat-media'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin(auth.uid()))
  );

-- Unread badge (migration_016.sql): one row per member holding only when
-- they last read the chat — the unread COUNT itself is never stored
-- anywhere, it's computed client-side each time as "messages newer than my
-- last_read_at, not mine, not deleted" (see GroupChatUnreadContext.tsx).
-- Written both when a member opens the chat and again on every new message
-- that arrives while they're actively viewing it, so last_read_at never
-- falls behind what they've actually seen even if the tab closes abruptly.
-- A member with no row yet is treated as having read nothing.
create table if not exists public.group_chat_reads (
  member_id uuid primary key references public.profiles (id) on delete cascade,
  last_read_at timestamptz not null default now()
);

alter table public.group_chat_reads enable row level security;

drop policy if exists "members read only their own read position" on public.group_chat_reads;
create policy "members read only their own read position"
  on public.group_chat_reads for select
  to authenticated
  using (member_id = auth.uid());

drop policy if exists "members insert only their own read position" on public.group_chat_reads;
create policy "members insert only their own read position"
  on public.group_chat_reads for insert
  to authenticated
  with check (member_id = auth.uid() and public.has_group_chat_access(auth.uid()));

drop policy if exists "members update only their own read position" on public.group_chat_reads;
create policy "members update only their own read position"
  on public.group_chat_reads for update
  to authenticated
  using (member_id = auth.uid())
  with check (member_id = auth.uid());

-- REALTIME — turn on live postgres_changes delivery for new/deleted
-- messages, reaction counts, and (scoped to just the signed-in member's own
-- row via a client-side `filter`) their own `group_chat_muted` flag,  so
-- muting takes effect without a refresh. `alter publication ... add table`
-- errors if the table is already a member, so this is guarded to stay safe
-- to re-run.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'group_chat_messages'
  ) then
    alter publication supabase_realtime add table public.group_chat_messages;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'group_chat_cheers'
  ) then
    alter publication supabase_realtime add table public.group_chat_cheers;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'profiles'
  ) then
    alter publication supabase_realtime add table public.profiles;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- CLASS BOOKING (migration_023) — real, server-backed class booking,
-- replacing the device-local ClassSignUpContext demo, plus DOWNBEACH
-- PILATES WITH MARINA, a new $20 paid guest class.
-- ----------------------------------------------------------------------------
-- ----------------------------------------------------------------------------
-- CLASS_TEMPLATES — the weekly recipe class_sessions are generated from.
-- Mirrors src/data/schedule.ts's real class names exactly (Dawn Patrol is
-- the 5:30 AM name only; every 9:30 AM MWF/TTh class is Yawn Patrol) plus
-- the new Wednesday 8:30 AM Pilates guest class. `weekdays` uses the same
-- 0=Sunday..6=Saturday convention Postgres's own extract(dow from ...)
-- already uses, so session generation below needs no index translation.
-- `default_capacity` is the one admin-editable control for "Doc's classes
-- default to a cap of 50" (the room's real maximum — migration_024 bumped
-- this up from an initial 30), editable per class by admin — editing it
-- (admin_update_template_capacity, below) cascades to every
-- not-yet-happened class_sessions row for that class_key, not just future
-- generations, so a capacity bump takes effect
-- immediately on the whole visible booking window. Downbeach Pilates's own
-- class_type reads 'Group Mat Pilates' (migration_025 renamed it from the
-- original 'Pilates') — the class NAME ("Downbeach Pilates with Marina")
-- is a separate column and is untouched.
-- ----------------------------------------------------------------------------
create table if not exists public.class_templates (
  class_key text primary key,
  class_name text not null,
  class_type text not null check (class_type in ('Kettlebell Strength', 'Kettlebell Cardio', 'Hybrid', 'Group Mat Pilates')),
  start_time_local time not null,
  weekdays smallint[] not null,
  default_capacity integer,
  is_guest_class boolean not null default false,
  price_cents integer,
  stripe_price_id text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.class_templates enable row level security;

drop policy if exists "anyone signed in reads class templates" on public.class_templates;
create policy "anyone signed in reads class templates"
  on public.class_templates for select
  to authenticated
  using (true);

-- No write policy for `authenticated` at all — only admin_update_template_capacity()
-- below (security definer, self-checks admin) ever writes here.

insert into public.class_templates (class_key, class_name, class_type, start_time_local, weekdays, default_capacity, is_guest_class, price_cents, stripe_price_id)
values
  ('mwf-530a', 'Dawn Patrol', 'Kettlebell Strength', time '05:30', array[1,3,5]::smallint[], 50, false, null, null),
  ('mwf-930a', 'Yawn Patrol', 'Kettlebell Strength', time '09:30', array[1,3,5]::smallint[], 50, false, null, null),
  ('tth-930a', 'Yawn Patrol', 'Kettlebell Cardio', time '09:30', array[2,4]::smallint[], 50, false, null, null),
  ('sat-815a', 'The Saturday Special', 'Hybrid', time '08:15', array[6]::smallint[], 50, false, null, null),
  ('pilates-wed-830a', 'Downbeach Pilates with Marina', 'Group Mat Pilates', time '08:30', array[3]::smallint[], null, true, 2000, 'price_1Uk6LwGXGEukyyoosqZ5D0QG')
on conflict (class_key) do nothing;

-- ----------------------------------------------------------------------------
-- CLASS_SESSIONS — real, bookable instances generated from class_templates.
-- `start_at` is a generated column computed from the session's own calendar
-- date + the template's Eastern wall-clock time, using Postgres's native
-- `AT TIME ZONE` conversion (correct across DST automatically, via the
-- system zoneinfo database) — simpler and more robust than replicating the
-- app's own JS-side fixed-point correction (etWallTimeToUTC in
-- challengeSchedule.ts) in SQL, since Postgres already has a real
-- timezone-aware timestamp type the JS Date object lacks.
-- `capacity` is a SNAPSHOT of the template's default_capacity at the moment
-- this row was generated (or last cascaded by admin_update_template_capacity)
-- — null means uncapped (Pilates).
-- ----------------------------------------------------------------------------
create table if not exists public.class_sessions (
  id uuid primary key default gen_random_uuid(),
  class_key text not null references public.class_templates (class_key),
  session_date date not null,
  start_time_local time not null,
  start_at timestamptz generated always as (
    ((session_date::timestamp + start_time_local) at time zone 'America/New_York')
  ) stored,
  class_name text not null,
  class_type text not null,
  location_name text not null default 'Dr. John W. Holland Boathouse',
  capacity integer,
  is_guest_class boolean not null default false,
  price_cents integer,
  stripe_price_id text,
  created_at timestamptz not null default now(),
  unique (class_key, session_date)
);

create index if not exists class_sessions_session_date_idx on public.class_sessions (session_date);

alter table public.class_sessions enable row level security;

drop policy if exists "anyone signed in reads class sessions" on public.class_sessions;
create policy "anyone signed in reads class sessions"
  on public.class_sessions for select
  to authenticated
  using (true);

-- No write policy for `authenticated` — only ensure_class_sessions() and
-- admin_update_template_capacity() (both security definer) ever write here.

-- ----------------------------------------------------------------------------
-- CLASS_BOOKINGS — the real booking record. `payment_method` is how THIS
-- SPECIFIC booking was paid for, recorded at booking time — refunding on
-- cancel reads this column, never "does the member currently hold an
-- active pack" (the local ClassSignUpContext-era app's own cancel handler
-- did the latter, which could wrongly refund a pack credit for a booking
-- that was never paid with one — class_bookings.payment_method is the
-- single source of truth that makes this correct by construction).
-- The partial unique index on `payment_method = 'first_class_free'` means
-- nobody can hold two free first classes at once, even from two devices at
-- the same moment. A cancelled one does not count (migration_068), so a first
-- timer who cancels before class gets it back. cancel_class_booking() refuses
-- a class that has started, or somebody could take the free class, cancel it
-- afterwards and take another.
-- ----------------------------------------------------------------------------
create table if not exists public.class_bookings (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.class_sessions (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'booked' check (status in ('booked', 'cancelled')),
  payment_method text not null check (payment_method in ('unlimited', 'pack_credit', 'drop_in_paid', 'first_class_free', 'pilates_paid')),
  stripe_checkout_session_id text,
  booked_at timestamptz not null default now(),
  cancelled_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists class_bookings_one_active_per_session_idx
  on public.class_bookings (session_id, user_id)
  where status = 'booked';

create unique index if not exists class_bookings_one_first_class_free_held_idx
  on public.class_bookings (user_id)
  where payment_method = 'first_class_free' and status = 'booked';
drop index if exists public.class_bookings_one_first_class_free_ever_idx;

create index if not exists class_bookings_session_id_idx on public.class_bookings (session_id) where status = 'booked';

alter table public.class_bookings enable row level security;

drop policy if exists "a member reads their own bookings, admin reads all" on public.class_bookings;
create policy "a member reads their own bookings, admin reads all"
  on public.class_bookings for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin(auth.uid()));

-- No write policy for `authenticated` — every write goes through
-- book_class()/cancel_class_booking() (security definer), same convention
-- as class_packs/in_person_purchases above.

-- ----------------------------------------------------------------------------
-- CLASS_WAITLIST — Monthly Unlimited members and pack holders only (per the
-- brief: drop-in/Pilates guests pay at booking time, so auto-charging a
-- card on promotion isn't acceptable and they never get offered this).
-- No stored `position` column — a waitlist's own `created_at` order IS its
-- position, read via row_number() at query time (admin_class_waitlist
-- below), so there's no renumbering to maintain when someone is promoted
-- or leaves.
--
-- ROUND 25: dormant. Owner decision removed the waitlist app-wide — a full
-- class is now a dead end, not a flow — so nothing in the app reads or
-- writes this table or its functions (join_waitlist, leave_waitlist,
-- _promote_waitlist_spend_pack_credit, admin_class_waitlist) anymore. Left
-- in place rather than dropped, same as any other dormant table in this
-- schema; see AGENTS.md's "Round 25" section for the full writeup.
-- ----------------------------------------------------------------------------
create table if not exists public.class_waitlist (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.class_sessions (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  payment_method text not null check (payment_method in ('unlimited', 'pack_credit')),
  status text not null default 'waiting' check (status in ('waiting', 'promoted', 'left')),
  created_at timestamptz not null default now()
);

create unique index if not exists class_waitlist_one_active_per_session_idx
  on public.class_waitlist (session_id, user_id)
  where status = 'waiting';

alter table public.class_waitlist enable row level security;

drop policy if exists "a member reads their own waitlist entries, admin reads all" on public.class_waitlist;
create policy "a member reads their own waitlist entries, admin reads all"
  on public.class_waitlist for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin(auth.uid()));

-- ----------------------------------------------------------------------------
-- CLASS_BOOKING_SETTINGS — one row, admin-only (not even member-readable —
-- the UI shows a flat "6 hour cancellation window" policy line as static
-- copy regardless of this flag; this is purely the server-side enforcement
-- switch). Defaults to the forgiving direction the brief asks for: the
-- cutoff is never actually enforced yet (cancel_class_booking always
-- succeeds and refunds) — flipping `enforce_cutoff` to true later turns on
-- real enforcement with no further migration needed.
-- ----------------------------------------------------------------------------
create table if not exists public.class_booking_settings (
  id integer primary key default 1,
  enforce_cutoff boolean not null default false,
  cutoff_hours integer not null default 6,
  constraint class_booking_settings_singleton check (id = 1)
);

insert into public.class_booking_settings (id) values (1) on conflict (id) do nothing;

alter table public.class_booking_settings enable row level security;

drop policy if exists "admin reads and writes booking settings" on public.class_booking_settings;
create policy "admin reads and writes booking settings"
  on public.class_booking_settings for all
  to authenticated
  using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

-- ----------------------------------------------------------------------------
-- IN_PERSON_PURCHASES widening — Pilates is a third one-time-payment plan
-- alongside ten_pack/drop_in. `class_session_id`/`booking_error` let a
-- webhook-side booking failure (class somehow full by the time payment
-- confirmed, or any other write error) stay VISIBLE in admin rather than
-- silently lost — "A paid checkout with no booking (webhook failure) must
-- be visible in admin rather than silently lost," per the brief.
-- ----------------------------------------------------------------------------
alter table public.in_person_purchases drop constraint if exists in_person_purchases_plan_check;
alter table public.in_person_purchases add constraint in_person_purchases_plan_check
  check (plan in ('ten_pack', 'drop_in', 'pilates_guest'));

alter table public.in_person_purchases add column if not exists class_session_id uuid references public.class_sessions (id);
alter table public.in_person_purchases add column if not exists booking_error text;

-- ----------------------------------------------------------------------------
-- ensure_class_sessions() — idempotently generates every missing session
-- from class_templates out through `end_date` (default: today + 21 days,
-- matching Community's own rolling booking date strip — see
-- BOOKING_DAYS_AHEAD in CommunityScreen.tsx). Callable by any signed-in
-- member (self-healing: a screen that mounts the schedule calls this
-- before reading availability, so coverage never depends on the cron job
-- below having run yet) as well as by the daily cron job itself, which
-- keeps the rolling 21-day horizon topped up automatically — same
-- belt-and-suspenders pattern as every other generated/scheduled content
-- in this app (see the COW CHAMP award job above).
-- ----------------------------------------------------------------------------
create or replace function public.ensure_class_sessions(end_date date default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  effective_end date := coalesce(end_date, current_date + 21);
begin
  insert into public.class_sessions (class_key, session_date, start_time_local, class_name, class_type, capacity, is_guest_class, price_cents, stripe_price_id)
  select
    t.class_key,
    d::date,
    t.start_time_local,
    t.class_name,
    t.class_type,
    t.default_capacity,
    t.is_guest_class,
    t.price_cents,
    t.stripe_price_id
  from public.class_templates t
  cross join generate_series(current_date, effective_end, interval '1 day') as d
  where t.active
    and extract(dow from d) = any(t.weekdays)
  on conflict (class_key, session_date) do nothing;
end;
$$;

grant execute on function public.ensure_class_sessions(date) to authenticated;

-- CHECKPOINT 8 UX ROUND 12 (migration_069): a class the gym cancels.
-- cancel_count goes up by one each time a class is canceled, and the bookings
-- that cancellation took with it carry the same number. That is how restoring a
-- class knows exactly who to tell, and why nothing is ever sent twice.
alter table public.class_sessions
  add column if not exists canceled boolean not null default false;
alter table public.class_sessions
  add column if not exists cancel_count integer not null default 0;
alter table public.class_bookings
  add column if not exists class_cancel_number integer;
-- Set when a canceled class owes this booking its money back, and when the
-- refund-booking function has actually sent it.
alter table public.class_bookings
  add column if not exists refund_due_at timestamptz;
alter table public.class_bookings
  add column if not exists refunded_at timestamptz;

-- ----------------------------------------------------------------------------
-- class_sessions_with_availability() — the schedule UI's one read call.
-- Members can't see other members' class_bookings rows (RLS above), so the
-- aggregate counts have to come from a security-definer function rather
-- than a plain view — no names or per-member detail are ever exposed here,
-- only counts.
-- ----------------------------------------------------------------------------
drop function if exists public.class_sessions_with_availability(date);
create function public.class_sessions_with_availability(through_date date default null)
returns table (
  id uuid,
  class_key text,
  session_date date,
  start_at timestamptz,
  class_name text,
  class_type text,
  location_name text,
  capacity integer,
  is_guest_class boolean,
  price_cents integer,
  stripe_price_id text,
  booked_count integer,
  waiting_count integer,
  canceled boolean
)
language sql
security definer
set search_path = public
stable
as $$
  select
    cs.id,
    cs.class_key,
    cs.session_date,
    cs.start_at,
    cs.class_name,
    cs.class_type,
    cs.location_name,
    cs.capacity,
    cs.is_guest_class,
    cs.price_cents,
    cs.stripe_price_id,
    coalesce(b.cnt, 0)::integer as booked_count,
    coalesce(w.cnt, 0)::integer as waiting_count,
    cs.canceled
  from public.class_sessions cs
  left join (
    select session_id, count(*) as cnt from public.class_bookings where status = 'booked' group by session_id
  ) b on b.session_id = cs.id
  left join (
    select session_id, count(*) as cnt from public.class_waitlist where status = 'waiting' group by session_id
  ) w on w.session_id = cs.id
  where cs.session_date >= current_date
    and cs.session_date <= coalesce(through_date, current_date + 21)
  order by cs.session_date, cs.start_at;
$$;

grant execute on function public.class_sessions_with_availability(date) to authenticated;

-- Internal-only helper, deliberately NOT granted to authenticated/anon —
-- spends a credit for an ARBITRARY target user (the promoted waitlist
-- member, not the caller), which use_class_pack_credit() above can't do
-- (it's hard-scoped to auth.uid()). Only callable from another
-- security-definer function owned by the same privileged role in this
-- schema (cancel_class_booking, below) — a plain client can never reach
-- this directly, so it can never drain an arbitrary member's pack.
create or replace function public._promote_waitlist_spend_pack_credit(target_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  target_pack_id uuid;
begin
  select cp.id into target_pack_id
  from public.class_packs cp
  where cp.user_id = target_user_id
    and cp.credits_remaining > 0
    and cp.expires_at > now()
  order by cp.expires_at asc
  limit 1
  for update;

  if target_pack_id is null then
    return false;
  end if;

  -- CHECKPOINT 5: the identical missing-lock race as
  -- use_class_pack_credit() above -- a member waitlisted on more than
  -- one session could be promoted by two concurrent cancellations at
  -- once. Same fix: the SELECT's own for update lock, plus a defensive
  -- credits_remaining > 0 re-check on the UPDATE.
  update public.class_packs cp
  set credits_remaining = cp.credits_remaining - 1
  where cp.id = target_pack_id
    and cp.credits_remaining > 0;

  return true;
end;
$$;

-- ----------------------------------------------------------------------------
-- book_class() — the one atomic entry point for creating a booking, used
-- both by a signed-in member directly (unlimited / pack_credit /
-- first_class_free — synchronous, no payment involved) and by the
-- stripe-webhook Edge Function under the service-role key (drop_in_paid /
-- pilates_paid — payment already confirmed by Stripe before this is ever
-- called). The two paid payment methods are hard-gated to
-- auth.role() = 'service_role' so an ordinary client can never claim a
-- booking is paid for without a real webhook-confirmed purchase behind it
-- — "never by trusting the browser returning from Stripe," per the brief.
--
-- `select ... for update` on the target session row is what makes "a full
-- class can never oversell even with two people booking the same last
-- spot" true: two concurrent callers targeting the same session both try
-- to acquire the same row lock, the second one waits for the first's
-- transaction to commit (or roll back), and only then re-reads the
-- now-current booked_count — so the second caller always sees the first
-- caller's booking already counted before deciding whether there's still
-- room.
-- ----------------------------------------------------------------------------
create or replace function public.book_class(
  p_session_id uuid,
  p_payment_method text,
  p_user_id uuid default null,
  p_stripe_checkout_session_id text default null
)
returns public.class_bookings
language plpgsql
security definer
set search_path = public
as $$
declare
  effective_user_id uuid;
  session_row public.class_sessions;
  booked_count integer;
  existing_booking_id uuid;
  result_row public.class_bookings;
begin
  if p_payment_method in ('drop_in_paid', 'pilates_paid') then
    if auth.role() <> 'service_role' then
      raise exception 'FORBIDDEN: % may only be booked by a confirmed server-side payment.', p_payment_method;
    end if;
    if p_user_id is null then
      raise exception 'MISSING_USER: a service-role booking must specify p_user_id.';
    end if;
    effective_user_id := p_user_id;
  else
    effective_user_id := auth.uid();
    if effective_user_id is null then
      raise exception 'NOT_AUTHENTICATED';
    end if;
  end if;

  -- Row lock first — every concurrent booker of this exact session
  -- serializes here before anyone reads booked_count.
  select * into session_row from public.class_sessions where id = p_session_id for update;
  if session_row.id is null then
    raise exception 'SESSION_NOT_FOUND';
  end if;
  if session_row.canceled then
    raise exception 'CLASS_CANCELED: this class was canceled.';
  end if;

  select id into existing_booking_id
  from public.class_bookings
  where session_id = p_session_id and user_id = effective_user_id and status = 'booked';
  if existing_booking_id is not null then
    raise exception 'ALREADY_BOOKED';
  end if;

  -- For every payment method, a paid one from stripe-webhook too, which then
  -- refunds it.
  if session_row.start_at <= now() then
    raise exception 'CLASS_STARTED: this class has already started.';
  end if;

  select count(*) into booked_count from public.class_bookings where session_id = p_session_id and status = 'booked';
  if session_row.capacity is not null and booked_count >= session_row.capacity then
    raise exception 'CLASS_FULL';
  end if;

  if p_payment_method = 'unlimited' then
    if not (
      public.is_admin(effective_user_id)
      or exists (
        select 1 from public.subscriptions
        where user_id = effective_user_id and plan = 'in_person_monthly' and status in ('active', 'trialing')
      )
    ) then
      raise exception 'NOT_ELIGIBLE: no active Monthly Unlimited subscription.';
    end if;
  elsif p_payment_method = 'pack_credit' then
    -- Spends a credit for THIS caller via the existing, auth.uid()-scoped
    -- RPC from migration_019 — raises on its own if there's no eligible
    -- pack, which this function lets propagate (no booking row is created).
    perform public.use_class_pack_credit();
  elsif p_payment_method = 'first_class_free' then
    if session_row.is_guest_class then
      raise exception 'NOT_ELIGIBLE: first class free does not apply to Pilates.';
    end if;
    -- For true first timers only: any booking ever made counts, past or
    -- upcoming, cancelled or not, however it was paid. The one exception is
    -- a free first class that was cancelled. ClassBookingContext asks the
    -- same question before it offers the free class.
    if exists (
      select 1 from public.class_bookings
      where user_id = effective_user_id
        and not (payment_method = 'first_class_free' and status = 'cancelled')
    ) then
      raise exception 'ALREADY_USED: the first class free offer is for a first booking only.';
    end if;
  end if;
  -- drop_in_paid / pilates_paid: no further eligibility check needed here
  -- — Stripe has already been paid, and the service-role gate above is the
  -- real guard; the partial unique index class_bookings_one_first_class_free_held_idx
  -- is the final backstop against a race on the first_class_free branch
  -- regardless of the exists() check above.

  insert into public.class_bookings (session_id, user_id, payment_method, stripe_checkout_session_id)
  values (p_session_id, effective_user_id, p_payment_method, p_stripe_checkout_session_id)
  returning * into result_row;

  return result_row;
end;
$$;

grant execute on function public.book_class(uuid, text, uuid, text) to authenticated;

-- ----------------------------------------------------------------------------
-- cancel_class_booking() — member-scoped (auth.uid() = the booking's own
-- owner only). Refunds based on the BOOKING'S OWN recorded payment_method,
-- never the account's current pack state (see the class_bookings table
-- comment above for why this matters). Returns enough for the calling
-- edge function to know whether a REAL Stripe refund is still needed
-- (drop_in_paid/pilates_paid) — this SQL function can't call the Stripe
-- API itself, so money actually moves in the cancel-class-booking Edge
-- Function, which calls this RPC first (under the member's own JWT) and
-- then issues the Stripe refund if `needs_stripe_refund` comes back true.
-- The cancellation-cutoff check is in here, behind `class_booking_settings`
-- — enforce_cutoff defaults false, so it never actually blocks anything
-- yet; flipping that one flag turns on real enforcement with no further
-- deploy.
-- ----------------------------------------------------------------------------
create or replace function public.cancel_class_booking(p_booking_id uuid)
returns table (payment_method text, needs_stripe_refund boolean, stripe_checkout_session_id text)
language plpgsql
security definer
set search_path = public
as $$
declare
  booking_row public.class_bookings;
  session_row public.class_sessions;
  settings_row public.class_booking_settings;
  next_waiter public.class_waitlist;
  promoted_booking public.class_bookings;
  pack_spent boolean;
begin
  select * into booking_row from public.class_bookings where id = p_booking_id and user_id = auth.uid() and status = 'booked';
  if booking_row.id is null then
    raise exception 'NOT_FOUND';
  end if;

  select * into session_row from public.class_sessions where id = booking_row.session_id for update;

  if now() >= session_row.start_at then
    raise exception 'CLASS_STARTED';
  end if;

  select * into settings_row from public.class_booking_settings where id = 1;
  if settings_row.enforce_cutoff and session_row.start_at is not null
     and now() > (session_row.start_at - (settings_row.cutoff_hours || ' hours')::interval) then
    raise exception 'CUTOFF_PASSED';
  end if;

  -- Checked again now that the class is locked: if the gym canceled the class
  -- while this was waiting, the credit has already gone back once.
  update public.class_bookings set status = 'cancelled', cancelled_at = now()
  where id = p_booking_id and status = 'booked';
  if not found then
    raise exception 'NOT_FOUND';
  end if;

  if booking_row.payment_method = 'pack_credit' then
    perform public.refund_class_pack_credit();
  end if;

  -- A spot just freed on a capped session — promote the longest-waiting
  -- eligible waitlist entry, if any. Pilates (uncapped) never has a
  -- waitlist to promote from in the first place.
  if session_row.capacity is not null then
    select * into next_waiter
    from public.class_waitlist
    where session_id = booking_row.session_id and status = 'waiting'
    order by created_at asc
    limit 1
    for update;

    if next_waiter.id is not null then
      if next_waiter.payment_method = 'pack_credit' then
        pack_spent := public._promote_waitlist_spend_pack_credit(next_waiter.user_id);
      else
        pack_spent := true; -- unlimited: nothing to spend
      end if;

      -- Only actually promote if the credit spend succeeded (or wasn't
      -- needed) — a waitlisted member whose pack lapsed between joining
      -- and now simply stays on the waitlist for the NEXT cancellation,
      -- rather than ever being booked without having paid for it.
      if pack_spent then
        insert into public.class_bookings (session_id, user_id, payment_method)
        values (next_waiter.session_id, next_waiter.user_id, next_waiter.payment_method)
        returning * into promoted_booking;
        update public.class_waitlist set status = 'promoted' where id = next_waiter.id;
      end if;
    end if;
  end if;

  return query select
    booking_row.payment_method,
    booking_row.payment_method in ('drop_in_paid', 'pilates_paid'),
    booking_row.stripe_checkout_session_id;
end;
$$;

grant execute on function public.cancel_class_booking(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- Round 76 (migration_040.sql): two purely additive row-level triggers,
-- dispatching the real booking/cancellation emails over pg_net -- see
-- migration_040.sql's own top comment for the full architecture (why a
-- trigger rather than touching book_class()/cancel_class_booking()
-- themselves, the idempotency guarantee, and the canceled_by derivation).
-- ----------------------------------------------------------------------------
create or replace function public.notify_booking_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_secret text;
begin
  begin
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'db_webhook_secret';
    if v_secret is not null then
      perform net.http_post(
        url := 'https://qooezwnskaqvmquydijg.supabase.co/functions/v1/send-booking-email',
        body := jsonb_build_object('booking_id', new.id),
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret)
      );
    end if;
  exception when others then
    raise warning 'notify_booking_created: could not dispatch send-booking-email for booking % (%)', new.id, sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists class_bookings_notify_created on public.class_bookings;
create trigger class_bookings_notify_created
  after insert on public.class_bookings
  for each row
  when (new.status = 'booked')
  execute function public.notify_booking_created();

create or replace function public.notify_booking_cancelled()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_secret text;
  v_canceled_by text;
begin
  v_canceled_by := case
    when auth.uid() is null then 'Doc'
    when auth.uid() = new.user_id then 'Member'
    else 'Doc'
  end;

  begin
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'db_webhook_secret';
    if v_secret is not null then
      perform net.http_post(
        url := 'https://qooezwnskaqvmquydijg.supabase.co/functions/v1/send-cancellation-email',
        body := jsonb_build_object('booking_id', new.id, 'canceled_by', v_canceled_by),
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret)
      );
    end if;
  exception when others then
    raise warning 'notify_booking_cancelled: could not dispatch send-cancellation-email for booking % (%)', new.id, sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists class_bookings_notify_cancelled on public.class_bookings;
create trigger class_bookings_notify_cancelled
  after update on public.class_bookings
  for each row
  -- A canceled class sends its own email to everyone at once instead.
  when (old.status = 'booked' and new.status = 'cancelled' and new.class_cancel_number is null)
  execute function public.notify_booking_cancelled();

-- ----------------------------------------------------------------------------
-- join_waitlist() / leave_waitlist() — Monthly Unlimited and active pack
-- holders only, and only for a session that's genuinely full right now
-- (otherwise the member should just book directly). A pack credit is
-- deliberately NOT spent at join time — only at promotion (see
-- cancel_class_booking above), matching "spending their pack credit at
-- that moment if that is their payment method" in the brief.
-- ----------------------------------------------------------------------------
create or replace function public.join_waitlist(p_session_id uuid, p_payment_method text)
returns public.class_waitlist
language plpgsql
security definer
set search_path = public
as $$
declare
  effective_user_id uuid := auth.uid();
  session_row public.class_sessions;
  booked_count integer;
  result_row public.class_waitlist;
begin
  if effective_user_id is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  if p_payment_method not in ('unlimited', 'pack_credit') then
    raise exception 'INVALID_PAYMENT_METHOD: only unlimited or pack_credit members can join a waitlist.';
  end if;

  select * into session_row from public.class_sessions where id = p_session_id;
  if session_row.id is null then
    raise exception 'SESSION_NOT_FOUND';
  end if;
  if session_row.is_guest_class or session_row.capacity is null then
    raise exception 'NOT_ELIGIBLE: this class has no waitlist.';
  end if;

  if p_payment_method = 'unlimited' then
    if not (
      public.is_admin(effective_user_id)
      or exists (select 1 from public.subscriptions where user_id = effective_user_id and plan = 'in_person_monthly' and status in ('active', 'trialing'))
    ) then
      raise exception 'NOT_ELIGIBLE: no active Monthly Unlimited subscription.';
    end if;
  else
    if not exists (
      select 1 from public.class_packs
      where user_id = effective_user_id and credits_remaining > 0 and expires_at > now()
    ) then
      raise exception 'NOT_ELIGIBLE: no class pack credits available.';
    end if;
  end if;

  select count(*) into booked_count from public.class_bookings where session_id = p_session_id and status = 'booked';
  if session_row.capacity is not null and booked_count < session_row.capacity then
    raise exception 'NOT_FULL: this class still has room — book it directly.';
  end if;

  if exists (select 1 from public.class_bookings where session_id = p_session_id and user_id = effective_user_id and status = 'booked') then
    raise exception 'ALREADY_BOOKED';
  end if;

  insert into public.class_waitlist (session_id, user_id, payment_method)
  values (p_session_id, effective_user_id, p_payment_method)
  returning * into result_row;

  return result_row;
end;
$$;

grant execute on function public.join_waitlist(uuid, text) to authenticated;

create or replace function public.leave_waitlist(p_waitlist_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.class_waitlist where id = p_waitlist_id and user_id = auth.uid() and status = 'waiting';
end;
$$;

grant execute on function public.leave_waitlist(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- admin_class_roster() / admin_class_waitlist() — Doc's real, multi-device
-- roster: who's booked, how (payment_method), and whether it's their
-- first class, read from the database every admin device shares, not
-- whichever phone happened to make the booking. Same "zero rows for a
-- non-admin caller, never an error" convention as admin_list_members()
-- (migration_008).
-- ----------------------------------------------------------------------------
create or replace function public.admin_class_roster(p_session_id uuid)
returns table (
  booking_id uuid,
  user_id uuid,
  display_name text,
  payment_method text,
  booked_at timestamptz,
  is_first_class boolean
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin(auth.uid()) then
    return;
  end if;

  return query
    select
      cb.id,
      cb.user_id,
      coalesce(p.display_name, 'Member'),
      cb.payment_method,
      cb.booked_at,
      cb.payment_method = 'first_class_free'
    from public.class_bookings cb
    join public.profiles p on p.id = cb.user_id
    where cb.session_id = p_session_id and cb.status = 'booked'
    order by cb.booked_at asc;
end;
$$;

grant execute on function public.admin_class_roster(uuid) to authenticated;

create or replace function public.admin_class_waitlist(p_session_id uuid)
returns table (
  waitlist_id uuid,
  user_id uuid,
  display_name text,
  payment_method text,
  joined_at timestamptz,
  waitlist_position integer
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin(auth.uid()) then
    return;
  end if;

  return query
    select
      w.id,
      w.user_id,
      coalesce(p.display_name, 'Member'),
      w.payment_method,
      w.created_at,
      row_number() over (order by w.created_at asc)::integer
    from public.class_waitlist w
    join public.profiles p on p.id = w.user_id
    where w.session_id = p_session_id and w.status = 'waiting'
    order by w.created_at asc;
end;
$$;

grant execute on function public.admin_class_waitlist(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- admin_update_template_capacity() — the one admin control for "Doc's
-- classes default to a cap of 50" (migration_024), editable per class by
-- admin. Updates the template's own
-- default_capacity (so every FUTURE generation picks it up) AND cascades
-- immediately to every not-yet-started class_sessions row already
-- generated for that class_key, so a capacity bump is visible across the
-- whole rolling booking window right away, not just for sessions generated
-- after the edit. p_capacity = null means uncapped.
-- ----------------------------------------------------------------------------
create or replace function public.admin_update_template_capacity(p_class_key text, p_capacity integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'FORBIDDEN';
  end if;

  update public.class_templates set default_capacity = p_capacity where class_key = p_class_key;
  update public.class_sessions
  set capacity = p_capacity
  where class_key = p_class_key
    and session_date >= current_date
    and not is_guest_class;
end;
$$;

grant execute on function public.admin_update_template_capacity(text, integer) to authenticated;

-- ----------------------------------------------------------------------------
-- admin_pilates_month_summary() — the Content Library-style simple month
-- view for Pilates: bookings count and gross revenue (for the 70/30
-- instructor split), straight off in_person_purchases.amount_cents, which
-- the webhook already captures verbatim from Stripe's own amount_total —
-- one real number, not a derived estimate.
-- ----------------------------------------------------------------------------
create or replace function public.admin_pilates_month_summary(p_year integer, p_month integer)
returns table (bookings_count integer, gross_revenue_cents bigint)
language plpgsql
security definer
set search_path = public
as $$
declare
  range_start timestamptz;
  range_end timestamptz;
begin
  if not public.is_admin(auth.uid()) then
    return;
  end if;

  range_start := make_date(p_year, p_month, 1)::timestamptz;
  range_end := (make_date(p_year, p_month, 1) + interval '1 month')::timestamptz;

  return query
    select
      count(*)::integer,
      coalesce(sum(amount_cents), 0)::bigint
    from public.in_person_purchases
    where plan = 'pilates_guest' and created_at >= range_start and created_at < range_end;
end;
$$;

grant execute on function public.admin_pilates_month_summary(integer, integer) to authenticated;

-- ----------------------------------------------------------------------------
-- Keep the rolling 21-day session horizon topped up automatically even if
-- no member's device happens to call ensure_class_sessions() for a
-- while — same belt-and-suspenders reasoning as the COW CHAMP job above
-- (a client-triggered call is the fast path; this cron job is the backstop
-- that means coverage is never more than a day stale).
-- ----------------------------------------------------------------------------
do $$
declare
  existing_job_id bigint;
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    select jobid into existing_job_id from cron.job where jobname = 'ensure-class-sessions-daily';
    if existing_job_id is not null then
      perform cron.unschedule(existing_job_id);
    end if;
    perform cron.schedule(
      'ensure-class-sessions-daily',
      '0 6 * * *',
      $cron$select public.ensure_class_sessions();$cron$
    );
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- Round 66 (migration_036) — Doc's Stories, real and server-backed: one row
-- per posted photo/video, live for exactly 24 hours from created_at,
-- enforced in the SELECT policy itself rather than client clock math.
-- Admin can always read every story (including an expired one, for the
-- posting screen's own management view); only admin can post or delete one.
-- ----------------------------------------------------------------------------
create table if not exists public.stories (
  id uuid primary key default gen_random_uuid(),
  media_url text not null,
  media_type text not null check (media_type in ('photo', 'video')),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);

alter table public.stories enable row level security;

-- migration_081: a new story reaches an open app live.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'stories'
  ) then
    alter publication supabase_realtime add table public.stories;
  end if;
end $$;

drop policy if exists "a story is readable for 24 hours, admin always" on public.stories;
create policy "a story is readable for 24 hours, admin always"
  on public.stories for select
  to authenticated
  using (created_at > now() - interval '24 hours' or public.is_admin(auth.uid()));

drop policy if exists "only admin can post a story" on public.stories;
create policy "only admin can post a story"
  on public.stories for insert
  to authenticated
  with check (public.is_admin(auth.uid()) and (created_by is null or created_by = auth.uid()));

drop policy if exists "only admin can delete a story" on public.stories;
create policy "only admin can delete a story"
  on public.stories for delete
  to authenticated
  using (public.is_admin(auth.uid()));

-- STORAGE: story-media bucket — same public-read / admin-write shape as
-- community-media and group-chat-media (see migration_036.sql's own header
-- comment for why INSERT/DELETE are admin-only rather than owner-folder-
-- scoped here). 250MB cap (migration_037.sql, Round 67 — bumped from an
-- original 100MB after a real 30-second phone video failed to post; see
-- that migration's own comment for the honest caveat about Supabase's
-- separate, project-level global upload size limit, which this bucket
-- setting can never exceed), comfortably covering a real 90-second
-- phone-recorded video story.
insert into storage.buckets (id, name, public, file_size_limit)
values ('story-media', 'story-media', true, 262144000)
on conflict (id) do nothing;

drop policy if exists "story media is publicly viewable" on storage.objects;
create policy "story media is publicly viewable"
  on storage.objects for select
  to public
  using (bucket_id = 'story-media');

drop policy if exists "only admin uploads story media" on storage.objects;
create policy "only admin uploads story media"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'story-media' and public.is_admin(auth.uid()));

drop policy if exists "only admin deletes story media" on storage.objects;
create policy "only admin deletes story media"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'story-media' and public.is_admin(auth.uid()));

-- ============================================================================
-- ACCESS ROUND: OPTION C (DOCKSIDE GETS NO WORKOUTS), SERVER SIDE LOCK
-- (migration_041.sql). Placed here, after subscriptions/scheduled_wods/
-- scheduled_cows/stories all already exist earlier in this file --
-- has_full_content_access() is a plain `language sql` function, which
-- Postgres validates against the schema at CREATE time, so every table it
-- (or anything that calls it) reads must already exist by this point. See
-- migration_041.sql's own header comment for the full reasoning behind
-- each piece.
-- ============================================================================
create or replace function public.has_full_content_access(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_admin(p_user_id)
    or exists (
      select 1 from public.subscriptions s
      where s.user_id = p_user_id and s.status in ('trialing', 'active')
    );
$$;

grant execute on function public.has_full_content_access(uuid) to authenticated;

-- SMALL ROUND (migration_042) -- admin_list_members() widens by one column,
-- has_full_access, computed by calling the real has_full_content_access()
-- directly rather than re-deriving the same boolean a second time from
-- sub_status/is_admin here. This has to live down here, after
-- has_full_content_access() itself is defined -- the original, narrower
-- definition of this function stays exactly where it was created earlier
-- in this file (a completely harmless, unused intermediate definition,
-- nothing between the two ever calls it); this drop+create is what wins
-- for real, the same two-step shape migration_042.sql uses against an
-- already-installed database.
drop function if exists public.admin_list_members();

create function public.admin_list_members()
returns table (
  id uuid,
  display_name text,
  email text,
  how_train text,
  in_person_plan text,
  is_admin boolean,
  created_at timestamptz,
  founding_member boolean,
  sub_status text,
  sub_plan text,
  sub_current_period_end timestamptz,
  sub_trial_end timestamptz,
  sub_cancel_at_period_end boolean,
  group_chat_muted boolean,
  legacy_starting_count integer,
  pack_credits_remaining integer,
  has_full_access boolean
)
language sql
security definer
set search_path = public
stable
as $$
  select
    p.id,
    p.display_name,
    u.email,
    p.how_train,
    p.in_person_plan,
    p.is_admin,
    p.created_at,
    (f.id is not null) as founding_member,
    s.status,
    s.plan,
    s.current_period_end,
    s.trial_end,
    s.cancel_at_period_end,
    p.group_chat_muted,
    p.legacy_starting_count,
    coalesce(gp.credits_remaining, 0) as pack_credits_remaining,
    public.has_full_content_access(p.id) as has_full_access
  from public.profiles p
  join auth.users u on u.id = p.id
  left join public.founding_fifty_members f on f.id = p.id
  left join public.subscriptions s on s.user_id = p.id
  left join (
    select cp.user_id, cp.credits_remaining
    from public.class_packs cp
    where cp.stripe_checkout_session_id is null
  ) gp on gp.user_id = p.id
  where public.is_admin(auth.uid())
  order by p.created_at asc;
$$;

grant execute on function public.admin_list_members() to authenticated;

drop policy if exists "scheduled wods readable once their week is released" on public.scheduled_wods;
drop policy if exists "scheduled wods readable once released, full access only" on public.scheduled_wods;
create policy "scheduled wods readable once released, full access only"
  on public.scheduled_wods for select
  to authenticated
  using (public.scheduled_week_is_released(week_id) and public.has_full_content_access(auth.uid()));

drop policy if exists "scheduled cows readable once their week is released" on public.scheduled_cows;
drop policy if exists "scheduled cows readable once released, full access only" on public.scheduled_cows;
create policy "scheduled cows readable once released, full access only"
  on public.scheduled_cows for select
  to authenticated
  using (public.scheduled_week_is_released(week_id) and public.has_full_content_access(auth.uid()));

create or replace function public.scheduled_wod_names()
returns table(week_id uuid, day_of_week text, name text)
language sql
stable
security definer
set search_path = public
as $$
  select w.week_id, w.day_of_week, w.name
  from public.scheduled_wods w
  where public.scheduled_week_is_released(w.week_id);
$$;

grant execute on function public.scheduled_wod_names() to authenticated;

create or replace function public.scheduled_cow_names()
returns table(week_id uuid, name text)
language sql
stable
security definer
set search_path = public
as $$
  select c.week_id, c.name
  from public.scheduled_cows c
  where public.scheduled_week_is_released(c.week_id);
$$;

grant execute on function public.scheduled_cow_names() to authenticated;

create or replace function public.stories_feed()
returns table(id uuid, media_url text, media_type text, created_by uuid, created_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select
    s.id,
    case when public.has_full_content_access(auth.uid()) then s.media_url else null end as media_url,
    s.media_type,
    s.created_by,
    s.created_at
  from public.stories s
  where s.created_at > now() - interval '24 hours' or public.is_admin(auth.uid())
  order by s.created_at asc;
$$;

grant execute on function public.stories_feed() to authenticated;

-- The Sunday Drop now reaches every opted-in member, Dockside included --
-- this `create or replace` simply overwrites the earlier, exclusion-
-- bearing definition further up this file.
create or replace function public.weekly_release_email_recipients()
returns table(user_id uuid, email text, display_name text)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  select p.id, u.email, p.display_name
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.weekly_email_opt_in = true;
end;
$$;

grant execute on function public.weekly_release_email_recipients() to service_role;

-- Lock Dockside out of posting a COW score, server-side (ACCESS ROUND
-- follow-up). Layers has_full_content_access(auth.uid()) on top of the
-- same two ownership-only policies created earlier in this file (the
-- plain "members can post/manage only their own challenge entry" block,
-- near the challenge_entries table itself), now that the function exists.
-- Same policy names both times -- a plain drop-then-create on the
-- identical name, run twice in the same install, is already idempotent.
-- Reading the leaderboard (the SELECT policy) and deleting one's own
-- entry are both untouched -- neither was part of this lock.
drop policy if exists "members can post their own challenge entry" on public.challenge_entries;
create policy "members can post their own challenge entry"
  on public.challenge_entries for insert
  to authenticated
  with check (user_id = auth.uid() and public.has_full_content_access(auth.uid()));

drop policy if exists "members manage only their own challenge entries" on public.challenge_entries;
create policy "members manage only their own challenge entries"
  on public.challenge_entries for update
  to authenticated
  using (user_id = auth.uid() and public.has_full_content_access(auth.uid()))
  with check (user_id = auth.uid() and public.has_full_content_access(auth.uid()));

-- ============================================================================
-- EDIT EVERYTHING ROUND (migration_050.sql) -- a member edits or deletes
-- their own COW score until scores close (Saturday 12:00pm ET), Doc can
-- always edit or delete any score. cow_entry_is_still_open() mirrors
-- getChallengeCycle()'s own Sunday-6pm/Saturday-noon ET cycle math,
-- anchored on the SPECIFIC entry's own created_at (never "is right now
-- globally closed") -- see migration_050.sql's own header comment for the
-- full reasoning, including why DELETE deliberately does not also require
-- has_full_content_access (the ACCESS ROUND follow-up left that one alone
-- on purpose, and this preserves it).
-- ============================================================================
create or replace function public.cow_entry_is_still_open(p_created_at timestamptz)
returns boolean
language plpgsql
stable
as $$
declare
  et_ts timestamp := p_created_at at time zone 'America/New_York';
  sunday_date date := (et_ts::date) - (extract(dow from et_ts)::int);
  cycle_start timestamp;
  close_at timestamptz;
begin
  cycle_start := sunday_date + time '18:00';
  if et_ts < cycle_start then
    -- Earlier than 6pm ET on that Sunday itself -- the entry actually
    -- belongs to the PRIOR week's cycle (mirrors getChallengeCycle()'s own
    -- identical "hasn't happened yet" branch).
    sunday_date := sunday_date - 7;
  end if;
  close_at := (sunday_date + 6 + time '12:00') at time zone 'America/New_York';
  return now() < close_at;
end;
$$;

drop policy if exists "members manage only their own challenge entries" on public.challenge_entries;
create policy "members manage only their own challenge entries"
  on public.challenge_entries for update
  to authenticated
  using (
    public.is_admin(auth.uid())
    or (
      user_id = auth.uid()
      and public.has_full_content_access(auth.uid())
      and public.cow_entry_is_still_open(created_at)
    )
  )
  with check (
    public.is_admin(auth.uid())
    or (
      user_id = auth.uid()
      and public.has_full_content_access(auth.uid())
      and public.cow_entry_is_still_open(created_at)
    )
  );

drop policy if exists "members can delete their own challenge entry" on public.challenge_entries;
create policy "members can delete their own challenge entry"
  on public.challenge_entries for delete
  to authenticated
  using (
    public.is_admin(auth.uid())
    or (user_id = auth.uid() and public.cow_entry_is_still_open(created_at))
  );

alter table public.challenge_entries add column if not exists edited_at timestamptz;
alter table public.community_posts add column if not exists edited_at timestamptz;
alter table public.community_comments add column if not exists edited_at timestamptz;
alter table public.wod_completions add column if not exists edited_at timestamptz;
alter table public.deck_completions add column if not exists edited_at timestamptz;

-- ============================================================================
-- LEAD MAGNET ROUND (migration_051) -- see that file's own top comment for
-- the full reasoning behind every piece here: the public-files Storage
-- bucket (Doc's own static downloads, uploaded by hand through the
-- dashboard, not a member-content bucket like community-media/
-- group-chat-media/story-media), lead_magnet_signups (written only by the
-- lead-magnet-signup Edge Function's own service-role client, RLS enabled
-- with zero policies for anon/authenticated), and
-- lead_magnet_signup_counts() (the one admin-gated way anything else ever
-- reads this table, Member Manager's own LEAD MAGNET count).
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
  created_at timestamptz not null default now(),
  -- FIX ROUND (migration_052): real per-signup outcome, never silently
  -- swallowed -- see that migration's own top comment for why this
  -- became necessary (the Audiences-to-Segments API change this round
  -- fixes was failing silently with nothing recording it anywhere).
  contact_synced boolean not null default false,
  email_sent boolean not null default false,
  error text
);

alter table public.lead_magnet_signups enable row level security;
-- Deliberately zero policies -- see migration_051.sql's own top comment.

create index if not exists lead_magnet_signups_email_created_at_idx
  on public.lead_magnet_signups (email, created_at desc);
create index if not exists lead_magnet_signups_ip_created_at_idx
  on public.lead_magnet_signups (ip_address, created_at desc);

create or replace function public.lead_magnet_signup_counts()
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


-- ============================================================================
-- CHECKPOINT 3: REAL PUSH NOTIFICATIONS -- mirrored from migration_054.sql.
-- See that file's own top comment for the full design reasoning (the
-- single push_prefs jsonb column, the push_outbox queue, the exactly-once
-- claim, quiet hours, and the audience-split judgment call for
-- announcements). Everything below is additive and idempotent -- a fresh
-- install and an already-migrated database both end up at the identical
-- final state; the two create-or-replace redefinitions near the end
-- (release_scheduled_weeks_if_due, send_trial_ending_reminders_if_due)
-- deliberately supersede the earlier definitions above, the same way a
-- later migration always wins when this whole file is replayed in order.
-- ============================================================================

-- Doc's Fitness -- migration 054
-- ============================================================================
-- CHECKPOINT 3: REAL PUSH NOTIFICATIONS -- standard Web Push, VAPID keys,
-- a database-backed outbox, quiet hours, class reminders, replies and
-- mentions, Doc's own ANNOUNCEMENTS tool, and a Community banner so a
-- member with notifications off still sees what matters.
--
-- WHY A SINGLE push_prefs JSONB COLUMN ON profiles, NOT EIGHT NEW COLUMNS:
-- every existing per-member on/off switch in this schema (newsletter_opt_in,
-- weekly_email_opt_in, show_tomorrows_workout) is its own plain boolean
-- column -- the established house convention. Eight more of those would
-- work exactly the same way, just noisier (eight new columns, eight new
-- client setters). This round's own eight switches are read and written
-- together, as one settings panel, nowhere else -- so one jsonb column,
-- one setter, is a real simplification, not a shortcut. Reported here as
-- the one deliberate departure from the established per-boolean-column
-- pattern, with the reasoning spelled out rather than silently decided.
--
-- WHY push_outbox INSTEAD OF SENDING DIRECTLY FROM EVERY TRIGGER: a class
-- reminder has to fire hours (sometimes a full day) AFTER the booking that
-- creates it; quiet hours can defer ANY notification to 6 AM the next
-- real morning; and several waiting replies for the same member have to
-- bundle into one push instead of several. None of that is possible from
-- a trigger that only ever runs at the instant its own row changes -- a
-- real outbox, with its own `scheduled_for`, plus one shared processor
-- function on a tight pg_cron tick, is the only shape that can hold a row
-- until the right real moment and still group it with whatever else is
-- also due by then. Every trigger/function below ever ENQUEUES -- it
-- never calls net.http_post directly -- so there is exactly one real
-- sender (process_push_outbox_if_due, below) to get right once.
--
-- "NOTHING IS EVER SENT TWICE": enqueue_push's own `on conflict (user_id,
-- dedupe_key) do nothing` is the real, database-enforced guarantee -- the
-- same shape every other exactly-once send in this app already uses
-- (migration_040's booking emails, migration_044's welcome_sent_at,
-- migration_046's trial_reminder_sent_at), just generalized into one
-- shared table instead of a bespoke flag column per feature. The
-- processor's own claim (`update ... where status = 'pending' returning
-- id`, inside the SAME statement a data-modifying CTE builds) is the
-- identical atomic-claim shape those same prior rounds already
-- established -- a second overlapping tick, or a retry, finds nothing
-- left to claim.
--
-- WHAT THE PRIVATE VAPID KEY NEVER TOUCHES: it is generated in the
-- browser (PUSH SETUP's own GENERATE KEYS button, pure client-side
-- crypto.subtle, see src/screens/PushSetupScreen.tsx) and is never sent
-- to, stored in, or read back from this database at any point -- Doc
-- copies it once, by hand, into a Supabase Edge Function secret
-- (VAPID_PRIVATE_KEY), the one and only place it ever lives. This
-- migration adds no table or column for it at all, on purpose.
--
-- Database testing (the house's own standing requirement for any schema
-- change) ran this migration against a real local Postgres 16 instance:
-- a true fresh install of the patched setup.sql; the same migration
-- re-applied a second time against an already-migrated database (a
-- genuine no-op); and direct functional tests of enqueue_push's own
-- dedupe guarantee, the quiet-hours deferral window, the class-reminder
-- timing split (before/after 9 AM), the booking-cancel reminder cleanup,
-- the class-session-change trigger, the reply/mention triggers (including
-- "never notify your own action"), and the announcement audience split --
-- see this round's own PR description for the full proof.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. profiles.push_prefs -- the eight switches, moved server-side from
-- local storage (see SettingsScreen.tsx's own one-time migration of
-- whatever was already saved on this device, run once per account the
-- first time this ships). Defaults match item 4's own ON/OFF-by-default
-- list exactly -- a brand-new account that never touched Settings at all
-- still gets the right starting state.
-- ----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists push_prefs jsonb not null default jsonb_build_object(
    'class_reminders', true,
    'class_changes', true,
    'replies', true,
    'mentions', true,
    'trial_ending', true,
    'new_cow', true,
    'announcements', true,
    'new_wod', false,
    -- 'messages' (CHECKPOINT 8 TUNE UP 14 / migration_062) -- a fresh
    -- install creates the column with this key already present; an
    -- existing database needs migration_062's own two-step
    -- widen-the-default-then-backfill-existing-rows instead.
    'messages', true
  );

-- CHECKPOINT 3 TUNE UP 1 (migration_055) added profiles.
-- unread_notification_count here -- a plain maintained counter.
-- CHECKPOINT 3 TUNE UP 3 (migration_058) drops it outright, superseded by
-- a live count against the new public.notifications table below (see
-- that migration's own section 4 for the full reasoning).

-- ----------------------------------------------------------------------------
-- 2. push_subscriptions -- one row per real browser PushSubscription, so a
-- member can have several devices. `endpoint` is globally unique (the
-- push service's own URL for that one subscription) -- re-subscribing the
-- SAME device (a fresh service worker registration, a permission re-ask)
-- naturally upserts onto the same row rather than piling up duplicates.
-- ----------------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_id_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists "a member manages their own push subscriptions" on public.push_subscriptions;
create policy "a member manages their own push subscriptions"
  on public.push_subscriptions for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- send-push (service-role, below) reads every subscription for whichever
-- user_id it's dispatching to, including -- in PUSH TEST MODE -- an admin
-- reading on behalf of a redirected non-admin send, and deletes a
-- subscription the push service itself reports gone (404/410).
grant select, delete on public.push_subscriptions to service_role;

-- ----------------------------------------------------------------------------
-- 3. push_settings -- PUSH TEST MODE, the exact EMAIL TEST MODE shape
-- (migration_033's email_settings) applied to push: a singleton row,
-- admin-only, defaulting to 'test' so this migration itself can never
-- arm a real send to a real member.
-- ----------------------------------------------------------------------------
create table if not exists public.push_settings (
  id integer primary key default 1 check (id = 1),
  mode text not null default 'test' check (mode in ('test', 'live'))
);

insert into public.push_settings (id, mode) values (1, 'test')
  on conflict (id) do nothing;

alter table public.push_settings enable row level security;

drop policy if exists "admin reads push settings" on public.push_settings;
create policy "admin reads push settings"
  on public.push_settings for select
  to authenticated
  using (public.is_admin(auth.uid()));

drop policy if exists "admin writes push settings" on public.push_settings;
create policy "admin writes push settings"
  on public.push_settings for update
  to authenticated
  using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

grant select on public.push_settings to service_role;

-- ----------------------------------------------------------------------------
-- 4. push_outbox -- the one real queue every notification in this app ever
-- enqueues into, and the one real processor (section 7) ever sends from.
-- Locked down entirely for `authenticated`/`anon` (the same "nothing in
-- the app needs a client to read this directly" shape
-- lead_magnet_signups already established) -- every writer is a
-- security-definer function, and the only reader is the processor itself
-- (security definer, runs as the function owner).
-- ----------------------------------------------------------------------------
create table if not exists public.push_outbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  type text not null,
  title text not null,
  body text not null,
  url text not null default 'community',
  dedupe_key text not null,
  urgent boolean not null default false,
  scheduled_for timestamptz not null default now(),
  sent_at timestamptz,
  status text not null default 'pending' check (status in ('pending', 'sent', 'canceled', 'failed')),
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);

create index if not exists push_outbox_due_idx on public.push_outbox (scheduled_for) where status = 'pending';

-- A scheduled item for a member who has that push switched off: it goes into
-- their inbox when it is due, and no push is sent.
alter table public.push_outbox
  add column if not exists inbox_only boolean not null default false;

alter table public.push_outbox enable row level security;
-- No policies at all -- see the table's own comment above.

-- ----------------------------------------------------------------------------
-- CHECKPOINT 3 TUNE UP 2 (migration_056): push_test_broadcast_dedup -- the
-- one, real, race-safe record of "has this exact broadcast event already
-- been sent to admin devices once, in TEST mode." Keyed on (type,
-- dedupe_key), the same two fields every real push_outbox row already
-- carries -- a second, later call for the SAME real event (a flood of
-- otherwise-identical per-recipient calls) hits this table's own unique
-- primary key and is told to send nothing at all; a call for a genuinely
-- DIFFERENT event always gets its own fresh row. Locked down entirely for
-- `authenticated`/`anon` -- the only thing that ever touches this table is
-- send-push/index.ts's own service-role client, the same shape push_outbox
-- itself already established right above it.
-- ----------------------------------------------------------------------------
create table if not exists public.push_test_broadcast_dedup (
  type text not null,
  dedupe_key text not null,
  sent_at timestamptz not null default now(),
  primary key (type, dedupe_key)
);

alter table public.push_test_broadcast_dedup enable row level security;
-- No policies at all -- see the table's own comment above.

-- ----------------------------------------------------------------------------
-- CHECKPOINT 3 TUNE UP 3 (migration_058): notifications -- the real
-- member facing inbox (NOTIFICATIONS screen, the bell icon's own count).
-- One row per real enqueue_push call, created UNCONDITIONALLY (see that
-- function below) regardless of this member's own push_prefs for that
-- type -- a member who never turned push on at all still gets every item
-- here. Locked down for authenticated/anon the same way push_outbox
-- already is -- a plain SELECT policy scoped to the member's own rows,
-- and nothing else -- every write is a security definer function
-- (enqueue_push, and the three mark-read RPCs near
-- process_push_outbox_if_due below), never a client INSERT/UPDATE/
-- DELETE. The bell's own badge count, and the icon badge send-push reads
-- per final recipient, are both a live count(*) where read_at is null
-- against this table -- never a second, separately maintained number
-- that could drift from it.
-- ----------------------------------------------------------------------------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  type text not null,
  title text not null,
  body text not null,
  url text not null default 'community',
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (user_id, dedupe_key)
);

create index if not exists notifications_user_id_created_at_idx
  on public.notifications (user_id, created_at desc);

create index if not exists notifications_user_id_unread_idx
  on public.notifications (user_id)
  where read_at is null;

alter table public.notifications enable row level security;

drop policy if exists "a member reads only their own notifications" on public.notifications;
create policy "a member reads only their own notifications"
  on public.notifications for select
  to authenticated
  using (user_id = auth.uid());

-- No insert/update/delete policy at all -- see the table's own comment
-- above.

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
  ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 5. announcements + announcement_dismissals -- Doc's own broadcast tool
-- and the Community banner's per-member "I've seen this" state, kept in
-- the database (not localStorage) so a dismissal follows the member
-- across devices, the same reasoning this app already applies to every
-- other account-level preference.
-- ----------------------------------------------------------------------------
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  message text not null,
  audience text not null check (audience in ('everyone', 'in_person', 'online')),
  urgent boolean not null default false,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  -- How many real members this announcement's own enqueue loop targeted --
  -- filled in the instant it's sent, never recomputed later.
  recipient_count integer not null default 0,
  -- How many real DEVICES send-push actually reached -- starts at 0 and
  -- grows as the outbox processor's own sends land, since Web Push is
  -- asynchronous by nature; see increment_announcement_reach below.
  device_reach integer not null default 0
);

alter table public.announcements enable row level security;

drop policy if exists "any signed-in member reads announcements" on public.announcements;
create policy "any signed-in member reads announcements"
  on public.announcements for select
  to authenticated
  using (true);

-- No direct insert/update policy for `authenticated` -- only
-- admin_create_announcement (security definer) and
-- increment_announcement_reach (service-role only) ever write here.

create table if not exists public.announcement_dismissals (
  announcement_id uuid not null references public.announcements (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  dismissed_at timestamptz not null default now(),
  primary key (announcement_id, user_id)
);

alter table public.announcement_dismissals enable row level security;

drop policy if exists "a member manages their own dismissals" on public.announcement_dismissals;
create policy "a member manages their own dismissals"
  on public.announcement_dismissals for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 6. class_sessions.canceled -- added with the other class cancellation
-- columns, above class_sessions_with_availability().
-- ----------------------------------------------------------------------------

-- ----------------------------------------------------------------------------
-- 7. compute_push_scheduled_for -- quiet hours, item 6, in one place every
-- enqueue (and therefore every notification type) runs through. Urgent
-- (today: only an admin announcement with its own switch on) ignores the
-- window outright and returns the requested instant unchanged.
-- ----------------------------------------------------------------------------
create or replace function public.compute_push_scheduled_for(p_urgent boolean, p_requested timestamptz default now())
returns timestamptz
language plpgsql
stable
as $$
declare
  v_hour int;
  v_date date;
begin
  if p_urgent then
    return p_requested;
  end if;
  v_hour := extract(hour from (p_requested at time zone 'America/New_York'));
  if v_hour < 21 and v_hour >= 6 then
    return p_requested;
  end if;
  v_date := (p_requested at time zone 'America/New_York')::date;
  if v_hour >= 21 then
    v_date := v_date + 1;
  end if;
  return (v_date + time '06:00') at time zone 'America/New_York';
end;
$$;

-- ----------------------------------------------------------------------------
-- 8. enqueue_push -- the ONE place every notification in this app is ever
-- created. Three things live here, once, so no caller has to get any of
-- them right on its own: "never notify a member about their own action"
-- (p_actor_user_id), "respect the member's own switch for this type"
-- (p_pref_key -- null only for a path that already checked its own
-- preference before calling, e.g. admin_create_announcement's own
-- per-recipient loop), and quiet hours (section 7). The actual insert's
-- own `on conflict ... do nothing` is "nothing is ever sent twice."
-- ----------------------------------------------------------------------------
-- migration_067: an item asked for later waits for its time in the inbox
-- too. CHECKPOINT 3 TUNE UP 3 (migration_058): also inserts into
-- public.notifications -- UNCONDITIONALLY, right after the self-notify
-- check and BEFORE the push_prefs check, so a member who never turned
-- push on for this type still gets every item in their inbox. The old
-- unread_notification_count increment block is gone -- the badge is now
-- a live count against notifications itself (see
-- unread_notification_counts_for near process_push_outbox_if_due below).
create or replace function public.enqueue_push(
  p_user_id uuid,
  p_type text,
  p_title text,
  p_body text,
  p_url text,
  p_dedupe_key text,
  p_pref_key text default null,
  p_urgent boolean default false,
  p_actor_user_id uuid default null,
  p_requested_for timestamptz default now()
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  -- A notification asked for later (a class reminder) must not show up
  -- anywhere before then. Its inbox item is made by
  -- process_push_outbox_if_due at that time, not here.
  v_later boolean := p_requested_for > now();
  v_wants_push boolean := true;
begin
  if p_actor_user_id is not null and p_actor_user_id = p_user_id then
    return;
  end if;

  -- A member who never turned on push for this type still gets every item
  -- in their inbox.
  if not v_later then
    insert into public.notifications (user_id, type, title, body, url, dedupe_key)
    values (p_user_id, p_type, p_title, p_body, p_url, p_dedupe_key)
    on conflict (user_id, dedupe_key) do nothing;
  end if;

  if p_pref_key is not null then
    v_wants_push := coalesce((select (p.push_prefs ->> p_pref_key)::boolean from public.profiles p where p.id = p_user_id), false);
  end if;
  if not v_wants_push and not v_later then
    return;
  end if;

  insert into public.push_outbox (user_id, type, title, body, url, dedupe_key, urgent, scheduled_for, inbox_only)
  values (p_user_id, p_type, p_title, p_body, p_url, p_dedupe_key, p_urgent,
          public.compute_push_scheduled_for(p_urgent, p_requested_for), not v_wants_push)
  on conflict (user_id, dedupe_key) do nothing;
end;
$$;

-- CHECKPOINT 5: "authenticated" is deliberately NOT granted here -- this
-- function has zero internal check of its own (no is_admin, no
-- auth.uid() = p_user_id), and confirmed by grep that no RLS policy
-- anywhere references it, so there is no legitimate reason for an
-- ordinary member's own session to ever call it directly. Every real
-- call site is either another security definer function's own body
-- (which runs under that function's owner privileges, needing no grant
-- at all) or stripe-webhook's own service-role admin client. Granting
-- "authenticated" here would let any signed-in member push a fake
-- notification -- bypassing another member's own preference, quiet
-- hours, and even suppressing a real future notification via a
-- dedupe_key collision -- straight to that member's real device.
grant execute on function public.enqueue_push(uuid, text, text, text, text, text, text, boolean, uuid, timestamptz) to service_role;

-- ----------------------------------------------------------------------------
-- 9. process_push_outbox_if_due -- the one real sender, run on a 5-minute
-- pg_cron tick (section 16) -- the same mechanism (pg_cron + a plpgsql
-- function + net.http_post) the daily trial reminder backstop already
-- established (migration_046), just ticking far more often, since a
-- class reminder or a quiet-hours-held reply needs to land within minutes
-- of its own real moment, not once a day. Groups every due, still-
-- pending row by (user_id, type) so several waiting replies for the same
-- member really do bundle into one push (item 6's own explicit example)
-- -- every other type just means "one row, its own group." The atomic
-- claim (the data-modifying CTE below) is what makes a second overlapping
-- tick, or a retry, a genuine no-op rather than a double send.
-- ----------------------------------------------------------------------------
create or replace function public.process_push_outbox_if_due()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_secret text;
  grp record;
  claimed_ids uuid[];
  v_announcement_id text;
  i int;
begin
  -- Inbox items for anything scheduled that has now come due (class
  -- reminders). Everything else already has its item, so this does nothing
  -- for it. Rows for members with that push switched off end here.
  insert into public.notifications (user_id, type, title, body, url, dedupe_key)
  select user_id, type, title, body, url, dedupe_key
  from public.push_outbox
  where status = 'pending' and scheduled_for <= now() and not inbox_only
  on conflict (user_id, dedupe_key) do nothing;

  with due as (
    update public.push_outbox set status = 'sent', sent_at = now()
    where status = 'pending' and scheduled_for <= now() and inbox_only
    returning user_id, type, title, body, url, dedupe_key
  )
  insert into public.notifications (user_id, type, title, body, url, dedupe_key)
  select user_id, type, title, body, url, dedupe_key from due
  on conflict (user_id, dedupe_key) do nothing;

  begin
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'db_webhook_secret';
  exception when others then
    v_secret := null;
  end;

  if v_secret is null then
    return;
  end if;

  -- Grouped by (user_id, type) only so a REPLY bundle (item 6's own
  -- "bundle several waiting replies into one notification") has
  -- something to group -- every OTHER type still gets one real push PER
  -- REAL ROW below, never squashed. A first version of this loop took
  -- just titles[n]/bodies[n] (the LAST row) for every non-reply type too
  -- -- confirmed by direct testing to silently drop an earlier row's own
  -- real content the moment two rows for the same (user_id, type) land
  -- in the same tick (two real announcements sent close together, say),
  -- while still marking BOTH rows 'sent' with no way to recover the
  -- dropped one. Fixed below: 'reply' alone gets the combined message;
  -- everything else loops its own group's rows one at a time.
  for grp in
    select
      user_id, type,
      array_agg(id order by created_at asc) as ids,
      array_agg(title order by created_at asc) as titles,
      array_agg(body order by created_at asc) as bodies,
      array_agg(url order by created_at asc) as urls,
      array_agg(urgent order by created_at asc) as urgents,
      array_agg(dedupe_key order by created_at asc) as dedupes,
      count(*) as n
    from public.push_outbox
    where status = 'pending' and scheduled_for <= now() and not inbox_only
    group by user_id, type
  loop
    with claimed as (
      update public.push_outbox set status = 'sent', sent_at = now()
      where id = any(grp.ids) and status = 'pending' and scheduled_for <= now()
      returning id
    )
    select array_agg(id) into claimed_ids from claimed;

    if claimed_ids is null or array_length(claimed_ids, 1) is null then
      continue;
    end if;

    if grp.type = 'reply' and grp.n > 1 then
      -- several waiting replies for the same member -- item 6's own
      -- bundle, into one combined notification. A reply is never
      -- created urgent (every enqueue_push call for this type passes
      -- p_urgent = false), so there is nothing real to preserve there.
      begin
        perform net.http_post(
          url := 'https://qooezwnskaqvmquydijg.supabase.co/functions/v1/send-push',
          body := jsonb_build_object(
            'user_id', grp.user_id,
            'title', 'New Replies',
            'body', 'You have ' || grp.n || ' new replies.',
            'url', grp.urls[grp.n],
            'urgent', false,
            'announcement_id', null,
            'type', 'reply',
            'dedupe_key', null
          ),
          headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret)
        );
      exception when others then
        raise warning 'process_push_outbox_if_due: could not dispatch bundled reply for % (%)', grp.user_id, sqlerrm;
      end;
    else
      for i in 1..grp.n loop
        v_announcement_id := null;
        if grp.type = 'announcement' then
          v_announcement_id := split_part(grp.dedupes[i], ':', 2);
        end if;
        begin
          perform net.http_post(
            url := 'https://qooezwnskaqvmquydijg.supabase.co/functions/v1/send-push',
            body := jsonb_build_object(
              'user_id', grp.user_id,
              'title', grp.titles[i],
              'body', grp.bodies[i],
              'url', grp.urls[i],
              'urgent', grp.urgents[i],
              'announcement_id', v_announcement_id,
              'type', grp.type,
              'dedupe_key', grp.dedupes[i]
            ),
            headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret)
          );
        exception when others then
          raise warning 'process_push_outbox_if_due: could not dispatch for % type % row % (%)', grp.user_id, grp.type, i, sqlerrm;
        end;
      end loop;
    end if;
  end loop;
end;
$$;

-- CHECKPOINT 3 TUNE UP 2 (migration_056): item 1/3's own two new JSON
-- fields above (`type`, `dedupe_key`) are the only change to this
-- function from migration_054's original -- see send-push/index.ts's own
-- comment for why the real TEST-mode-flood fix lives there instead.

-- CHECKPOINT 3 TUNE UP 3 (migration_058): reset_unread_notification_count
-- is gone -- superseded by the three mark-read RPCs and the live count
-- below (item 3's own "opening the app no longer clears it by itself").

-- The three ways a member marks something read -- every one auth.uid()-
-- scoped only, never a passed-in target.
create or replace function public.mark_notification_read(p_notification_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.notifications
  set read_at = now()
  where id = p_notification_id and user_id = auth.uid() and read_at is null;
$$;

grant execute on function public.mark_notification_read(uuid) to authenticated;

create or replace function public.mark_all_notifications_read()
returns void
language sql
security definer
set search_path = public
as $$
  update public.notifications
  set read_at = now()
  where user_id = auth.uid() and read_at is null;
$$;

grant execute on function public.mark_all_notifications_read() to authenticated;

-- Clears the small tab dot on DOC'S COWS/YOUR WORKOUTS the instant the
-- member opens that tab, whether or not they ever tap the matching inbox
-- row -- the same real read_at either way, never a second, independent
-- "dot dismissed" flag.
create or replace function public.mark_notifications_of_type_read(p_type text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.notifications
  set read_at = now()
  where user_id = auth.uid() and type = p_type and read_at is null;
$$;

grant execute on function public.mark_notifications_of_type_read(text) to authenticated;

-- send-push's own per-final-recipient badge lookup (post PUSH TEST MODE
-- reroute) -- service_role only, never authenticated, the same
-- Checkpoint 5 reasoning as enqueue_push itself: nothing in the real app
-- ever needs to ask what some OTHER account's unread count is from a
-- member's own session.
create or replace function public.unread_notification_counts_for(p_user_ids uuid[])
returns table(user_id uuid, unread_count integer)
language sql
security definer
set search_path = public
as $$
  select p.id as user_id, coalesce(n.unread_count, 0)::integer as unread_count
  from unnest(p_user_ids) as p(id)
  left join (
    select notifications.user_id, count(*) as unread_count
    from public.notifications
    where notifications.user_id = any(p_user_ids) and read_at is null
    group by notifications.user_id
  ) n on n.user_id = p.id;
$$;

grant execute on function public.unread_notification_counts_for(uuid[]) to service_role;

-- ----------------------------------------------------------------------------
-- 10. increment_announcement_reach -- send-push (service-role) calls this
-- once per batch of real, successful sends for an announcement-type
-- group, so the ANNOUNCEMENTS history's own "how many devices it
-- reached" grows as real deliveries actually happen.
-- ----------------------------------------------------------------------------
create or replace function public.increment_announcement_reach(p_announcement_id uuid, p_count integer)
returns void
language sql
security definer
set search_path = public
as $$
  update public.announcements set device_reach = device_reach + p_count where id = p_announcement_id;
$$;

grant execute on function public.increment_announcement_reach(uuid, integer) to service_role;

-- ----------------------------------------------------------------------------
-- 11. admin_create_announcement -- item 5. Inserts the real row (the
-- Community banner's own source of truth, read by every signed-in member
-- regardless of their own push preference) and enqueues one push per
-- real recipient in the chosen audience, each one gated on that
-- member's own ANNOUNCEMENTS switch (p_pref_key -- urgent only skips
-- quiet hours, never a member's own off switch, which the brief never
-- names as something urgent should override).
--
-- THE AUDIENCE SPLIT, a judgment call reported here rather than silently
-- decided: this app's own real tier model (MembershipContext.tsx) lives
-- almost entirely client-side and allows real overlap (an online member
-- who also trains in person) -- there is no single existing server-side
-- flag for "in person" vs "online." in_person is read off any of the
-- three real in-person signals this schema already has (how_train =
-- 'boathouse', a set in_person_plan, or a currently live class pack);
-- online is read off how_train = 'online' or a currently trialing/active
-- online subscription. A member matching both signals is included in
-- EITHER targeted audience, never double-counted within one send (this
-- is a plain FOR loop over distinct profile ids, one push per member).
-- ----------------------------------------------------------------------------
create or replace function public.admin_create_announcement(
  p_title text,
  p_message text,
  p_audience text,
  p_urgent boolean
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_actor uuid := auth.uid();
  r record;
  v_recipient_count integer := 0;
begin
  if not public.is_admin(v_actor) then
    raise exception 'FORBIDDEN: only an admin may send an announcement.';
  end if;
  if p_audience not in ('everyone', 'in_person', 'online') then
    raise exception 'INVALID_AUDIENCE: % is not a real audience.', p_audience;
  end if;
  if coalesce(trim(p_title), '') = '' or coalesce(trim(p_message), '') = '' then
    raise exception 'MISSING_FIELDS: an announcement needs both a title and a message.';
  end if;

  insert into public.announcements (title, message, audience, urgent, created_by)
  values (p_title, p_message, p_audience, p_urgent, v_actor)
  returning id into v_id;

  for r in
    select p.id from public.profiles p
    where
      p_audience = 'everyone'
      or (
        p_audience = 'in_person'
        and (
          p.how_train = 'boathouse'
          or p.in_person_plan is not null
          or exists (
            select 1 from public.class_packs cp
            where cp.user_id = p.id and cp.expires_at > now() and cp.credits_remaining > 0
          )
        )
      )
      or (
        p_audience = 'online'
        and (
          p.how_train = 'online'
          or exists (
            select 1 from public.subscriptions s
            where s.user_id = p.id and s.plan in ('monthly', 'annual') and s.status in ('trialing', 'active')
          )
        )
      )
  loop
    v_recipient_count := v_recipient_count + 1;
    perform public.enqueue_push(
      r.id, 'announcement', p_title, p_message, 'announcement:' || v_id::text,
      'announcement:' || v_id::text, 'announcements', p_urgent, null, now()
    );
  end loop;

  update public.announcements set recipient_count = v_recipient_count where id = v_id;

  -- CHECKPOINT 3 TUNE UP 2 (migration_056), item 2: dispatch right away
  -- rather than waiting for the next 5-minute pg_cron tick. A failure
  -- here can only ever mean this one real-time attempt did nothing -- the
  -- rows themselves are already committed above, so the ordinary
  -- pg_cron tick still picks them up a few minutes later either way.
  begin
    perform public.process_push_outbox_if_due();
  exception when others then
    raise warning 'admin_create_announcement: immediate dispatch failed for % (%)', v_id, sqlerrm;
  end;

  return v_id;
end;
$$;

grant execute on function public.admin_create_announcement(text, text, text, boolean) to authenticated;

-- admin_count_announcement_audience -- the confirm step's own "Send to X
-- people?" count, read BEFORE the real send, sharing the identical
-- audience rule above (kept as a second function rather than factored
-- together, since one returns a count for a preview and the other both
-- inserts and enqueues -- the duplication is the two real audience
-- clauses, kept byte-identical on purpose; a change to one must carry to
-- the other by hand, same as this schema's own setup.sql/migration_NNN.sql
-- mirroring convention). Admin-gated the exact same way
-- admin_create_announcement is, right above -- this was almost shipped as
-- a plain `language sql` function with no is_admin check of its own
-- (nothing stopped it from returning real audience/member-size counts to
-- any signed-in member who called it directly, bypassing the admin-only
-- screen entirely), caught before committing and fixed here by converting
-- to plpgsql so it can raise the identical FORBIDDEN error every other
-- admin_ function in this schema already does for the same case.
create or replace function public.admin_count_announcement_audience(p_audience text)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'FORBIDDEN: only an admin may count an announcement audience.';
  end if;

  select count(*)::integer into v_count from public.profiles p
  where
    p_audience = 'everyone'
    or (
      p_audience = 'in_person'
      and (
        p.how_train = 'boathouse'
        or p.in_person_plan is not null
        or exists (
          select 1 from public.class_packs cp
          where cp.user_id = p.id and cp.expires_at > now() and cp.credits_remaining > 0
        )
      )
    )
    or (
      p_audience = 'online'
      and (
        p.how_train = 'online'
        or exists (
          select 1 from public.subscriptions s
          where s.user_id = p.id and s.plan in ('monthly', 'annual') and s.status in ('trialing', 'active')
        )
      )
    );

  return v_count;
end;
$$;

grant execute on function public.admin_count_announcement_audience(text) to authenticated;

-- ----------------------------------------------------------------------------
-- 12. admin_cancel_class_session / admin_reschedule_class_session -- item
-- 4's own admin half, net new ("Class Canceled or Changed" had no way for
-- admin to actually cancel or reschedule a class session before this
-- round -- confirmed by reading AdminRosterScreen.tsx and every
-- class_sessions write path directly, not assumed). Both idempotent --
-- calling either twice for the same real change raises a plain, named
-- error instead of silently firing a second round of notifications.
-- A new time is announced by class_sessions_notify_change (section 13).
-- Canceling and restoring do everything themselves, right here.
-- ----------------------------------------------------------------------------
-- What a canceled class does with each way of paying, in the same words as
-- CANCEL_LINES in useClassBooking.ts and classCancelLineFor in bookingEmails.ts.
create or replace function public.class_cancel_line(p_payment_method text)
returns text
language sql
immutable
as $$
  select case p_payment_method
    when 'pack_credit' then 'Your class credit goes back on your pack.'
    when 'drop_in_paid' then 'You''ll get a full refund to your card.'
    when 'pilates_paid' then 'You''ll get a full refund to your card.'
    when 'first_class_free' then 'Your free first class goes back on your account.'
    else 'Your spot opens up for someone else.'
  end;
$$;

-- Asks the refund-booking function for every refund a canceled class still
-- owes. Called when a class is canceled and again every 10 minutes, so a
-- refund that could not be sent the first time is not forgotten. Stripe never
-- refunds the same payment twice, however often this asks.
create or replace function public.request_class_refunds()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_secret text;
  b record;
begin
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'db_webhook_secret';
  if v_secret is null then
    return;
  end if;
  for b in
    select id from public.class_bookings
    where refund_due_at > now() - interval '7 days'
      and refunded_at is null
      and stripe_checkout_session_id is not null
  loop
    perform net.http_post(
      url := 'https://qooezwnskaqvmquydijg.supabase.co/functions/v1/refund-booking',
      body := jsonb_build_object('bookingId', b.id),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret)
    );
  end loop;
exception when others then
  raise warning 'request_class_refunds: could not dispatch (%)', sqlerrm;
end;
$$;

revoke execute on function public.request_class_refunds() from public, anon, authenticated;

-- One email to everyone a class cancellation took off the list, either that
-- the class is canceled or that it is back on.
create or replace function public.email_class_change(p_session_id uuid, p_cancel_number integer, p_change text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_secret text;
begin
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'db_webhook_secret';
  if v_secret is null then
    return;
  end if;
  perform net.http_post(
    url := 'https://qooezwnskaqvmquydijg.supabase.co/functions/v1/send-class-change-email',
    body := jsonb_build_object('session_id', p_session_id, 'cancel_number', p_cancel_number, 'change', p_change),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret)
  );
exception when others then
  raise warning 'email_class_change: could not dispatch % for class % (%)', p_change, p_session_id, sqlerrm;
end;
$$;

revoke execute on function public.email_class_change(uuid, integer, text) from public, anon, authenticated;

-- Cancels the class and makes everyone booked on it whole, all or nothing.
-- The row lock is the same one book_class() and cancel_class_booking() take,
-- so a booking made at the same moment is either included here or refused.
create or replace function public.admin_cancel_class_session(p_session_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.class_sessions;
  v_class text;
  v_number integer;
  v_urgent boolean;
  b record;
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'FORBIDDEN: only an admin may cancel a class.';
  end if;
  select * into v_session from public.class_sessions where id = p_session_id for update;
  if v_session.id is null then
    raise exception 'NOT_FOUND: that class session does not exist.';
  end if;
  if v_session.canceled then
    raise exception 'ALREADY_CANCELED: this class is already canceled.';
  end if;

  v_number := v_session.cancel_count + 1;
  update public.class_sessions set canceled = true, cancel_count = v_number where id = p_session_id;

  v_class := v_session.class_name || ' on ' || (select r.class_label from public.class_reminder_for(v_session.start_at) r);
  -- Quiet hours hold this until 6 AM, unless the class would be over by then.
  v_urgent := public.compute_push_scheduled_for(false, now()) >= v_session.start_at;

  -- Not sent yet, and no longer true.
  update public.push_outbox set status = 'canceled'
  where status = 'pending' and dedupe_key like 'class_restored:' || p_session_id::text || ':%';

  for b in
    update public.class_bookings
    set status = 'cancelled', cancelled_at = now(), class_cancel_number = v_number,
        refund_due_at = case when payment_method in ('drop_in_paid', 'pilates_paid') then now() end
    where session_id = p_session_id and status = 'booked'
    returning user_id, payment_method
  loop
    if b.payment_method = 'pack_credit' then
      -- The pack that runs out first, the same one a booking spends from. One
      -- that ran out since the booking still gets its credit if it is all
      -- there is.
      update public.class_packs
      set credits_remaining = credits_remaining + 1
      where id = (
        select cp.id from public.class_packs cp
        where cp.user_id = b.user_id and cp.credits_remaining < cp.total_credits
        order by cp.expires_at <= now(), abs(extract(epoch from cp.expires_at - now()))
        limit 1
        for update
      );
    end if;

    perform public.enqueue_push(
      b.user_id, 'class_canceled', 'Class Canceled',
      v_class || ' is canceled. ' || public.class_cancel_line(b.payment_method),
      'class', 'class_canceled:' || p_session_id::text || ':' || v_number,
      'class_changes', v_urgent, null, now()
    );
  end loop;

  if exists (select 1 from public.class_bookings where session_id = p_session_id and class_cancel_number = v_number) then
    perform public.request_class_refunds();
    perform public.email_class_change(p_session_id, v_number, 'canceled');
    begin
      perform public.process_push_outbox_if_due();
    exception when others then
      raise warning 'admin_cancel_class_session: immediate dispatch failed for % (%)', p_session_id, sqlerrm;
    end;
  end if;
end;
$$;

grant execute on function public.admin_cancel_class_session(uuid) to authenticated;

-- Puts a canceled class back on the schedule. Nobody is rebooked or charged;
-- everyone the cancellation took off the list is told they can book again.
create or replace function public.admin_restore_class_session(p_session_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.class_sessions;
  v_class text;
  v_urgent boolean;
  b record;
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'FORBIDDEN: only an admin may restore a class.';
  end if;
  select * into v_session from public.class_sessions where id = p_session_id for update;
  if v_session.id is null then
    raise exception 'NOT_FOUND: that class session does not exist.';
  end if;
  if not v_session.canceled then
    raise exception 'NOT_CANCELED: this class is not canceled.';
  end if;
  if v_session.start_at <= now() then
    raise exception 'CLASS_STARTED: this class has already started.';
  end if;

  update public.class_sessions set canceled = false where id = p_session_id;

  v_class := v_session.class_name || ' on ' || (select r.class_label from public.class_reminder_for(v_session.start_at) r);
  v_urgent := public.compute_push_scheduled_for(false, now()) >= v_session.start_at;

  update public.push_outbox set status = 'canceled'
  where status = 'pending' and dedupe_key like 'class_canceled:' || p_session_id::text || ':%';

  for b in
    select user_id from public.class_bookings
    where session_id = p_session_id and class_cancel_number = v_session.cancel_count
  loop
    perform public.enqueue_push(
      b.user_id, 'class_restored', 'Class Is Back On',
      v_class || ' is back on. Book again if you can make it.',
      'class', 'class_restored:' || p_session_id::text || ':' || v_session.cancel_count,
      'class_changes', v_urgent, null, now()
    );
  end loop;

  if exists (select 1 from public.class_bookings where session_id = p_session_id and class_cancel_number = v_session.cancel_count) then
    perform public.email_class_change(p_session_id, v_session.cancel_count, 'restored');
    begin
      perform public.process_push_outbox_if_due();
    exception when others then
      raise warning 'admin_restore_class_session: immediate dispatch failed for % (%)', p_session_id, sqlerrm;
    end;
  end if;
end;
$$;

grant execute on function public.admin_restore_class_session(uuid) to authenticated;

create or replace function public.admin_reschedule_class_session(p_session_id uuid, p_new_date date, p_new_time time)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old record;
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'FORBIDDEN: only an admin may reschedule a class.';
  end if;
  select * into v_old from public.class_sessions where id = p_session_id;
  if v_old.id is null then
    raise exception 'NOT_FOUND: that class session does not exist.';
  end if;
  if v_old.canceled then
    raise exception 'ALREADY_CANCELED: a canceled class cannot be rescheduled.';
  end if;
  if v_old.session_date = p_new_date and v_old.start_time_local = p_new_time then
    raise exception 'NO_CHANGE: that is already this class''s own date and time.';
  end if;
  update public.class_sessions set session_date = p_new_date, start_time_local = p_new_time where id = p_session_id;
end;
$$;

grant execute on function public.admin_reschedule_class_session(uuid, date, time) to authenticated;

-- ----------------------------------------------------------------------------
-- 13. class_sessions_notify_change -- every active booking on a session
-- whose date/time just changed gets told. A canceled class is handled by
-- admin_cancel_class_session() above.
-- ----------------------------------------------------------------------------
create or replace function public.notify_class_session_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  b record;
  v_label text;
  v_stamp text := extract(epoch from now())::bigint::text;
begin
  if new.canceled = false and (new.session_date <> old.session_date or new.start_time_local <> old.start_time_local) then
    v_label := to_char(new.start_at at time zone 'America/New_York', 'FMDay FMHH12:MI AM');
    for b in select user_id from public.class_bookings where session_id = new.id and status = 'booked' loop
      perform public.enqueue_push(
        b.user_id, 'class_changed', 'Class Time Changed',
        'Your class moved to ' || v_label || '. See you then.',
        'class', 'class_changed:' || new.id::text || ':' || v_stamp,
        'class_changes', false, null, now()
      );
    end loop;
  end if;
  return new;
end;
$$;

drop trigger if exists class_sessions_notify_change on public.class_sessions;
create trigger class_sessions_notify_change
  after update on public.class_sessions
  for each row
  execute function public.notify_class_session_change();

-- ----------------------------------------------------------------------------
-- 14. Class reminders -- enqueued at BOOKING time (not by a separate
-- scan), so the one shared processor is the only thing that ever has to
-- notice "it's time" -- scheduled_for just sits in the future until the
-- 5-minute tick catches up to it. "Class starts before 9 AM: 8 PM the
-- night before. Otherwise: 1 hour before" (item 4), with a defensive
-- guard against enqueuing a reminder that's already in the past (a
-- same-day, last-minute booking inside what would have been the reminder
-- window) -- there is no useful "1 hour before" to send once that hour
-- has already gone by.
-- ----------------------------------------------------------------------------
-- When a class's reminder goes out and what it says: 8 PM the night before
-- for a class before 9 AM, otherwise one hour before. Always names the real
-- day, date and time, New Jersey time.
create or replace function public.class_reminder_for(p_start_at timestamptz)
returns table (send_at timestamptz, title text, body text, class_label text)
language sql
stable
set search_path = public
as $$
  select
    case when c.early then ((c.at_local::date - 1) + time '20:00') at time zone 'America/New_York'
         else p_start_at - interval '1 hour' end,
    case when c.early then 'Class Tomorrow' else 'Class Soon' end,
    case when c.early then 'Class tomorrow: ' else 'Class in one hour: ' end || c.label || '. See you there.',
    c.label
  from (
    select l.at_local,
           extract(hour from l.at_local) < 9 as early,
           to_char(l.at_local, 'FMDay, FMMonth FMDD') || ' at ' || to_char(l.at_local, 'FMHH12:MI AM') as label
    from (select p_start_at at time zone 'America/New_York' as at_local) l
  ) c;
$$;

create or replace function public.schedule_class_reminder()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_start_at timestamptz;
  r record;
begin
  if new.status <> 'booked' then
    return new;
  end if;
  select start_at into v_start_at from public.class_sessions where id = new.session_id;
  if v_start_at is null or v_start_at <= now() then
    return new;
  end if;
  select * into r from public.class_reminder_for(v_start_at);

  -- The member just booked, so this goes out now, quiet hours or not. The
  -- dispatch can only ever fail on its own; the regular tick picks it up.
  perform public.enqueue_push(
    new.user_id, 'class_booked', 'You''re Booked', 'You''re booked: ' || r.class_label || '.',
    'class', 'class_booked:' || new.id::text, 'class_reminders', true, null, now()
  );
  begin
    perform public.process_push_outbox_if_due();
  exception when others then
    raise warning 'schedule_class_reminder: immediate dispatch failed for booking % (%)', new.id, sqlerrm;
  end;

  if r.send_at > now() then
    perform public.enqueue_push(
      new.user_id, 'class_reminder', r.title, r.body,
      'class', 'class_reminder:' || new.id::text, 'class_reminders', false, null, r.send_at
    );
  end if;
  return new;
end;
$$;

drop trigger if exists class_bookings_schedule_reminder on public.class_bookings;
create trigger class_bookings_schedule_reminder
  after insert on public.class_bookings
  for each row
  execute function public.schedule_class_reminder();

create or replace function public.cancel_class_reminder()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status = 'booked' and new.status = 'cancelled' then
    update public.push_outbox set status = 'canceled'
    where user_id = new.user_id and dedupe_key = 'class_reminder:' || new.id::text and status = 'pending';
  end if;
  return new;
end;
$$;

drop trigger if exists class_bookings_cancel_reminder on public.class_bookings;
create trigger class_bookings_cancel_reminder
  after update on public.class_bookings
  for each row
  execute function public.cancel_class_reminder();

-- A class that is canceled takes its waiting reminders with it, and one that
-- moves takes them to its new day and time.
create or replace function public.move_class_reminders()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
begin
  select * into r from public.class_reminder_for(new.start_at);
  update public.push_outbox o
  set title = r.title,
      body = r.body,
      scheduled_for = r.send_at,
      status = case when new.canceled or r.send_at <= now() then 'canceled' else 'pending' end
  from public.class_bookings b
  where b.session_id = new.id and o.user_id = b.user_id
    and o.dedupe_key = 'class_reminder:' || b.id::text and o.status = 'pending';
  return new;
end;
$$;

drop trigger if exists class_sessions_move_reminders on public.class_sessions;
create trigger class_sessions_move_reminders
  after update on public.class_sessions
  for each row
  when (new.canceled is distinct from old.canceled
    or new.session_date is distinct from old.session_date
    or new.start_time_local is distinct from old.start_time_local)
  execute function public.move_class_reminders();

-- ----------------------------------------------------------------------------
-- 15. Replies and mentions -- community_comments/community_posts. See
-- find_mentioned_user_ids's own comment for the documented scope limit on
-- @mention matching (no username system, no mention-picker UI -- a plain
-- "@Name" typed in free text, matched case-insensitively against a real
-- member's full display name or just their first word).
-- ----------------------------------------------------------------------------
create or replace function public.find_mentioned_user_ids(p_text text, p_exclude uuid)
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select distinct p.id
  from regexp_matches(coalesce(p_text, ''), '@([[:alnum:]_]+)', 'g') as m(arr)
  join public.profiles p
    on p.id <> p_exclude
   and p.display_name is not null
   and trim(p.display_name) <> ''
   and (
     lower(p.display_name) = lower(m.arr[1])
     or lower(split_part(p.display_name, ' ', 1)) = lower(m.arr[1])
   );
$$;

-- An index on "every reply under this top level comment" -- the
-- parent_comment_id column itself was part of this table's original base
-- schema (not added by any numbered migration), but never had an index
-- of its own until the one level deep replies feature
-- (CHECKPOINT 8 TUNE UP 8, item 9, migration_060.sql) needed this exact
-- query shape.
create index if not exists community_comments_parent_comment_id_idx
  on public.community_comments (parent_comment_id);

-- Defense in depth: even if a future client bug ever sent a
-- parent_comment_id that itself already points at a reply, this collapses
-- it to that reply's own top-level ancestor before the row is ever
-- written -- the real, permanent guarantee behind "replies to a reply
-- attach to the same top level comment, one level only." The app's own
-- client (PostDetailModal.tsx) already does the identical flattening
-- itself before calling addComment, so this is a backstop, not the only
-- place the rule is enforced. (CHECKPOINT 8 TUNE UP 8, item 9.)
create or replace function public.flatten_comment_reply_depth()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_grandparent uuid;
begin
  if new.parent_comment_id is not null then
    select parent_comment_id into v_grandparent
    from public.community_comments
    where id = new.parent_comment_id;
    if v_grandparent is not null then
      new.parent_comment_id := v_grandparent;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists flatten_comment_reply_depth_trigger on public.community_comments;
create trigger flatten_comment_reply_depth_trigger
  before insert on public.community_comments
  for each row
  execute function public.flatten_comment_reply_depth();

-- CHECKPOINT 8 TUNE UP 8, item 8/item 9: a plain comment on a post now
-- reads "New Comment" / "{NAME} commented on your post." -- a genuinely
-- different type and title from a reply to a comment, which now
-- correctly reads "New Reply" / "{NAME} replied to your comment." Both
-- bodies now actually use the commenter's own real display name
-- (v_author_name was always fetched, but the original version of this
-- function never read it into either enqueue_push call at all -- both
-- bodies were a flat, nameless "New reply on your post/comment."). The
-- url passed to enqueue_push now also carries the new comment's own id
-- (post:<postId>:<commentId>) so a tap on either notification can open
-- that exact comment in view, not just the post it lives on.
create or replace function public.notify_comment_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_author_name text;
  v_target uuid;
  v_mention uuid;
begin
  select coalesce(display_name, 'Someone') into v_author_name from public.profiles where id = new.author_id;

  if new.parent_comment_id is not null then
    select author_id into v_target from public.community_comments where id = new.parent_comment_id;
    if v_target is not null then
      perform public.enqueue_push(
        v_target, 'reply', 'New Reply', v_author_name || ' replied to your comment.',
        'post:' || new.post_id::text || ':' || new.id::text, 'reply_comment:' || new.id::text,
        'replies', false, new.author_id, now()
      );
    end if;
  else
    select author_id into v_target from public.community_posts where id = new.post_id;
    if v_target is not null then
      perform public.enqueue_push(
        v_target, 'comment', 'New Comment', v_author_name || ' commented on your post.',
        'post:' || new.post_id::text || ':' || new.id::text, 'comment_post:' || new.id::text,
        'replies', false, new.author_id, now()
      );
    end if;
  end if;

  for v_mention in
    select distinct m.id from (
      -- The picker is authoritative the moment it's used: a mention made
      -- by tapping a real member in the picker is recorded as an exact
      -- id, and must never ALSO re-run the old, first-name-only regex
      -- match against the posted text the picker itself just inserted --
      -- that would silently re-notify any OTHER member who happens to
      -- share that same first name, the exact bug this picker exists to
      -- close. The regex fallback only ever runs when mentioned_user_ids
      -- is genuinely empty, i.e. nothing was picked at all, which is
      -- exactly "typing a name by hand without using the picker."
      select unnest(new.mentioned_user_ids) as id
      where array_length(new.mentioned_user_ids, 1) > 0
      union
      select f.id from public.find_mentioned_user_ids(new.body, new.author_id) as f(id)
      where coalesce(array_length(new.mentioned_user_ids, 1), 0) = 0
    ) m(id)
    where m.id is not null and m.id <> new.author_id
  loop
    perform public.enqueue_push(
      v_mention, 'mention', 'You Were Mentioned',
      v_author_name || ' mentioned you in a comment.',
      'post:' || new.post_id::text || ':' || new.id::text, 'mention_comment:' || new.id::text || ':' || v_mention::text,
      'mentions', false, new.author_id, now()
    );
  end loop;

  return new;
end;
$$;

drop trigger if exists community_comments_notify on public.community_comments;
create trigger community_comments_notify
  after insert on public.community_comments
  for each row
  execute function public.notify_comment_created();

create or replace function public.notify_post_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_author_name text;
  v_mention uuid;
begin
  select display_name into v_author_name from public.profiles where id = new.author_id;
  for v_mention in
    select distinct m.id from (
      -- Same rule as notify_comment_created: once the picker was used,
      -- it is the whole, exact answer -- never re-run the old first
      -- name only regex against the picker's own inserted text, which
      -- would silently add anyone else sharing that same first name.
      select unnest(new.mentioned_user_ids) as id
      where array_length(new.mentioned_user_ids, 1) > 0
      union
      select f.id from public.find_mentioned_user_ids(new.body, new.author_id) as f(id)
      where coalesce(array_length(new.mentioned_user_ids, 1), 0) = 0
    ) m(id)
    where m.id is not null and m.id <> new.author_id
  loop
    perform public.enqueue_push(
      v_mention, 'mention', 'You Were Mentioned',
      coalesce(v_author_name, 'Someone') || ' mentioned you in a post.',
      'post:' || new.id::text, 'mention_post:' || new.id::text || ':' || v_mention::text,
      'mentions', false, new.author_id, now()
    );
  end loop;
  return new;
end;
$$;

drop trigger if exists community_posts_notify on public.community_posts;
create trigger community_posts_notify
  after insert on public.community_posts
  for each row
  when (new.is_weekly_release is not true)
  execute function public.notify_post_created();

-- ----------------------------------------------------------------------------
-- 16. Trial ending push -- rides the EXACT SAME exactly-once claim the
-- trial reminder EMAIL already uses (migration_046's trial_reminder_sent_at)
-- rather than a second, parallel dedupe check -- "same timing as the
-- existing email" is true by construction, since this is called from
-- the identical two places that email already fires from (the real-time
-- webhook path and the daily cron backstop), at the identical moment.
-- ----------------------------------------------------------------------------
create or replace function public.enqueue_trial_ending_push(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.enqueue_push(
    p_user_id, 'trial_ending', 'Trial Ending Soon', 'Your free trial ends in 3 days.',
    'memberships', 'trial_ending:' || p_user_id::text,
    'trial_ending', false, null, now()
  );
end;
$$;

-- CHECKPOINT 5: same reasoning as enqueue_push's own grant above --
-- "authenticated" is deliberately not granted; the only real caller is
-- stripe-webhook's own service-role admin client.
grant execute on function public.enqueue_trial_ending_push(uuid) to service_role;

create or replace function public.send_trial_ending_reminders_if_due()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_secret text;
begin
  begin
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'db_webhook_secret';
  exception when others then
    v_secret := null;
  end;

  if v_secret is null then
    return;
  end if;

  for r in
    select s.user_id
    from public.subscriptions s
    where s.status = 'trialing'
      and s.plan = 'monthly'
      and s.cancel_at_period_end = false
      and s.trial_reminder_sent_at is null
      and s.trial_end is not null
      and (s.trial_end at time zone 'America/New_York')::date = ((now() at time zone 'America/New_York')::date + 3)
  loop
    update public.subscriptions set trial_reminder_sent_at = now()
    where user_id = r.user_id and trial_reminder_sent_at is null;

    if found then
      perform public.enqueue_trial_ending_push(r.user_id);
      begin
        perform net.http_post(
          url := 'https://qooezwnskaqvmquydijg.supabase.co/functions/v1/send-trial-reminder-email',
          body := jsonb_build_object('user_id', r.user_id),
          headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret)
        );
      exception when others then
        raise warning 'send_trial_ending_reminders_if_due: could not dispatch for % (%)', r.user_id, sqlerrm;
      end;
    end if;
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 17. New WOD / new COW push -- the Sunday release's own two independent
-- switches (item 4 treats them as separate preferences even though
-- today's content model releases both at once). Appended to the real,
-- unmodified release loop below via create or replace (identical name,
-- args, return type -- no drop needed) -- same shape, one more thing this
-- one exactly-once loop iteration does.
-- ----------------------------------------------------------------------------
create or replace function public.release_scheduled_weeks_if_due()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  w record;
  admin_id uuid;
  cow record;
  mon_wod record;
  tue_wod record;
  thu_wod record;
  fri_wod record;
  closer_idx int;
  closer text;
  wed_date date;
  wed_line text;
  wod_lines text;
  post_body text;
  v_secret text;
  push_profile record;
begin
  select id into admin_id from public.profiles where is_admin = true order by created_at asc limit 1;
  if admin_id is null then
    return;
  end if;

  for w in
    select * from public.scheduled_weeks
    where release_at <= now() and released_at is null
    order by release_at asc
  loop
    select count(*) into closer_idx from public.scheduled_weeks where released_at is not null;
    closer := (array[
      'Start your week off strong.',
      'Never miss a Monday.',
      'The 2x Wednesday Protocol: get 2 workouts in by Wednesday. Any 2 count.',
      'See you Monday morning.',
      'The board runs on your wins. Post them.',
      'New week, clean slate. Badges reset Monday. Earn them again.'
    ])[(closer_idx % 6) + 1];

    -- CHECKPOINT 5: the real fix -- a guarded claim, checked with
    -- FOUND, before any real side effect below runs. A second,
    -- overlapping cron tick that opened its own cursor over this same
    -- row before this UPDATE committed now affects zero rows here and
    -- skips the rest of this iteration entirely, instead of
    -- posting/emailing the same week's release a second time.
    update public.scheduled_weeks set released_at = now() where id = w.id and released_at is null;
    if not found then
      continue;
    end if;

    select * into cow from public.scheduled_cows where week_id = w.id;
    if cow.id is not null then
      insert into public.challenges (id, title, scoring_type, week_start, week_end)
      values (
        w.id::text,
        cow.name,
        cow.scoring_type,
        w.release_at,
        ((w.week_start_date + 5) + time '12:00') at time zone 'America/New_York'
      )
      on conflict (id) do update set
        title = excluded.title,
        scoring_type = excluded.scoring_type,
        week_start = excluded.week_start,
        week_end = excluded.week_end;
    end if;

    update public.community_posts set pinned = false where is_weekly_release = true and pinned = true;

    select * into mon_wod from public.scheduled_wods where week_id = w.id and day_of_week = 'mon';
    select * into tue_wod from public.scheduled_wods where week_id = w.id and day_of_week = 'tue';
    select * into thu_wod from public.scheduled_wods where week_id = w.id and day_of_week = 'thu';
    select * into fri_wod from public.scheduled_wods where week_id = w.id and day_of_week = 'fri';

    wed_date := w.week_start_date + 2;
    if cow.id is not null then
      wed_line := 'WEDNESDAY ' || public.scheduled_week_date_label(wed_date) || ': DOC''S COW · [[' || cow.name || ']] (THE CHALLENGE OF THE WEEK)|cow';
    else
      wed_line := 'WEDNESDAY ' || public.scheduled_week_date_label(wed_date) || ': DOC''S COW';
    end if;

    wod_lines := '';
    if mon_wod.id is not null then
      wod_lines := wod_lines || 'MONDAY ' || public.scheduled_week_date_label(w.week_start_date) || ': [[' || mon_wod.name || ']]|wod:' || to_char(w.week_start_date, 'YYYY-MM-DD') || E'\n';
    end if;
    if tue_wod.id is not null then
      wod_lines := wod_lines || 'TUESDAY ' || public.scheduled_week_date_label(w.week_start_date + 1) || ': [[' || tue_wod.name || ']]|wod:' || to_char(w.week_start_date + 1, 'YYYY-MM-DD') || E'\n';
    end if;
    wod_lines := wod_lines || wed_line || E'\n';
    if thu_wod.id is not null then
      wod_lines := wod_lines || 'THURSDAY ' || public.scheduled_week_date_label(w.week_start_date + 3) || ': [[' || thu_wod.name || ']]|wod:' || to_char(w.week_start_date + 3, 'YYYY-MM-DD') || E'\n';
    end if;
    if fri_wod.id is not null then
      wod_lines := wod_lines || 'FRIDAY ' || public.scheduled_week_date_label(w.week_start_date + 4) || ': [[' || fri_wod.name || ']]|wod:' || to_char(w.week_start_date + 4, 'YYYY-MM-DD') || E'\n';
    end if;

    post_body := 'YOUR NEW WEEK OF WORKOUTS IS HERE' || E'\n\n' || rtrim(wod_lines, E'\n') || E'\n\n' || closer;

    insert into public.community_posts (author_id, title, body, kind, pinned, is_weekly_release)
    values (admin_id, '', post_body, 'text', true, true);

    -- CHECKPOINT 3: push, one independent switch per type, the two sharing
    -- this one real release moment -- see this section's own top comment.
    for push_profile in select id from public.profiles loop
      perform public.enqueue_push(
        push_profile.id, 'new_wod', 'New Workout Posted', 'Doc''s Workout of the Day is up.',
        'community', 'new_wod:' || w.id::text, 'new_wod', false, null, now()
      );
      if cow.id is not null then
        perform public.enqueue_push(
          push_profile.id, 'new_cow', 'New Challenge of the Week', 'This week''s Challenge of the Week is up. Go check it out.',
          'cow', 'new_cow:' || w.id::text, 'new_cow', false, null, now()
        );
      end if;
    end loop;

    begin
      select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'db_webhook_secret';
      if v_secret is not null then
        perform net.http_post(
          url := 'https://qooezwnskaqvmquydijg.supabase.co/functions/v1/send-weekly-release-email',
          body := jsonb_build_object('week_id', w.id),
          headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret)
        );
      end if;
    exception when others then
      raise warning 'release_scheduled_weeks_if_due: could not dispatch send-weekly-release-email for week % (%)', w.id, sqlerrm;
    end;
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 18. pg_cron -- the real 5-minute tick. The booking email/release/trial
-- jobs above already tick at their own established cadences (15 minutes,
-- daily); this one ticks far more often because class reminders and
-- quiet-hours-held replies both need to land within minutes of their own
-- real due moment, not once a day.
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if not exists (select 1 from cron.job where jobname = 'process-push-outbox') then
      perform cron.schedule(
        'process-push-outbox',
        '*/5 * * * *',
        $cron$select public.process_push_outbox_if_due();$cron$
      );
    end if;
    if not exists (select 1 from cron.job where jobname = 'request-class-refunds') then
      perform cron.schedule(
        'request-class-refunds',
        '*/10 * * * *',
        $cron$select public.request_class_refunds();$cron$
      );
    end if;
  end if;
end;
$$;


-- ============================================================================
-- CHECKPOINT 8 TUNE UP 14 (migration_062) -- Message Doc notifications in
-- both directions, and @mention autocomplete that notifies exactly the
-- members who were picked, never anyone who merely shares a first name.
-- See migration_062.sql's own top comment for the full reasoning.
-- ============================================================================

alter table public.community_posts
  add column if not exists mentioned_user_ids uuid[] not null default '{}'::uuid[];

alter table public.community_comments
  add column if not exists mentioned_user_ids uuid[] not null default '{}'::uuid[];

alter table public.group_chat_messages
  add column if not exists mentioned_user_ids uuid[] not null default '{}'::uuid[];

create or replace function public.notify_doc_message_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_id uuid;
  v_sender_name text;
begin
  if new.sender_id = new.member_id then
    -- The member wrote it -- notify Doc.
    select id into v_admin_id
    from public.profiles
    where is_admin = true
    order by created_at asc
    limit 1;

    if v_admin_id is null then
      return new;
    end if;

    select coalesce(display_name, 'Someone') into v_sender_name
    from public.profiles
    where id = new.sender_id;

    perform public.enqueue_push(
      v_admin_id,
      'message',
      'New Message',
      v_sender_name || ' sent you a message.',
      'message:' || new.member_id::text,
      'message:' || new.id::text,
      'messages',
      false,
      new.sender_id,
      now()
    );
  else
    -- Doc wrote it, into this member's own thread -- notify the member.
    perform public.enqueue_push(
      new.member_id,
      'message',
      'New Message from Doc',
      'Doc sent you a message.',
      'message',
      'message:' || new.id::text,
      'messages',
      false,
      new.sender_id,
      now()
    );
  end if;

  return new;
end;
$$;

drop trigger if exists trg_notify_doc_message_created on public.doc_messages;
create trigger trg_notify_doc_message_created
  after insert on public.doc_messages
  for each row execute function public.notify_doc_message_created();

create or replace function public.notify_group_chat_message_mentions()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sender_name text;
  v_mention uuid;
begin
  if new.deleted then
    return new;
  end if;

  select coalesce(display_name, 'Someone') into v_sender_name
  from public.profiles
  where id = new.sender_id;

  for v_mention in
    select distinct m.id from (
      -- Same rule as notify_comment_created/notify_post_created: once
      -- the picker was used, it is the whole, exact answer -- never
      -- re-run the old first name only regex against the picker's own
      -- inserted text, which would silently add anyone else sharing
      -- that same first name.
      select unnest(new.mentioned_user_ids) as id
      where array_length(new.mentioned_user_ids, 1) > 0
      union
      select f.id from public.find_mentioned_user_ids(new.body, new.sender_id) as f(id)
      where coalesce(array_length(new.mentioned_user_ids, 1), 0) = 0
    ) m(id)
    where m.id is not null
      and m.id <> new.sender_id
      and public.has_group_chat_access(m.id)
  loop
    perform public.enqueue_push(
      v_mention,
      'mention',
      'You Were Mentioned',
      v_sender_name || ' mentioned you in Doc''s Group Chat.',
      'groupchat',
      'mention_groupchat:' || new.id::text || ':' || v_mention::text,
      'mentions',
      false,
      new.sender_id,
      now()
    );
  end loop;

  return new;
end;
$$;

drop trigger if exists trg_notify_group_chat_message_mentions on public.group_chat_messages;
create trigger trg_notify_group_chat_message_mentions
  after insert on public.group_chat_messages
  for each row execute function public.notify_group_chat_message_mentions();

-- CHECKPOINT 8 TUNE UP 14 PART A, item 2 -- the same 5-emoji reaction row
-- the group chat already uses (heart, shaka, fire, muscle, laughing), now on
-- doc_messages too. Mirrors group_chat_cheers' own exact shape (message_id,
-- member_id, emoji, created_at, unique on all three), adapted for
-- doc_messages' own two real differences: there is no has_group_chat_access()
-- equivalent here, so SELECT/INSERT both join back to doc_messages and check
-- that THIS message's own thread (dm.member_id) belongs to the requesting
-- session, or that session is admin -- the same "a thread's own member or
-- admin" rule every doc_messages policy already uses. And doc_messages has
-- no deleted boolean at all (unsend is a real, hard DELETE) -- so unlike
-- group_chat_cheers' own "and not m.deleted" INSERT check, nothing
-- equivalent is needed here: a deleted message's own cheers already
-- cascade-delete via the FK below.
--
-- No per-thread "which conversation" column is added purely for realtime
-- filtering -- useDocThread.ts subscribes unfiltered within its own
-- per-thread channel (RLS already limits delivery to rows this session can
-- actually read) and discards, client side, any event whose message_id
-- isn't already loaded in that one open thread. Notifications are
-- deliberately not wired to this table at all.
create table if not exists public.doc_message_cheers (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.doc_messages (id) on delete cascade,
  member_id uuid not null references public.profiles (id) on delete cascade,
  emoji text not null default '❤️',
  created_at timestamptz not null default now(),
  unique (message_id, member_id, emoji)
);

create index if not exists doc_message_cheers_message_id_idx
  on public.doc_message_cheers (message_id);

alter table public.doc_message_cheers enable row level security;

drop policy if exists "a thread's own member or admin can read its cheers" on public.doc_message_cheers;
create policy "a thread's own member or admin can read its cheers"
  on public.doc_message_cheers for select
  to authenticated
  using (
    exists (
      select 1 from public.doc_messages dm
      where dm.id = message_id
        and (dm.member_id = auth.uid() or public.is_admin(auth.uid()))
    )
  );

drop policy if exists "a thread's own member or admin can cheer a message as themselves" on public.doc_message_cheers;
create policy "a thread's own member or admin can cheer a message as themselves"
  on public.doc_message_cheers for insert
  to authenticated
  with check (
    member_id = auth.uid()
    and exists (
      select 1 from public.doc_messages dm
      where dm.id = message_id
        and (dm.member_id = auth.uid() or public.is_admin(auth.uid()))
    )
  );

drop policy if exists "members can remove their own cheer on a doc message" on public.doc_message_cheers;
create policy "members can remove their own cheer on a doc message"
  on public.doc_message_cheers for delete
  to authenticated
  using (member_id = auth.uid());

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'doc_message_cheers'
  ) then
    alter publication supabase_realtime add table public.doc_message_cheers;
  end if;
end $$;


-- ============================================================================
-- migration_064: keep every attempt (CHECKPOINT 8 TUNE UP 17)
-- ============================================================================
-- Until now a member could only have one saved log per weekday workout and
-- one per Deck of WODs card. This removes those two limits, so every attempt
-- is kept as its own row.

-- 1. Remove the one log per workout and one log per card limits.
do $$
declare
  c record;
begin
  for c in
    select conrelid::regclass as table_name, conname
    from pg_constraint
    where contype = 'u'
      and conrelid in ('public.wod_completions'::regclass, 'public.deck_completions'::regclass)
  loop
    execute format('alter table %s drop constraint %I', c.table_name, c.conname);
  end loop;
end $$;

-- 2. The limits also made lookups fast. These keep them fast.
create index if not exists wod_completions_user_day_idx on public.wod_completions (user_id, day_key);
create index if not exists deck_completions_user_card_idx on public.deck_completions (user_id, card_id);

-- 3. A second attempt logged between the app update and this script was saved
--    under a temporary name such as 'mon#<its own id>', which the old limit
--    allowed. This gives those rows their normal name.
update public.wod_completions set day_key = split_part(day_key, '#', 1) where position('#' in day_key) > 0;
update public.deck_completions set card_id = split_part(card_id, '#', 1) where position('#' in card_id) > 0;

-- 4. An app still open on the old version edits and deletes by day or card,
--    which could now mean several attempts at once. From a member's app, one
--    request may only ever change or delete one attempt.
create or replace function public.one_attempt_at_a_time()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.role() = 'authenticated' and (select count(*) from changed_rows) > 1 then
    raise exception 'Please close and reopen the app, then try again.';
  end if;
  return null;
end;
$$;

drop trigger if exists one_attempt_per_update on public.wod_completions;
create trigger one_attempt_per_update
  after update on public.wod_completions
  referencing old table as changed_rows
  for each statement execute function public.one_attempt_at_a_time();

drop trigger if exists one_attempt_per_delete on public.wod_completions;
create trigger one_attempt_per_delete
  after delete on public.wod_completions
  referencing old table as changed_rows
  for each statement execute function public.one_attempt_at_a_time();

drop trigger if exists one_attempt_per_update on public.deck_completions;
create trigger one_attempt_per_update
  after update on public.deck_completions
  referencing old table as changed_rows
  for each statement execute function public.one_attempt_at_a_time();

drop trigger if exists one_attempt_per_delete on public.deck_completions;
create trigger one_attempt_per_delete
  after delete on public.deck_completions
  referencing old table as changed_rows
  for each statement execute function public.one_attempt_at_a_time();

-- ============================================================================
-- Which badges a member has already celebrated (migration_066). One row per
-- member per badge, written when they tap DONE. A fresh install has no badges
-- yet, so there is nothing to mark as already celebrated.
-- ============================================================================
create table if not exists public.badge_celebrations (
  user_id uuid not null references public.profiles (id) on delete cascade,
  badge_id text not null,
  celebrated_at timestamptz not null default now(),
  primary key (user_id, badge_id)
);

alter table public.badge_celebrations enable row level security;

drop policy if exists "members read their own badge celebrations" on public.badge_celebrations;
create policy "members read their own badge celebrations"
  on public.badge_celebrations for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "members add their own badge celebrations" on public.badge_celebrations;
create policy "members add their own badge celebrations"
  on public.badge_celebrations for insert to authenticated
  with check (user_id = auth.uid());

grant select, insert on public.badge_celebrations to authenticated;

-- ============================================================================
-- THE OG badge (migration_075), granted with an in person Monthly Unlimited
-- until Sunday, January 3, 2027 at 5:00 PM New York time. The app has the same
-- cutoff in src/data/badges.ts.
-- ============================================================================
create or replace function public.grant_og_badge()
returns trigger
language plpgsql
security definer
set search_path = public
set lock_timeout = '1s'
as $$
begin
  if now() < timestamptz '2027-01-03 17:00:00 America/New_York' then
    insert into public.badge_grants (user_id, badge_id)
    values (new.user_id, 'og')
    on conflict (user_id, badge_id, period_key) do nothing;
  end if;
  return null;
exception when others then
  -- A badge never gets in the way of a payment.
  raise warning 'grant_og_badge failed for %: %', new.user_id, sqlerrm;
  return null;
end;
$$;

revoke all on function public.grant_og_badge() from public;

drop trigger if exists grant_og_badge on public.subscriptions;
create trigger grant_og_badge
  after insert or update on public.subscriptions
  for each row
  when (new.plan = 'in_person_monthly' and new.status in ('active', 'trialing'))
  execute function public.grant_og_badge();

-- ============================================================================
-- THE HORIZON badge (migration_082), granted with an Online Annual and kept for
-- good.
-- ============================================================================
create or replace function public.grant_horizon_badge()
returns trigger
language plpgsql
security definer
set search_path = public
set lock_timeout = '1s'
as $$
begin
  insert into public.badge_grants (user_id, badge_id)
  values (new.user_id, 'horizon')
  on conflict (user_id, badge_id, period_key) do nothing;
  return null;
exception when others then
  -- A badge never gets in the way of a payment.
  raise warning 'grant_horizon_badge failed for %: %', new.user_id, sqlerrm;
  return null;
end;
$$;

revoke all on function public.grant_horizon_badge() from public;

drop trigger if exists grant_horizon_badge on public.subscriptions;
create trigger grant_horizon_badge
  after insert or update on public.subscriptions
  for each row
  when (new.plan = 'annual' and new.status in ('active', 'trialing'))
  execute function public.grant_horizon_badge();

-- ============================================================================
-- LEGACY counts loaded ahead of sign up (migration_076).
-- ============================================================================

-- 1. The list. Emails are always stored lowercase and trimmed.
create table if not exists public.legacy_counts_pending (
  email text primary key check (email <> '' and email = lower(btrim(email))),
  legacy_count integer not null check (legacy_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.legacy_counts_pending enable row level security;
revoke all on public.legacy_counts_pending from anon, authenticated;
-- An admin signs in as "authenticated" too, so reading is granted to that role
-- and the policy lets only admins see a row.
grant select on public.legacy_counts_pending to authenticated;

drop policy if exists "only admins read pending legacy counts" on public.legacy_counts_pending;
create policy "only admins read pending legacy counts"
  on public.legacy_counts_pending for select
  to authenticated
  using (public.is_admin(auth.uid()));

create or replace function public.tidy_legacy_count_pending()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.email := lower(btrim(new.email));
  if tg_op = 'UPDATE' and (new.email, new.legacy_count) is distinct from (old.email, old.legacy_count) then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists tidy_legacy_count_pending on public.legacy_counts_pending;
create trigger tidy_legacy_count_pending
  before insert or update on public.legacy_counts_pending
  for each row execute function public.tidy_legacy_count_pending();

-- 2. A new profile starts with its count. This runs before the row is saved,
--    so the number is there for the member's very first read.
create or replace function public.start_with_legacy_count()
returns trigger
language plpgsql
security definer
set search_path = public
set lock_timeout = '1s'
as $$
declare
  v_count integer;
begin
  select p.legacy_count into v_count
  from auth.users u
  join public.legacy_counts_pending p on p.email = lower(btrim(u.email))
  where u.id = new.id;

  new.legacy_starting_count := greatest(new.legacy_starting_count, v_count);
  return new;
exception when others then
  -- A count never gets in the way of a sign up.
  raise warning 'start_with_legacy_count failed for %: %', new.id, sqlerrm;
  return new;
end;
$$;

revoke all on function public.start_with_legacy_count() from public;

drop trigger if exists start_with_legacy_count on public.profiles;
create trigger start_with_legacy_count
  before insert on public.profiles
  for each row execute function public.start_with_legacy_count();

-- 3. A count loaded after the member already signed up.
create or replace function public.apply_legacy_count_pending()
returns trigger
language plpgsql
security definer
set search_path = public
set lock_timeout = '1s'
as $$
begin
  -- Lets this one update past enforce_legacy_starting_count_admin_only. It is
  -- off again right after, and a failure puts it back by itself.
  perform set_config('docsfitness.applying_legacy_count', 'on', true);
  update public.profiles
  set legacy_starting_count = new.legacy_count
  where id in (select u.id from auth.users u where lower(btrim(u.email)) = new.email)
    and legacy_starting_count < new.legacy_count;
  perform set_config('docsfitness.applying_legacy_count', 'off', true);
  return null;
exception when others then
  -- The count stays on the list. Loading it again tries again.
  raise warning 'apply_legacy_count_pending failed: %', sqlerrm;
  return null;
end;
$$;

revoke all on function public.apply_legacy_count_pending() from public;

drop trigger if exists apply_legacy_count_pending on public.legacy_counts_pending;
create trigger apply_legacy_count_pending
  after insert or update on public.legacy_counts_pending
  for each row execute function public.apply_legacy_count_pending();

-- ============================================================================
-- Community post drafts, admin only (migration_077).
-- ============================================================================

create table if not exists public.post_drafts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title text not null default '',
  body text not null default '',
  category text not null default 'General',
  -- Who was picked from the @mention list, so they are told when it is posted.
  mentions jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists post_drafts_author_updated_idx
  on public.post_drafts (author_id, updated_at desc);

alter table public.post_drafts enable row level security;
revoke all on public.post_drafts from anon, authenticated;
-- An admin signs in as "authenticated" too, so the role gets the table and the
-- policy lets only an admin through, and only to their own drafts.
grant select, insert, update, delete on public.post_drafts to authenticated;

drop policy if exists "only admins use their own post drafts" on public.post_drafts;
create policy "only admins use their own post drafts"
  on public.post_drafts for all
  to authenticated
  using (author_id = auth.uid() and public.is_admin(auth.uid()))
  with check (author_id = auth.uid() and public.is_admin(auth.uid()));

-- ============================================================================
-- Everything above this line is the full backend. Run it once, in full.
-- ============================================================================


-- ============================================================================
-- WEEKLY RELEASES CHECKLIST (migration_079), admin only. One row is one day
-- bubble Doc has ticked; no row means not ticked.
-- ============================================================================
create table if not exists public.scheduled_week_ticks (
  week_id uuid not null references public.scheduled_weeks (id) on delete cascade,
  slot text not null check (slot in ('mon', 'tue', 'cow', 'thu', 'fri')),
  ticked_at timestamptz not null default now(),
  primary key (week_id, slot)
);

alter table public.scheduled_week_ticks enable row level security;
revoke all on public.scheduled_week_ticks from anon, authenticated;
-- An admin signs in as "authenticated" too, so the role gets the table and the
-- policy lets only an admin through.
grant select, insert, delete on public.scheduled_week_ticks to authenticated;

drop policy if exists "only admins use the weekly checklist" on public.scheduled_week_ticks;
create policy "only admins use the weekly checklist"
  on public.scheduled_week_ticks for all
  to authenticated
  using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

-- ============================================================================
-- ADD A CLASS (migration_083), admin only. A class that happens only once: a
-- template with no weekdays, so it never repeats, and one session from it.
-- ============================================================================
create or replace function public.admin_add_one_time_class(
  p_class_name text,
  p_class_type text,
  p_date date,
  p_start_time time,
  p_capacity integer default 50
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := btrim(coalesce(p_class_name, ''));
  v_pilates boolean := p_class_type = 'Group Mat Pilates';
  v_capacity integer := p_capacity;
  v_price integer;
  v_price_id text;
  v_key text;
  v_id uuid;
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'FORBIDDEN: only an admin may add a class.';
  end if;
  if v_name = '' or length(v_name) > 60 then
    raise exception 'BAD_NAME: Enter a class name, 60 letters or fewer.';
  end if;
  if p_class_type is null
    or p_class_type not in ('Kettlebell Strength', 'Kettlebell Cardio', 'Hybrid', 'Group Mat Pilates') then
    raise exception 'BAD_TYPE: Pick a class type.';
  end if;
  if p_date is null or p_start_time is null
    or ((p_date + p_start_time) at time zone 'America/New_York') <= now() then
    raise exception 'BAD_TIME: Pick a date and time that are still ahead.';
  end if;

  -- Pilates keeps its own rules: everyone pays its price, and it has no limit.
  if v_pilates then
    v_capacity := null;
    select price_cents, stripe_price_id into v_price, v_price_id
    from public.class_templates where class_key = 'pilates-wed-830a';
    v_price := coalesce(v_price, 2000);
  elsif v_capacity is null or v_capacity < 1 or v_capacity > 500 then
    raise exception 'BAD_CAPACITY: Capacity must be a number from 1 to 500.';
  end if;

  -- The same class at the same time always gets the same key, so a second tap
  -- can never add it twice.
  v_key := 'once-' || to_char(p_date, 'YYYY-MM-DD') || '-' || to_char(p_start_time, 'HH24MI')
    || '-' || left(md5(lower(v_name)), 8);

  insert into public.class_templates
    (class_key, class_name, class_type, start_time_local, weekdays, default_capacity, is_guest_class, price_cents, stripe_price_id, active)
  values
    (v_key, v_name, p_class_type, p_start_time, '{}'::smallint[], v_capacity, v_pilates, v_price, v_price_id, false)
  on conflict (class_key) do nothing;

  insert into public.class_sessions
    (class_key, session_date, start_time_local, class_name, class_type, capacity, is_guest_class, price_cents, stripe_price_id)
  values
    (v_key, p_date, p_start_time, v_name, p_class_type, v_capacity, v_pilates, v_price, v_price_id)
  on conflict (class_key, session_date) do nothing
  returning id into v_id;

  if v_id is null then
    raise exception 'ALREADY_ADDED: That class is already on the schedule. If it was canceled, restore it from the roster.';
  end if;
  return v_id;
end;
$$;

revoke all on function public.admin_add_one_time_class(text, text, date, time, integer) from public, anon;
grant execute on function public.admin_add_one_time_class(text, text, date, time, integer) to authenticated;

-- ============================================================================
-- RUN THIS BLOCK SEPARATELY AFTER DOC CREATES HIS OWN ACCOUNT IN THE APP
-- ============================================================================
-- Sign up for a real account in the app first (the normal WELCOME screen —
-- email + password), so a profile row exists to promote. Then come back
-- here, replace YOUR_EMAIL_HERE with the exact email used to sign up, and
-- run just this statement by itself.

update public.profiles
set is_admin = true
where id = (select id from auth.users where email = 'YOUR_EMAIL_HERE');

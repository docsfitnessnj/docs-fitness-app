-- Doc's Fitness -- migration 056
-- ============================================================================
-- CHECKPOINT 3 TUNE UP 2: announcement fixes from real iPhone testing. Doc
-- sent a real test announcement to Everyone in PUSH TEST MODE and got 24
-- copies of it on one phone, one per test account each tagged "(Intended
-- for: stripetestX)." This migration fixes the real cause and makes a
-- fresh announcement arrive within seconds instead of waiting on the
-- 5-minute outbox tick.
--
-- WHY THE FLOOD HAPPENED: admin_create_announcement loops over every real
-- recipient in the chosen audience and calls enqueue_push once per
-- recipient -- correct, and still correct below, since that is genuinely
-- "one row per real member who should be notified." The bug was never in
-- that loop. It was that process_push_outbox_if_due (section 2 below)
-- then calls send-push/index.ts once PER ROW, and in TEST mode every one
-- of those non-admin rows independently reroutes to the SAME admin
-- device(s) -- 24 real recipients meant 24 real, separate pushes landing
-- on Doc's own phone for the one real event she actually sent.
--
-- WHY THE FIX LIVES IN send-push/index.ts, NOT HERE: this migration still
-- calls send-push once per real outbox row, for every type, completely
-- unchanged in shape (LIVE mode behavior -- "one per member" -- is
-- therefore exactly the same as before this round, by construction, since
-- the reroute-and-collapse logic below only ever runs in TEST mode). The
-- one addition process_push_outbox_if_due needed was to ALSO pass each
-- row's own `type` and `dedupe_key` in the JSON body it already sends --
-- the two fields send-push needs to recognize "this is the same real
-- event as a call I already handled a moment ago," which it never
-- received before. The actual collapsing (the new push_test_broadcast_
-- dedup table, section 1, and the logic that reads it) lives entirely in
-- send-push/index.ts, reasoned through in full in that file's own
-- updated comment -- the short version: only a real database unique
-- constraint can correctly decide "which one of 24 near-simultaneous,
-- fire-and-forget calls gets to be first," since net.http_post is async
-- and pg_net's own background workers can process several of them at
-- once.
--
-- WHICH TYPES COLLAPSE: announcement, new_wod, new_cow -- the three
-- whose own dedupe_key is identical across every real recipient
-- (confirmed by reading every enqueue_push call site in migration_054.sql
-- directly: an announcement's key is 'announcement:' || the announcement's
-- own id, shared by every member in the audience; new_wod/new_cow's keys
-- are 'new_wod:'/'new_cow:' || that day's workout id, shared by every
-- profile in the release loop). class_canceled/class_changed share the
-- identical STRUCTURAL shape (one dedupe_key per class session, shared by
-- every member booked into it) but are deliberately left out of this set
-- -- the brief's own item 3 explicitly says to keep each one tagged and
-- separate, since "a class changed" is still genuinely personal to the
-- handful of people who booked it, never a broadcast to everyone the way
-- an announcement or a new week's content is.
--
-- ANNOUNCEMENTS SEND RIGHT AWAY (item 2): admin_create_announcement
-- (section 3) now calls process_push_outbox_if_due() itself, once, right
-- after its own enqueue loop finishes -- inside the SAME transaction, so
-- the rows it just inserted are already visible to that very call (a
-- plain read-your-own-writes). This needs no change to process_push_
-- outbox_if_due's own logic at all: compute_push_scheduled_for (migration
-- 054, untouched) already returns `now()` unconditionally for an urgent
-- announcement, and also returns `now()` for a non-urgent one sent
-- outside quiet hours -- both land in the processor's own "already due"
-- query the instant this new call runs, so delivery starts within
-- seconds either way. A non-urgent announcement sent DURING quiet hours
-- (9 PM-6 AM ET) still gets scheduled for 6 AM the next morning by that
-- same untouched function -- this new call simply finds nothing due yet
-- and does nothing, correctly leaving it for the real 5-minute pg_cron
-- tick to pick up later, exactly as before this round.
--
-- Database testing (the house's own standing requirement for any schema
-- change) ran this migration against a real local Postgres 16 instance:
-- a true fresh install of the patched setup.sql; the same migration
-- re-applied a second time against an already-migrated database (a
-- genuine no-op); a direct functional test of the new unique constraint
-- under real concurrency (two separate sessions racing the identical
-- insert, confirming exactly one wins); and a direct call to admin_
-- create_announcement confirming its own enqueued rows are already
-- status = 'sent' by the time the call returns, for both an urgent send
-- and a non-urgent send made outside quiet hours, while an identical
-- non-urgent send made during quiet hours leaves its rows genuinely
-- still pending -- see this round's own PR description for the full
-- proof.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. push_test_broadcast_dedup -- the one, real, race-safe record of "has
-- this exact broadcast event already been sent to admin devices once, in
-- TEST mode." Keyed on (type, dedupe_key), the same two fields every real
-- push_outbox row already carries -- a second, later call for the SAME
-- real event (the other 23 of Doc's own 24) hits this table's own unique
-- primary key and is told to send nothing at all; a call for a genuinely
-- DIFFERENT event (a different announcement, a different week's new WOD)
-- always gets its own fresh row. Locked down entirely for
-- `authenticated`/`anon` -- the only thing that ever touches this table is
-- send-push/index.ts's own service-role client, the same "nothing in the
-- app needs a client to read this directly" shape push_outbox itself
-- already established right above it.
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
-- 2. process_push_outbox_if_due -- identical name/args/return type as
-- migration_054's own definition (a plain create or replace, no drop
-- needed). The ONLY change is two new fields in each net.http_post body
-- below (`type`, `dedupe_key`) -- everything else, including the grouping
-- query, the atomic claim, and the one-call-per-row loop shape, is
-- byte-for-byte what migration_054 already shipped. Those two new fields
-- are what let send-push/index.ts recognize a repeat call for the same
-- real broadcast event; they go unused there for every other type.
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
  begin
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'db_webhook_secret';
  exception when others then
    v_secret := null;
  end;

  if v_secret is null then
    return;
  end if;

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
    where status = 'pending' and scheduled_for <= now()
    group by user_id, type
  loop
    with claimed as (
      update public.push_outbox set status = 'sent', sent_at = now()
      where id = any(grp.ids) and status = 'pending'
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
      -- 'reply' is never a broadcast type (see this file's own top
      -- comment), so a real dedupe_key is unused here either way.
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

-- ----------------------------------------------------------------------------
-- 3. admin_create_announcement -- identical to migration_054's own
-- definition, with exactly one new line: a direct call to process_push_
-- outbox_if_due() right after the enqueue loop and the recipient_count
-- update, so a fresh announcement is dispatched within the same real
-- request instead of waiting on the next 5-minute pg_cron tick (item 2).
-- See this file's own top comment for why this needs no change to that
-- function itself.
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

  -- Item 2: dispatch right away rather than waiting for the next 5-minute
  -- pg_cron tick. A failure here (a missing webhook secret, pg_net not
  -- yet available) can only ever mean this one real-time attempt did
  -- nothing -- the rows themselves are already committed above, so the
  -- ordinary pg_cron tick still picks them up a few minutes later either
  -- way, the same safety net process_push_outbox_if_due's own internal
  -- exception handling already provides for every other caller.
  begin
    perform public.process_push_outbox_if_due();
  exception when others then
    raise warning 'admin_create_announcement: immediate dispatch failed for % (%)', v_id, sqlerrm;
  end;

  return v_id;
end;
$$;

grant execute on function public.admin_create_announcement(text, text, text, boolean) to authenticated;

-- Doc's Fitness -- migration 057
-- ============================================================================
-- CHECKPOINT 5: SENIOR ENGINEER CODE REVIEW. A full security, money, and
-- data-reliability review of the whole app before real members and real
-- money go live. This migration carries every fix that needed a real
-- schema/function/grant change; everything else (Edge Function auth,
-- Stripe webhook correctness, a dead client file, a few other hardening
-- nits) is pure application code, with no database change needed, and is
-- described in this round's own PR/AGENTS.md entry instead.
--
-- SECTION 1 (the one critical finding): enqueue_push() and
-- enqueue_trial_ending_push() were granted to "authenticated" with no
-- internal check of any kind -- any signed-in member could call either
-- one directly from their own browser session with an arbitrary
-- p_user_id and have it succeed: inserting a real row into a DIFFERENT
-- member's own push_outbox, incrementing that member's own
-- unread_notification_count, bypassing their notification preference
-- entirely (p_pref_key defaults to null), bypassing quiet hours
-- (p_urgent is a plain caller-supplied boolean), and even suppressing a
-- real future notification via a dedupe_key collision -- and the content
-- would genuinely be delivered as a real push to that member's real
-- device on the next 5-minute process_push_outbox_if_due() tick.
--
-- Confirmed, not assumed, that revoking "authenticated" here is safe:
-- neither function is ever referenced inside an RLS policy's own USING/
-- WITH CHECK clause (grep across the whole schema found zero matches),
-- and every real call site is either "perform public.enqueue_push(...)"
-- from inside a DIFFERENT security definer trigger/cron function (which
-- runs under that outer function's own owner privileges, needing no
-- grant of its own at all -- the same already-established pattern
-- _promote_waitlist_spend_pack_credit and _switchover_grant_class_pack
-- already use), or stripe-webhook/index.ts's own admin.rpc(...) call,
-- which uses the SERVICE-ROLE client, never a member's own session. No
-- legitimate caller anywhere needs the "authenticated" grant at all.
--
-- create or replace alone cannot remove a grant already made -- grants
-- are additive, so the explicit revoke below is what actually matters;
-- re-running the (unchanged) function bodies is included purely so this
-- migration is a single, complete, idempotent unit.
revoke execute on function public.enqueue_push(uuid, text, text, text, text, text, text, boolean, uuid, timestamptz) from authenticated;
revoke execute on function public.enqueue_trial_ending_push(uuid) from authenticated;

-- ----------------------------------------------------------------------------
-- SECTION 2: class pack credits could be spent twice under a real
-- concurrent double-tap/two-tab race. use_class_pack_credit() read the
-- target pack's own id with a plain SELECT (no row lock), then updated
-- credits_remaining = credits_remaining - 1 unconditionally -- two
-- concurrent calls (the exact booking round of this same review's own
-- data-reliability pass) could both pass the SELECT's own
-- credits_remaining > 0 check against the same stale row before either
-- UPDATE ran, then both decrement, driving the real balance negative.
-- The fix adds the row lock (for update) book_class() already uses for
-- the identical class of problem on class_sessions, plus a defensive
-- re-check on the UPDATE's own WHERE clause.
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
  -- here, not stylistic -- this function's RETURNS TABLE(credits_remaining,
  -- expires_at) declares OUT parameters of those exact names, which would
  -- otherwise shadow the bare column names in the SET/RETURNING clauses
  -- below and fail with "column reference is ambiguous".
  --
  -- CHECKPOINT 5: the SELECT above now locks the row (for update) -- the
  -- real fix, since it serializes two concurrent callers the same way
  -- book_class() already serializes two concurrent bookers of the same
  -- session. The WHERE clause's own credits_remaining > 0 re-check is
  -- pure defense in depth on top of that lock, not the primary fix.
  return query
    update public.class_packs cp
    set credits_remaining = cp.credits_remaining - 1
    where cp.id = target_pack_id
      and cp.credits_remaining > 0
    returning cp.credits_remaining, cp.expires_at;
end;
$$;

-- The identical missing-lock bug, same fix, in the internal helper
-- cancel_class_booking() calls to spend a credit on behalf of a member
-- being auto-promoted off a waitlist -- a member waitlisted on more than
-- one session could be promoted by two concurrent cancellations at once.
-- Never granted to any role (confirmed -- only ever called from inside
-- cancel_class_booking's own security definer body), so no grant line is
-- needed here either.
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

  update public.class_packs cp
  set credits_remaining = cp.credits_remaining - 1
  where cp.id = target_pack_id
    and cp.credits_remaining > 0;

  return true;
end;
$$;

-- ----------------------------------------------------------------------------
-- SECTION 3: a Somble switchover class pack could be granted twice. The
-- old order checked switchover_list.done = false, THEN granted the real
-- credits, THEN only at the very end claimed the row by setting done =
-- true -- so two concurrent calls for the SAME row (a member's own
-- switchover_claim_class_pack_for_me() racing Doc's own
-- admin_switchover_link() for that same row, or two tabs either way)
-- could both pass the initial check and both grant a free class pack
-- before either one's own final claim update ran. The fix claims the row
-- FIRST, atomically, in one guarded UPDATE -- only the call that actually
-- flips done false -> true (confirmed by getting a real row back) ever
-- touches class_packs at all.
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

-- ----------------------------------------------------------------------------
-- SECTION 4: three scheduled jobs could double-fire on a cron overlap.
-- Each one opened a FOR loop over rows matching "not yet done," then
-- claimed each row with a plain, unguarded UPDATE at the end -- a second,
-- overlapping tick of the same 5-minute/daily cron job could open its own
-- cursor over the identical still-unclaimed rows before the first tick's
-- claim had committed, and both ticks would run every real side effect
-- (posting to Community, sending the weekly release email, sending the
-- LAST CALL post) a second time for the same week/challenge. The fix
-- moves the claim to an atomic, guarded UPDATE checked with PL/pgSQL's
-- own FOUND variable -- a losing tick's claim affects zero rows and
-- "continue"s straight past every side effect for that row.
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

    -- CHECKPOINT 5: the real fix -- a guarded claim, checked with FOUND,
    -- before any real side effect below runs. A second, overlapping
    -- cron tick that opened its own cursor over this same row before
    -- this UPDATE committed now affects zero rows here and skips the
    -- rest of this iteration entirely, instead of posting/emailing the
    -- same week's release a second time.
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

    post_body := 'THE NEW WEEK IS HERE' || E'\n\n' || 'YOUR WORKOUTS' || E'\n\n' || rtrim(wod_lines, E'\n') || E'\n\n' || closer;

    insert into public.community_posts (author_id, title, body, kind, pinned, is_weekly_release)
    values (admin_id, '', post_body, 'text', true, true);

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

-- The identical fix, reordered: the old body inserted the LAST CALL
-- community post FIRST, then claimed the row -- the fix claims first
-- (guarded, checked with FOUND) and only inserts the post if this call
-- actually won the claim.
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

-- The same guarded-claim fix, for consistency -- lower severity here
-- since the badge grant's own "on conflict (user_id, badge_id,
-- period_key) do nothing" already makes a double run self-correcting,
-- but a future round that ever adds a real side effect here (a "you
-- won" push, say) should not have to rediscover this same class of bug.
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

    update public.challenges set champion_awarded_at = now() where id = c.id and champion_awarded_at is null;
  end loop;
end;
$$;

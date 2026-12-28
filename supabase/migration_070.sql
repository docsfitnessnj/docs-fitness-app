-- CHECKPOINT 8 UX ROUND 29: a new title on the automatic weekly release post.
-- Safe to run any number of times.
--
-- 1. The release function, exactly as in migration_057.sql, with only the
--    post's first line changed.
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

    post_body := 'YOUR NEW WEEK OF WORKOUTS IS HERE' || E'\n\n' || 'YOUR WORKOUTS' || E'\n\n' || rtrim(wod_lines, E'\n') || E'\n\n' || closer;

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

-- 2. Posts already published get the same first line. Only automatic release
--    posts that still open with one of the two old titles are touched, and
--    everything after the first line stays exactly as it was.
update public.community_posts
set body = regexp_replace(body, '^THE NEW WEEK IS (HERE|LIVE)[^\r\n]*', 'YOUR NEW WEEK OF WORKOUTS IS HERE')
where is_weekly_release = true
  and body ~ '^THE NEW WEEK IS (HERE|LIVE)';

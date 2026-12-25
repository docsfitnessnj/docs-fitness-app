-- Class reminders and booking confirmations. Safe to run more than once.
--
-- 1. A reminder's inbox item and app icon badge used to appear the moment a
--    class was booked, with only the push itself waiting. Now nothing shows
--    before the reminder's own time.
-- 2. Reminders name the real day, date and time, and follow a class that is
--    moved or canceled.
-- 3. Booking a class sends a confirmation right away.
-- 4. Reminders already waiting are reworded, and their early inbox items
--    removed. They come back at the right time.

-- A scheduled item for a member who has that push switched off: it goes into
-- their inbox when it is due, and no push is sent.
alter table public.push_outbox
  add column if not exists inbox_only boolean not null default false;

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

update public.push_outbox o
set title = r.title, body = r.body, scheduled_for = r.send_at
from public.class_bookings b
join public.class_sessions cs on cs.id = b.session_id
cross join lateral public.class_reminder_for(cs.start_at) r
where o.type = 'class_reminder' and o.status = 'pending'
  and o.dedupe_key = 'class_reminder:' || b.id::text and o.user_id = b.user_id
  and r.send_at > now();

delete from public.notifications n
using public.push_outbox o
where o.type = 'class_reminder' and o.status = 'pending' and o.scheduled_for > now()
  and n.user_id = o.user_id and n.dedupe_key = o.dedupe_key;

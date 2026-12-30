-- ============================================================================
-- LAUNCH WIPE: RESTORE
-- ============================================================================
-- Puts back every account and every row that launch_wipe_delete.sql removed,
-- reading everything from the launch_wipe_backup schema. This is a safety
-- net. Doc should not need it.
--
-- Safe to run when nothing was wiped: it finds no backup, says so, and
-- changes nothing. Safe to run twice: a row that is already back is left
-- alone. The backup itself is never changed.
--
-- DATE LOCK: like the delete script, this refuses to run on or after
-- January 2, 2027 (America/New York time), checked before anything else.
--
-- Triggers are off while this runs, for this one transaction only. With
-- them on, putting back a booking or an account would send real emails and
-- notifications. That also switches off the database's own link checks, so
-- the last step checks every link by hand and undoes everything if one is
-- broken.
--
-- Members sign in again after a restore, with the same password.
-- ============================================================================

begin;

do $$
declare
  v_cols text;
  v_emails text;
  v_broken bigint;
  r record;
begin
  if (now() at time zone 'America/New_York') >= timestamp '2027-01-02 00:00:00' then
    raise exception 'Launch wipe is locked. It can never run on or after January 2, 2027.';
  end if;

  if to_regclass('launch_wipe_backup.users') is null then
    raise exception 'Nothing to restore. No launch wipe backup was found. Nothing was changed.';
  end if;

  select string_agg(b.email, ', ') into v_emails
  from launch_wipe_backup.users b
  join auth.users u on lower(u.email) = lower(b.email) and u.id <> b.id;
  if v_emails is not null then
    raise exception 'These people signed up again after the wipe, so their old accounts cannot come back: %. Nothing was changed.', v_emails;
  end if;

  set local session_replication_role = replica;

  -- Every backup table except the two that only keep notes. Only columns
  -- the real table lets us write are named: auth.users.confirmed_at and
  -- auth.identities.email are worked out by Postgres itself.
  for r in
    select c.relname as t, case when c.relname in ('users', 'identities') then 'auth' else 'public' end as s
    from pg_class c
    where c.relnamespace = 'launch_wipe_backup'::regnamespace
      and c.relkind = 'r'
      and c.relname not in ('report', 'fk_adjustments')
  loop
    select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into v_cols
    from information_schema.columns
    where table_schema = r.s and table_name = r.t and is_generated = 'NEVER';

    execute format(
      'insert into %I.%I (%s) select %s from launch_wipe_backup.%I on conflict do nothing',
      r.s, r.t, v_cols, v_cols, r.t
    );
  end loop;

  update public.scheduled_weeks w set created_by = a.old_value
    from launch_wipe_backup.fk_adjustments a
    where a.table_name = 'scheduled_weeks' and a.row_id = w.id and w.created_by is null;
  update public.switchover_list w set linked_user_id = a.old_value
    from launch_wipe_backup.fk_adjustments a
    where a.table_name = 'switchover_list' and a.row_id = w.id and w.linked_user_id is null;

  set local session_replication_role = origin;

  for r in
    select k.conrelid::regclass as child, k.confrelid::regclass as parent, c.attname as child_col, p.attname as parent_col
    from pg_constraint k
    join pg_attribute c on c.attrelid = k.conrelid and c.attnum = k.conkey[1]
    join pg_attribute p on p.attrelid = k.confrelid and p.attnum = k.confkey[1]
    where k.contype = 'f'
      and (k.connamespace = 'public'::regnamespace or k.conrelid = 'auth.identities'::regclass)
  loop
    execute format(
      'select count(*) from %s c where c.%I is not null and not exists (select 1 from %s p where p.%I = c.%I)',
      r.child, r.child_col, r.parent, r.parent_col, r.child_col
    ) into v_broken;
    if v_broken > 0 then
      raise exception 'Restore stopped. % row(s) in % point at something in % that no longer exists. Nothing was changed.', v_broken, r.child, r.parent;
    end if;
  end loop;
end $$;

commit;

-- ============================================================================
-- Final report. "missing" should be 0 on every line.
-- ============================================================================
select
  t.table_name,
  (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from launch_wipe_backup.%I', t.name), false, true, '')))[1]::text::bigint as in_backup,
  (xpath('/row/n/text()', query_to_xml(format(
    'select count(*) as n from launch_wipe_backup.%I b where not exists (select 1 from %s x where (%s))',
    t.name, t.table_name, t.same_row), false, true, '')))[1]::text::bigint as missing
from (
  select
    p.table_name,
    split_part(p.table_name, '.', 2) as name,
    (
      select string_agg(format('x.%I = b.%I', a.attname, a.attname), ' and ')
      from pg_index i
      join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
      where i.indisprimary and i.indrelid = p.table_name::regclass
    ) as same_row
  from (select distinct table_name from launch_wipe_backup.report) p
) t
order by t.table_name;

-- CHECKPOINT 8 TUNE UP 12, item 3 -- edit and unsend, the same way
-- Instagram does it, in both DOC'S GROUP CHAT (group_chat_messages) and
-- Message Doc (doc_messages).
--
-- Unsend already existed in both places before this migration -- group
-- chat as a soft delete (the `deleted` boolean, enforced by the existing
-- "own message or admin can soft delete" UPDATE policy plus the trigger
-- this migration replaces), Message Doc as a real hard DELETE (the
-- existing "the sender or admin can unsend a message" DELETE policy,
-- completely untouched by this migration). Neither table could be EDITED
-- at all before this migration -- there was no UPDATE policy on
-- doc_messages whatsoever, and group_chat_messages' own UPDATE policy,
-- while permissive enough at the RLS layer, was fully blocked from ever
-- changing `body` by the trigger this migration replaces.
--
-- The one new rule in both tables: only the sender may ever change a
-- message's own text, never admin on someone else's behalf (the brief is
-- explicit that a member can only edit or unsend their OWN messages, and
-- the admin exception it names is unsend-anyone in group chat specifically
-- -- never edit-anyone, in either surface). Admin's existing ability to
-- unsend anyone's message is left exactly as it already was in both
-- tables: the pre-existing group_chat_messages UPDATE policy (soft delete)
-- and the pre-existing doc_messages DELETE policy (hard delete) are both
-- completely untouched by this migration.

-- 1. group_chat_messages: a new, nullable edited_at column, and the
-- trigger that governs which columns a plain member's own UPDATE may ever
-- touch. The OLD trigger (enforce_group_chat_message_delete_only, created
-- in an earlier round) blocked every change to body/media_url/media_type
-- /thumbnail_url/created_at/sender_id outright, and separately blocked
-- un-deleting. This replaces it with a version that still blocks all of
-- that, still blocks un-deleting, but now ALSO allows `body` to change --
-- only when the caller is the original sender, and only while the message
-- isn't already deleted -- stamping edited_at the moment it genuinely
-- does. No RLS policy change is needed on this table at all: the existing
-- "own message or admin can soft delete" UPDATE policy already permits
-- both the sender and admin to run an UPDATE at the RLS layer; this
-- trigger is where the real body-edit restriction (sender only, never
-- admin) actually lives, the same split this table's own delete-only
-- trigger already used for every other locked column.
alter table public.group_chat_messages
  add column if not exists edited_at timestamptz;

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
  for each row
  execute function public.enforce_group_chat_message_edit_rules();

-- The old function is dropped only after the trigger that used it has
-- already been replaced above -- never retroactively edited, just retired,
-- the same convention every other superseded function in this schema's
-- history already follows.
drop function if exists public.enforce_group_chat_message_delete_only();

-- 2. doc_messages: the identical shape, but this table never had an
-- UPDATE policy of any kind before this migration (only SELECT, INSERT,
-- and the pre-existing, untouched "the sender or admin can unsend a
-- message" DELETE policy) -- so both the policy and the trigger are brand
-- new here, not a replacement of anything.
alter table public.doc_messages
  add column if not exists edited_at timestamptz;

drop policy if exists "the sender can edit their own message" on public.doc_messages;
create policy "the sender can edit their own message"
  on public.doc_messages for update
  to authenticated
  using (sender_id = auth.uid())
  with check (sender_id = auth.uid());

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
  for each row
  execute function public.enforce_doc_message_edit_rules();

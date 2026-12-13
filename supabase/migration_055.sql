-- Doc's Fitness -- migration 055
-- ============================================================================
-- CHECKPOINT 3 TUNE UP 1: unread number on the app icon. The real home
-- screen app icon badge (the Badging API -- navigator.setAppBadge/
-- clearAppBadge), kept correct per member, across however many devices
-- they have, by a single server-side counter rather than any client-side
-- guess.
--
-- WHY ONE PLAIN INTEGER COLUMN, NOT A SEPARATE "UNREAD ITEMS" TABLE: the
-- badge is a single number, never a list a member can browse or mark read
-- item by item (there is no notification inbox screen anywhere in this
-- app). A running counter on profiles, incremented at the exact moment a
-- countable push is enqueued and zeroed on open, is the whole mechanism
-- the brief asks for -- a second table would track the same one fact with
-- more moving parts, not a more correct one.
--
-- WHY THE INCREMENT LIVES INSIDE enqueue_push, NOT A SEPARATE TRIGGER OR A
-- SECOND CALL AT EVERY CALL SITE: enqueue_push (migration_054) is already
-- the one place every notification in this app is created, and it already
-- carries the two real guards ("never notify your own action," "respect
-- the member's own switch") this round's own "only count it if it was
-- actually going to be sent" rule needs too. Doing the count here, right
-- after the real insert, means every one of migration_054's own callers
-- (class cancel/reschedule, replies, mentions, announcements, the Sunday
-- release) is covered automatically, with nothing to get wrong at a second
-- site -- and a notification that got skipped (an actor-is-the-target
-- short circuit, a pref that's off, a genuine on-conflict duplicate) is
-- never counted, since none of those paths ever reach a real insert.
--
-- "BUNDLED QUIET HOUR REPLIES COUNT AS THE REAL NUMBER, NOT 1": true by
-- construction, not by anything process_push_outbox_if_due has to do
-- specially -- each of the N waiting replies already incremented the
-- counter by exactly 1 of its own, back when it was first enqueued (hours,
-- maybe, before the 6 AM bundle ever fires); bundling three rows into one
-- push changes how many NOTIFICATIONS are shown, never how many times the
-- counter was already incremented for those three real, separate events.
--
-- "SEND THE CURRENT COUNT INSIDE EACH PUSH SO THE BADGE IS ALWAYS RIGHT":
-- deliberately NOT computed here, in process_push_outbox_if_due (that
-- function is completely untouched by this migration) -- the one place
-- that actually, finally knows WHICH device(s) a push is really landing on
-- is send-push/index.ts itself, AFTER PUSH TEST MODE's own reroute (if
-- any) has already decided the real recipient list. send-push now looks
-- up each real, final recipient's own live unread_notification_count
-- right before encrypting their own payload -- a plain pass-through of a
-- count computed earlier, for the ORIGINAL target user_id, would be wrong
-- the moment TEST mode reroutes to a different admin device entirely (see
-- send-push/index.ts's own updated comment for the full reasoning).
--
-- A DELIBERATE, REPORTED GAP: resetting the count is a dedicated
-- security-definer RPC (reset_unread_notification_count, below) rather
-- than a raw client PATCH on profiles -- not because a raw PATCH would be
-- refused (profiles' own general "members update their own row" policy has
-- no per-column lock on this one, unlike has_used_trial/legacy_starting_
-- count/in_person_plan, each of which is genuinely security- or
-- money-sensitive and guarded by its own trigger). A member who directly
-- wrote a huge number into their own unread_notification_count would only
-- ever inflate their OWN icon badge, with no effect on anyone else, on any
-- real notification delivery, or on anything money- or access-related --
-- so no guard trigger was added for this round. The dedicated RPC is used
-- anyway because it is the simplest, already-established shape for "the
-- one real write this screen/flow ever needs to make," matching this
-- schema's own convention for every other explicit, single-purpose write
-- (switchover_claim_class_pack_for_me, increment_announcement_reach), not
-- because the column needed locking down.
--
-- PUSH TEST MODE (item 5) is completely untouched -- send-push's own
-- reroute-to-admin-devices logic (migration_054, send-push/index.ts) is
-- not touched by this migration at all; the badge this round adds is
-- carried as one more field inside the SAME payload that logic already
-- builds, read per actual recipient (see send-push/index.ts's own updated
-- comment) rather than blindly forwarded, so a TEST-mode admin device
-- always shows ITS OWN real badge count, never a borrowed one.
--
-- Database testing (the house's own standing requirement for any schema
-- change) ran this migration against a real local Postgres 16 instance: a
-- true fresh install of the patched setup.sql; the same migration
-- re-applied a second time against an already-migrated database (a
-- genuine no-op); and direct functional tests of enqueue_push's own new
-- increment (countable vs. not, a genuine insert vs. an on-conflict
-- no-op, the actor-is-target/pref-off early returns never counting), a
-- real reply bundle of 3 landing as +3 not +1 (three separate enqueue_push
-- calls, each its own real insert), and reset_unread_notification_count
-- zeroing only the calling account's own row -- see this round's own PR
-- description for the full proof.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. profiles.unread_notification_count -- the one real counter the app
-- icon badge is ever set from. Starts at 0 for every existing account;
-- never negative (the check constraint is a defensive backstop only --
-- nothing in this migration's own logic can ever drive it below 0, since
-- the only decrement is reset_unread_notification_count's own flat "set
-- to 0," never a subtraction).
-- ----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists unread_notification_count integer not null default 0 check (unread_notification_count >= 0);

-- ----------------------------------------------------------------------------
-- 2. enqueue_push -- identical name/args/return type as migration_054's own
-- definition (a plain create or replace, no drop needed), now also
-- incrementing the real counter the instant a countable notification is
-- genuinely inserted (never on an early return, never on an on-conflict
-- no-op). Item 2's own exact counted list: replies, mentions, announcements
-- from Doc, class canceled or changed, new Challenge of the Week, new WOD
-- posted. Explicitly NOT counted (and therefore simply absent from the
-- list below): class_reminder, trial_ending, and the admin test
-- notification -- the last of which never calls enqueue_push at all
-- (admin-send-test-push/index.ts sends directly, with no push_outbox row
-- and no counter touched, confirmed by reading that function directly).
-- ----------------------------------------------------------------------------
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
  v_final_scheduled timestamptz;
  v_inserted_id uuid;
begin
  if p_actor_user_id is not null and p_actor_user_id = p_user_id then
    return;
  end if;

  if p_pref_key is not null then
    if coalesce((select (p.push_prefs ->> p_pref_key)::boolean from public.profiles p where p.id = p_user_id), false) is not true then
      return;
    end if;
  end if;

  v_final_scheduled := public.compute_push_scheduled_for(p_urgent, p_requested_for);

  insert into public.push_outbox (user_id, type, title, body, url, dedupe_key, urgent, scheduled_for)
  values (p_user_id, p_type, p_title, p_body, p_url, p_dedupe_key, p_urgent, v_final_scheduled)
  on conflict (user_id, dedupe_key) do nothing
  returning id into v_inserted_id;

  if v_inserted_id is not null
     and p_type in ('reply', 'mention', 'announcement', 'class_canceled', 'class_changed', 'new_cow', 'new_wod')
  then
    update public.profiles set unread_notification_count = unread_notification_count + 1 where id = p_user_id;
  end if;
end;
$$;

grant execute on function public.enqueue_push(uuid, text, text, text, text, text, text, boolean, uuid, timestamptz) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. reset_unread_notification_count -- item 4's own server-side half,
-- called the instant the app opens or comes back to the front (see
-- src/lib/webPushClient.ts's resetUnreadNotificationBadge, wired in
-- App.tsx). auth.uid()-scoped only, never a passed-in target -- a member
-- can only ever reset their own count, the same single-purpose shape
-- switchover_claim_class_pack_for_me already established for "the one
-- real write this flow needs, scoped to the caller alone."
-- ----------------------------------------------------------------------------
create or replace function public.reset_unread_notification_count()
returns void
language sql
security definer
set search_path = public
as $$
  update public.profiles set unread_notification_count = 0 where id = auth.uid();
$$;

grant execute on function public.reset_unread_notification_count() to authenticated;

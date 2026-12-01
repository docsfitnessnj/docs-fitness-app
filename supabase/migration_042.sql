-- Doc's Fitness — migration 042
-- ============================================================================
-- SMALL ROUND: member count in Member Manager.
--
-- Member Manager's own roster screen had no running count of how many real
-- members fall into THE CREW (full workout access) versus DOCKSIDE (class
-- booking only, zero workouts -- the ACCESS ROUND's own rule, migration_041)
-- -- Doc had to count rows by eye across all 7 of the screen's own groups.
--
-- `admin_list_members()` widens by exactly one column, `has_full_access`,
-- computed by calling the real `has_full_content_access(p.id)` function
-- directly rather than re-deriving the same boolean a second time from
-- `sub_status`/`is_admin` here -- the identical "never a parallel
-- computation, always the one real shared function" principle this house
-- has applied everywhere else (see e.g. the ACCESS ROUND's own
-- `scheduled_wods`/`scheduled_cows` policies, which call this same
-- function rather than re-checking subscription status inline). The
-- client (`useAdminMembers.ts`/`MemberManagerScreen.tsx`) sums this one
-- column -- Doc's own admin row excluded, the roster's own admin-only
-- screen excluded from everything any member could ever see -- into
-- TOTAL MEMBERS / THE CREW / DOCKSIDE at the top of the screen.
--
-- This function's RETURNS TABLE shape is changing (one new column), which
-- Postgres refuses via a plain CREATE OR REPLACE -- drop then create, the
-- same workaround migration_029/migration_035 already used for this exact
-- function.
--
-- Safe to run once, and safe to re-run.
-- ============================================================================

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

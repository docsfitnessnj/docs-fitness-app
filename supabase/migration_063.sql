-- ============================================================================
-- Doc's Fitness: migration 063
-- ============================================================================
-- Lets a workout log and a Community post hold a GIF, the same way
-- migration_017 already did for the group chat. As there, media_url is GIPHY's
-- own address: nothing is ever uploaded for a GIF.
--
-- Only widens what media_type accepts. No row is read or changed, and the app
-- that is live today keeps working exactly as it does now, so this is safe to
-- run before the app update ships, and safe to run more than once.
-- ============================================================================

alter table public.community_posts drop constraint if exists community_posts_media_type_check;
alter table public.community_posts
  add constraint community_posts_media_type_check check (media_type in ('image', 'video', 'gif'));

alter table public.wod_completions drop constraint if exists wod_completions_media_type_check;
alter table public.wod_completions
  add constraint wod_completions_media_type_check check (media_type in ('image', 'video', 'gif'));

alter table public.deck_completions drop constraint if exists deck_completions_media_type_check;
alter table public.deck_completions
  add constraint deck_completions_media_type_check check (media_type in ('image', 'video', 'gif'));

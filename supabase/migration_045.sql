-- Doc's Fitness — migration 045
-- ============================================================================
-- PERFORMANCE ROUND, requirement 5: photos and GIFs reserve their exact
-- space before loading, so nothing shifts as media arrives. Idempotent --
-- safe to run any number of times.
--
-- group_chat_messages.media_width / media_height store the REAL dimensions
-- of a photo/video's uploaded media, captured client-side at send time
-- (downscaleImage.ts for a photo -- the real dimensions of whichever blob
-- actually gets uploaded, post-downscale -- or videoThumbnail.ts for a
-- video's own poster frame, which shares the real video's aspect ratio).
-- The message list (DocsGroupChatScreen.tsx) reads these to size a photo
-- or video's bubble to its own real aspect ratio BEFORE the image element
-- itself has loaded anything at all, instead of the old flat 180x180
-- square crop. Both are nullable: a GIF (GIPHY's own CDN URL, never
-- uploaded through this app) and every message sent before this migration
-- carry no dimensions at all -- rendering falls back to the identical
-- fixed-square box this app has always used, which has zero shift either
-- way since it never depended on the image's own size to begin with. This
-- migration writes no data and changes no existing row.
alter table public.group_chat_messages
  add column if not exists media_width integer,
  add column if not exists media_height integer;

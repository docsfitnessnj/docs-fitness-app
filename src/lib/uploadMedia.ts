import { ViewableMedia } from './media';
import { supabase } from './supabaseClient';

// Uploads a locally picked photo or video to the `community-media` bucket and
// returns it pointing at its real, permanent address. Shared by Community
// posts and workout logs. A blob: address only works on the page that picked
// the file, so it must never be saved. Anything else (a GIF, an attachment
// already uploaded) passes straight through.
const BUCKET = 'community-media';

// One upload per picked file, however many places it is saved to: a log that
// is saved and then posted, or tried again after a failed save, uses the
// same file.
const uploads = new Map<string, Promise<string>>();

async function upload(userId: string, media: ViewableMedia): Promise<string> {
  const response = await fetch(media.uri);
  const blob = await response.blob();
  const extension = media.type === 'video' ? 'mp4' : blob.type.includes('png') ? 'png' : 'jpg';
  const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${extension}`;
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, blob, { upsert: false, contentType: blob.type || undefined, cacheControl: `${60 * 60 * 24 * 365}` });
  if (error) throw error;
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

export async function uploadMedia(userId: string, media: ViewableMedia): Promise<ViewableMedia> {
  if (!media.uri.startsWith('blob:')) return media;
  let pending = uploads.get(media.uri);
  if (!pending) {
    pending = upload(userId, media);
    uploads.set(media.uri, pending);
    pending.catch(() => uploads.delete(media.uri));
  }
  return { ...media, uri: await pending };
}

import { supabase } from './supabaseClient';
import { DirectoryMember } from './memberDirectory';

// Doc's unposted Community posts. The database lets only an admin in, and
// only to their own drafts. Words only: a photo or video is never saved here.
export type PostDraft = {
  id: string;
  title: string;
  body: string;
  category: string;
  mentions: DirectoryMember[];
  savedAt: number;
};

export async function loadPostDrafts(): Promise<PostDraft[]> {
  const { data, error } = await supabase
    .from('post_drafts')
    .select('id, title, body, category, mentions, updated_at')
    .order('updated_at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.id,
    title: row.title,
    body: row.body,
    category: row.category,
    mentions: Array.isArray(row.mentions) ? row.mentions : [],
    savedAt: new Date(row.updated_at).getTime(),
  }));
}

// The same id every time, so saving a draft again changes that one draft.
export async function savePostDraft(draft: Omit<PostDraft, 'savedAt'>): Promise<void> {
  const { error } = await supabase.from('post_drafts').upsert({ ...draft, updated_at: new Date().toISOString() });
  if (error) throw error;
}

export async function deletePostDraft(id: string): Promise<void> {
  const { error } = await supabase.from('post_drafts').delete().eq('id', id);
  if (error) throw error;
}

import { ViewableMedia } from './media';
import { loadJSON, saveJSON } from './storage';

// What a member has typed on LOG RESULTS but not saved yet, kept on this
// device so closing the screen never loses it. Kept outside React state on
// purpose: typing must not redraw the rest of the app.
export type LogDraft = { notes: string; media: ViewableMedia | null };
export type DraftSource = 'wod' | 'deck';

const STORAGE_KEYS: Record<DraftSource, string> = {
  wod: 'docsfitness.workoutLogDrafts.v1',
  deck: 'docsfitness.deckLogDrafts.v1',
};

// A picked file's blob: address dies with the page, so a draft from an
// earlier visit keeps its notes and drops the file it can no longer reach.
const pickedThisVisit = new Map<string, ViewableMedia>();

const keyFor = (source: DraftSource, key: string) => `${source}:${key}`;
const load = (source: DraftSource) => loadJSON<Record<string, LogDraft>>(STORAGE_KEYS[source], {});

// `saved` is what to show for a file the draft can no longer reach, so that
// saving an edit never drops the photo the log already had.
export function getDraft(source: DraftSource, key: string, saved: ViewableMedia | null = null): LogDraft | null {
  const stored = load(source)[key];
  if (!stored) return null;
  const local = stored.media?.uri.startsWith('blob:');
  const media = local ? pickedThisVisit.get(keyFor(source, key)) ?? saved : stored.media ?? null;
  return { notes: stored.notes ?? '', media };
}

export function setDraft(source: DraftSource, key: string, draft: LogDraft): void {
  if (draft.media) pickedThisVisit.set(keyFor(source, key), draft.media);
  else pickedThisVisit.delete(keyFor(source, key));
  saveJSON(STORAGE_KEYS[source], { ...load(source), [key]: { notes: draft.notes, media: draft.media } });
}

export function clearDraft(source: DraftSource, key: string): void {
  pickedThisVisit.delete(keyFor(source, key));
  const { [key]: _gone, ...rest } = load(source);
  saveJSON(STORAGE_KEYS[source], rest);
}

// Before every attempt was kept, a draft stayed behind after its log was
// saved. Left alone it would fill in the next attempt with last time's notes.
export function dropSavedDrafts(source: DraftSource, saved: { key: string; notes: string }[]): void {
  const drafts = load(source);
  const stale = saved.filter((s) => s.notes && drafts[s.key]?.notes === s.notes);
  stale.forEach((s) => clearDraft(source, s.key));
}

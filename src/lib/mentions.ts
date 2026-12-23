import type { DirectoryMember } from './memberDirectory';

// CHECKPOINT 8 TUNE UP 14, item 6 -- the plain text rules behind @mentions.
const MAX_MATCHES = 6;
const MAX_QUERY = 40;
const WORD_CHAR = /[\p{L}\p{N}_]/u;

// The "@name" being typed right at the caret, if there is one. Spaces are
// allowed so "@Jordan S" keeps narrowing.
export function activeMention(text: string, caret: number): { start: number; query: string } | null {
  const found = /(?:^|[^\p{L}\p{N}_@])@(\p{L}[\p{L}\p{N}'’.\- ]*)$/u.exec(text.slice(0, caret));
  if (!found || found[1].length > MAX_QUERY) return null;
  return { start: caret - found[1].length - 1, query: found[1] };
}

// Names that start with what was typed first, then names where a later word
// does, alphabetical within each group.
export function matchMembers(members: DirectoryMember[], query: string, selfId?: string): DirectoryMember[] {
  const q = query.toLowerCase();
  const rank = (name: string) => {
    const n = name.toLowerCase();
    if (n.startsWith(q)) return 0;
    return n.split(/\s+/).some((_, i, words) => words.slice(i).join(' ').startsWith(q)) ? 1 : -1;
  };
  return members
    .filter((m) => m.id !== selfId)
    .map((m) => ({ m, r: rank(m.name) }))
    .filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r || a.m.name.localeCompare(b.m.name))
    .slice(0, MAX_MATCHES)
    .map((x) => x.m);
}

// Splits text into plain and mention pieces. A full display name wins over a
// first name alone, and a first name typed by hand counts too, the same rule
// find_mentioned_user_ids uses on the server.
export function splitMentions(text: string, members: DirectoryMember[]): { text: string; mention: boolean }[] {
  const out: { text: string; mention: boolean }[] = [];
  let plainFrom = 0;
  for (let at = text.indexOf('@'); at !== -1; at = text.indexOf('@', at + 1)) {
    if (at > 0 && WORD_CHAR.test(text[at - 1])) continue;
    const rest = text.slice(at + 1).toLowerCase();
    let length = 0;
    for (const { name } of members) {
      const n = name.toLowerCase();
      const next = rest[n.length];
      if (n.length > length && rest.startsWith(n) && !(next && WORD_CHAR.test(next))) length = n.length;
    }
    if (!length) {
      const word = /^[\p{L}\p{N}_]+/u.exec(rest)?.[0];
      if (word && members.some((m) => m.name.toLowerCase().split(' ')[0] === word)) length = word.length;
    }
    if (!length) continue;
    const end = at + 1 + length;
    if (at > plainFrom) out.push({ text: text.slice(plainFrom, at), mention: false });
    out.push({ text: text.slice(at, end), mention: true });
    plainFrom = end;
  }
  if (plainFrom < text.length) out.push({ text: text.slice(plainFrom), mention: false });
  return out;
}

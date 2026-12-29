// Search matches the start of any word, never the middle of one. iPhone
// keyboards type curly quotes, so those read the same as straight ones.
const plain = (text: string) =>
  text.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
const fromFirstLetter = (text: string) => plain(text).replace(/^[^\p{L}\p{N}]+/u, '');

export function wordStartsWithQuery(text: string | undefined, query: string): boolean {
  const q = fromFirstLetter(query);
  if (!q || !text) return false;
  const name = plain(text);
  for (let at = name.indexOf(q); at >= 0; at = name.indexOf(q, at + 1)) {
    // An apostrophe is part of its word: "s" does not find DOC'S.
    if (at === 0 || !/[\p{L}\p{N}'\p{M}]/u.test(name[at - 1]) || /(^|[^\p{L}\p{N}])'$/u.test(name.slice(0, at))) return true;
  }
  return false;
}

export const alphabetically = (a: string, b: string) =>
  fromFirstLetter(a).localeCompare(fromFirstLetter(b), 'en', { numeric: true });

// Search only ever matches from the very beginning, never the middle of a
// word or a later word. iPhone keyboards type curly quotes, so those read the
// same as straight ones, and a title in quotes or after an emoji still counts
// from its first letter.
const plain = (text: string) =>
  text.toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
const fromFirstLetter = (text: string) => plain(text).replace(/^[^\p{L}\p{N}]+/u, '');

export function startsWithQuery(text: string | undefined, query: string): boolean {
  const q = plain(query);
  return !!q && !!text && (fromFirstLetter(text).startsWith(q) || plain(text).startsWith(q));
}

// The beginning of the first name or of the last name.
export function nameStartsWithQuery(name: string, query: string): boolean {
  const [, ...rest] = plain(name).split(' ');
  return [name, rest.join(' '), rest[rest.length - 1]].some((part) => startsWithQuery(part, query));
}

export const alphabetically = (a: string, b: string) =>
  fromFirstLetter(a).localeCompare(fromFirstLetter(b), 'en', { numeric: true });

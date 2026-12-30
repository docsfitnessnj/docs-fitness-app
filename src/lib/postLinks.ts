// Links in Doc's own Community posts. Written as [words](https://...) only the
// words show; a bare address shows as it is. Only http and https ever count.
export type LinkPart = { text: string; href?: string };

const LINK = /\[([^[\]\n]+)\]\((https?:\/\/[^\s()]+)\)|https?:\/\/[^\s<>]+/gi;

export function splitLinks(text: string): LinkPart[] {
  const out: LinkPart[] = [];
  let from = 0;
  for (const m of text.matchAll(LINK)) {
    let shown = m[1];
    let href = m[2];
    let end = m.index + m[0].length;
    if (!href) {
      // The full stop or bracket after an address is the sentence's, not its.
      href = m[0].replace(/[.,!?;:'"’”\]]+$/, '');
      while (href.endsWith(')') && !href.includes('(')) href = href.slice(0, -1).replace(/[.,!?;:'"’”\]]+$/, '');
      if (/^https?:\/*$/i.test(href)) continue;
      shown = href;
      end = m.index + href.length;
    }
    if (m.index > from) out.push({ text: text.slice(from, m.index) });
    out.push({ text: shown, href });
    from = end;
  }
  if (from < text.length) out.push({ text: text.slice(from) });
  return out;
}

// What ADD puts in the post. Brackets and spaces that would break the link are
// swapped for ones that do not.
export function linkMarkup(words: string, link: string): string {
  const typed = link.trim();
  const full = /^https?:\/\//i.test(typed) ? typed : `https://${typed}`;
  const safe = full.replace(/\s/g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29');
  return `[${words.trim().replace(/\[/g, '(').replace(/\]/g, ')')}](${safe})`;
}

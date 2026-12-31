type Message = { id: string; createdAt: number; pending?: boolean };

// The server's newest page decides what a conversation holds, so a message
// deleted on the server can never live on in a device's cache. Everything
// `shown` that the page does not have is dropped, except:
// - a message still being sent;
// - one that arrived after the page was asked for (it is not in `atStart`);
// - with `keepOlder`, pages the member scrolled back to since opening, as
//   long as they still join up with this page.
// Anything that changed on screen while the page was on its way wins over the
// page. Rows that did not change keep their object, and `shown` itself comes
// back when nothing changed, so nothing is redrawn.
export function reconcileMessages<T extends Message>(
  shown: T[],
  atStart: T[],
  page: T[], // oldest first
  { pageIsFull, keepOlder = false }: { pageIsFull: boolean; keepOlder?: boolean }
): T[] {
  const before = new Map(atStart.map((m) => [m.id, m]));
  const now = new Map(shown.map((m) => [m.id, m]));
  const inPage = new Set(page.map((m) => m.id));
  const pageStart = page[0]?.createdAt ?? 0;
  const joined = keepOlder && pageIsFull && page.some((m) => now.has(m.id));

  const older = joined ? shown.filter((m) => !m.pending && !inPage.has(m.id) && m.createdAt < pageStart) : [];
  const newest = page
    // Taken off the screen while the page was on its way.
    .filter((m) => now.has(m.id) || !before.has(m.id))
    .map((m) => {
      const old = now.get(m.id);
      if (!old) return m;
      return old !== before.get(m.id) || JSON.stringify(old) === JSON.stringify(m) ? old : m;
    });
  const later = shown.filter((m) => !inPage.has(m.id) && (m.pending || (!before.has(m.id) && m.createdAt >= pageStart)));

  const next = [...older, ...newest, ...later];
  return next.length === shown.length && next.every((m, i) => m === shown[i]) ? shown : next;
}

// Whether older messages remain on the server after the page above.
export function moreOlderAfter(result: Message[], page: Message[], pageIsFull: boolean, had: boolean): boolean {
  const keptOlder = result.length > 0 && page.length > 0 && result[0].createdAt < page[0].createdAt;
  return keptOlder ? had : pageIsFull;
}

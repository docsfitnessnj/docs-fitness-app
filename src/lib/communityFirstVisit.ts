// Whether this account has ever had Community open on this device. The first
// time, pinned posts start open; after that they start closed.
//
// The key does not start with "docsfitness.", because signing out clears those
// (see storage.ts) and signing back in is not a first visit.
const keyFor = (userId: string) => `communityVisited.v1.${userId}`;

// Community is also built out of sight behind another tab, so building it only
// notes 'pending'. That write doubles as the test that storage works: if it
// fails, this answers no and pinned posts stay closed.
export function isFirstCommunityVisit(userId: string | undefined): boolean {
  if (!userId) return false;
  try {
    if (localStorage.getItem(keyFor(userId)) === 'visited') return false;
    localStorage.setItem(keyFor(userId), 'pending');
    return true;
  } catch {
    return false;
  }
}

// Called once Community is really on screen.
export function markCommunityVisited(userId: string | undefined): void {
  if (!userId) return;
  try {
    localStorage.setItem(keyFor(userId), 'visited');
  } catch {
    // Storage is off, so every visit starts closed.
  }
}

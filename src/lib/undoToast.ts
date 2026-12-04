import { useEffect, useState } from 'react';

// EDIT EVERYTHING ROUND, item 4 -- the one shared "Deleted. UNDO" bar every
// delete in the app goes through, mirroring alert.ts's own module-level
// state + registered setter pattern (showAlert/useAlertState) so this works
// from anywhere, not just a component that happens to be mounted under a
// particular provider.
//
// Instead of a confirm-before-delete popup, every delete runs immediately
// (the caller's own choice whether that's a real DELETE or a local-only
// soft hide) and this bar is the one chance to back out, for about 6
// seconds. `onCommit` makes the delete permanent (the real DELETE/soft-
// delete write); `onRestore` undoes whatever the caller already did
// locally. Exactly one of these is ever open at a time -- a second call
// while one is still pending commits the first right away (its own window
// just never got to finish) rather than silently dropping it when this one
// replaces it.
const UNDO_WINDOW_MS = 6000;

type Pending = {
  message: string;
  onRestore: () => void;
  onCommit: () => void;
  timer: ReturnType<typeof setTimeout>;
};

let pending: Pending | null = null;
let setMessageRef: ((message: string | null) => void) | null = null;

export function showUndoToast(message: string, onRestore: () => void, onCommit: () => void) {
  if (pending) {
    clearTimeout(pending.timer);
    pending.onCommit();
  }
  const timer = setTimeout(() => {
    pending = null;
    setMessageRef?.(null);
    onCommit();
  }, UNDO_WINDOW_MS);
  pending = { message, onRestore, onCommit, timer };
  setMessageRef?.(message);
}

// Called only by the UNDO button itself (see UndoToastHost.tsx).
export function confirmUndo() {
  if (!pending) return;
  clearTimeout(pending.timer);
  const { onRestore } = pending;
  pending = null;
  setMessageRef?.(null);
  onRestore();
}

export function useUndoToastState() {
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    setMessageRef = setMessage;
    return () => {
      setMessageRef = null;
    };
  }, []);
  return message;
}

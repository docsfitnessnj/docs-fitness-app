import { useEffect, useState } from 'react';

// Who reacted to one post, or to one comment on it. With an emoji the sheet
// opens on that reaction, without one on everybody.
export type ReactionsTarget = { postId: string; commentId?: string; emoji?: string; canInteract: boolean };

let openRef: ((target: ReactionsTarget) => void) | null = null;

export function openReactions(target: ReactionsTarget) {
  openRef?.(target);
}

export function useReactionsSheetState() {
  const [target, setTarget] = useState<ReactionsTarget | null>(null);
  useEffect(() => {
    openRef = setTarget;
    return () => {
      openRef = null;
    };
  }, []);
  return [target, setTarget] as const;
}

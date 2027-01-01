import { useEffect, useState } from 'react';

// Whose badges to list, and where the tapped badge row is on the screen.
export type BadgeBubbleTarget = {
  author: string;
  authorId?: string;
  row: { left: number; right: number; top: number; bottom: number };
};

let openRef: ((target: BadgeBubbleTarget) => void) | null = null;

export function openBadgeBubble(target: BadgeBubbleTarget) {
  openRef?.(target);
}

export function useBadgeBubbleState() {
  const [target, setTarget] = useState<BadgeBubbleTarget | null>(null);
  useEffect(() => {
    openRef = setTarget;
    return () => {
      openRef = null;
    };
  }, []);
  return [target, setTarget] as const;
}

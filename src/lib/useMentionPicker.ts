import { useMemo, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { DirectoryMember, loadMemberDirectory, useMemberDirectory } from './memberDirectory';
import { activeMention, matchMembers } from './mentions';

// CHECKPOINT 8 TUNE UP 14, item 6 -- the state behind one text box's
// @mention list. Call `track` from onChangeText, render <MentionPicker/>
// with `matches`, and read `mentionedIds` when the text is sent.
export function useMentionPicker(inputId: string, text: string, setText: (text: string) => void) {
  const { user } = useAuth();
  const members = useMemberDirectory();
  const [active, setActive] = useState<{ start: number; query: string } | null>(null);
  const picked = useRef<DirectoryMember[]>([]);

  const matches = useMemo(() => (active ? matchMembers(members, active.query, user?.id) : []), [active, members, user?.id]);

  const field = () =>
    typeof document === 'undefined' ? null : (document.getElementById(inputId) as HTMLTextAreaElement | null);

  const track = (next: string) => {
    const mention = activeMention(next, field()?.selectionStart ?? next.length);
    if (mention) loadMemberDirectory();
    setActive(mention);
  };

  const select = (member: DirectoryMember) => {
    if (!active) return;
    const before = `${text.slice(0, active.start)}@${member.name} `;
    const after = text.slice(active.start + 1 + active.query.length).replace(/^ /, '');
    picked.current.push(member);
    setActive(null);
    setText(before + after);
    // Once React has painted the new text, put the caret right after it.
    if (typeof requestAnimationFrame !== 'undefined') {
      requestAnimationFrame(() => {
        const el = field();
        el?.focus();
        el?.setSelectionRange?.(before.length, before.length);
      });
    }
  };

  // Only people whose name is still in the text; a pick that was deleted
  // before sending never counts.
  const mentionedIds = (sent: string) => [
    ...new Set(picked.current.filter((m) => sent.includes(`@${m.name}`)).map((m) => m.id)),
  ];

  const close = () => setActive(null);
  const reset = () => {
    picked.current = [];
    setActive(null);
  };

  return { matches, track, select, mentionedIds, close, reset };
}

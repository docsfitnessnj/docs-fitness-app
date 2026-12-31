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
    picked.current.push(member);
    const el = field();
    if (el?.setRangeText) {
      // Written straight into the box, caret and all, during the tap itself.
      // Setting the text first and moving the caret a frame later let Safari
      // put a letter typed in between at the end of the text instead.
      const end = active.start + 1 + active.query.length;
      el.focus();
      el.setRangeText(`@${member.name} `, active.start, el.value[end] === ' ' ? end + 1 : end, 'end');
      el.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      const after = text.slice(active.start + 1 + active.query.length).replace(/^ /, '');
      setText(`${text.slice(0, active.start)}@${member.name} ${after}`);
    }
    setActive(null);
  };

  // Only people whose name is still in the text; a pick that was deleted
  // before sending never counts.
  const picks = (sent: string) => picked.current.filter((m) => sent.includes(`@${m.name}`));
  const mentionedIds = (sent: string) => [...new Set(picks(sent).map((m) => m.id))];

  const close = () => setActive(null);
  // `from` is who was already picked in a saved draft.
  const reset = (from: DirectoryMember[] = []) => {
    picked.current = [...from];
    setActive(null);
  };

  return { matches, track, select, picks, mentionedIds, close, reset };
}

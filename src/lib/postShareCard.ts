import type { Attempt, CompletedWorkout } from '../context/WorkoutLogContext';
import type { Post } from '../context/CommunityContext';
import { DECK_CARDS } from '../data/deckCards';
import type { ShareCardSource } from './completionShareCard';
import { dateFromLabel } from './workoutWeek';

const SLOTS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

const localDate = (key: string, addDays = 0) => {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day + addDays);
};

// The share card for a workout post, however old. The saved workout behind the
// post says it best; when that is gone, the post's own key does, and the
// oldest posts only have the name and date in their title.
export function shareCardForPost(
  post: Pick<Post, 'title' | 'createdAt' | 'workoutKey' | 'meta'>,
  workouts: CompletedWorkout[],
  deckAttempts: Attempt[]
): Exclude<ShareCardSource, { kind: 'post' }> {
  const key = post.workoutKey ?? '';
  const id = key.match(/^attempt:([^@]+)/)?.[1];
  const workout = id ? workouts.find((w) => w.id === id) : undefined;
  if (workout) return { kind: 'wod', title: workout.workoutTitle, date: new Date(workout.timestamp), dayKey: workout.dayKey };

  const title = post.meta?.workoutTitle ?? post.title;
  const parts = title.split(' · ');
  const titleDate = dateFromLabel((parts.length > 1 ? title : post.title).split(' · ').pop() ?? '', post.createdAt);
  const name = parts.length > 1 && dateFromLabel(parts[parts.length - 1], post.createdAt) ? parts.slice(0, -1).join(' · ') : title;

  const slot = key.match(/@(\w+):(\d+-\d+-\d+)$/);
  if (slot) return { kind: 'wod', title: name, date: localDate(slot[2], Math.max(SLOTS.indexOf(slot[1]), 0)), dayKey: slot[1] };
  const dated = key.match(/^wod:(\w+):(\d+-\d+-\d+)$/);
  if (dated) return { kind: 'wod', title: name, date: localDate(dated[2]), dayKey: dated[1] };

  const attempt = id ? deckAttempts.find((a) => a.id === id) : undefined;
  const deck = key.match(/^deck:([^:]+)(?::(\d+-\d+-\d+))?$/);
  const cardId = attempt?.key ?? deck?.[1];
  const card = DECK_CARDS.find((c) => (cardId ? c.id === cardId : c.title.toUpperCase() === name.trim().toUpperCase()));
  const date = attempt ? new Date(attempt.completedAt) : deck?.[2] ? localDate(deck[2]) : titleDate ?? new Date(post.createdAt);
  return card ? { kind: 'deck', card, date } : { kind: 'wod', title: name, date };
}

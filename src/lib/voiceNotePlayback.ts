// MESSAGE DOC ROUND, JOB 2 — small, shared coordination for every voice
// note player (VoiceNotePlayer.tsx), both the message bubble and the
// review row before sending.

export type VoicePlaybackRate = 1 | 1.5 | 2;
const RATE_CYCLE: VoicePlaybackRate[] = [1, 1.5, 2];

// "Remembered for the rest of the session" — one shared value, not a
// per-note setting. Read by every player as its own starting speed, and
// updated whenever ANY player's speed button is tapped, so the NEXT note
// opened (or played) picks up the last speed chosen, matching the brief's
// own wording exactly.
let sessionPlaybackRate: VoicePlaybackRate = 1;

export function getSessionPlaybackRate(): VoicePlaybackRate {
  return sessionPlaybackRate;
}

export function setSessionPlaybackRate(rate: VoicePlaybackRate): void {
  sessionPlaybackRate = rate;
}

export function nextPlaybackRate(current: VoicePlaybackRate): VoicePlaybackRate {
  const index = RATE_CYCLE.indexOf(current);
  return RATE_CYCLE[(index + 1) % RATE_CYCLE.length];
}

export function formatPlaybackRateLabel(rate: VoicePlaybackRate): string {
  return `${rate}x`;
}

// Only one voice note plays at a time, app-wide — a module-level registry
// (not React state; nothing here should re-render on its own) of whichever
// player is currently playing and how to pause it. Each player's own
// effect (keyed on its OWN `playing` status) registers itself the instant
// it starts and calls whatever was previously registered FIRST, so
// starting a new note always pauses any other one already playing,
// regardless of which component started first.
type ActivePlayer = { id: string; pause: () => void };
let activePlayer: ActivePlayer | null = null;

export function registerVoiceNotePlaying(id: string, pause: () => void): void {
  if (activePlayer && activePlayer.id !== id) activePlayer.pause();
  activePlayer = { id, pause };
}

export function clearVoiceNotePlaying(id: string): void {
  if (activePlayer?.id === id) activePlayer = null;
}

// m:ss — "0:12", never "0:12.4" or a leading zero on the minutes.
export function formatVoiceClock(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${minutes}:${secs.toString().padStart(2, '0')}`;
}

// For a setter fed by the server: when what came back is what is already
// held, keep the held copy, so React has nothing to draw again. Coming back to
// the app rereads everything, and almost always nothing has changed.
export const keepSame =
  <T,>(next: T) =>
  (held: T): T =>
    JSON.stringify(held) === JSON.stringify(next) ? held : next;

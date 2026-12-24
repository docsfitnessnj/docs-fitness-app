// SPEED ROUND. Building a date formatter is slow on an iPhone, and a
// conversation used to build one for every message it drew. Each kind is now
// built once and kept. The phone's own offset is part of the key, so a member
// who lands in another time zone still gets the right local time.
const kept = new Map<string, Intl.DateTimeFormat>();

export function dateFormatter(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${options.timeZone ?? new Date().getTimezoneOffset()}${JSON.stringify(options)}`;
  let formatter = kept.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', options);
    kept.set(key, formatter);
  }
  return formatter;
}

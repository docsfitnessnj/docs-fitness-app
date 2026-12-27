// Accepts "YYYY-MM-DD HH:MM" (24h) or "YYYY-MM-DD H:MM AM/PM". Returns null
// on anything else.
export function parseReleaseAt(value: string): number | null {
  const trimmed = value.trim();
  const match = trimmed.match(
    /^(\d{4})-(\d{1,2})-(\d{1,2})\s+(\d{1,2}):(\d{2})\s*(AM|PM|am|pm)?$/
  );
  if (!match) return null;
  const [, yearStr, monthStr, dayStr, hourStr, minuteStr, meridiem] = match;
  let hour = Number(hourStr);
  const minute = Number(minuteStr);
  if (meridiem) {
    const isPM = meridiem.toLowerCase() === 'pm';
    if (hour === 12) hour = isPM ? 12 : 0;
    else if (isPM) hour += 12;
  }
  const date = new Date(Number(yearStr), Number(monthStr) - 1, Number(dayStr), hour, minute, 0, 0);
  if (Number.isNaN(date.getTime())) return null;
  return date.getTime();
}

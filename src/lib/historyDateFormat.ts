// CHECKPOINT 7, item 6: one date style everywhere on MY COMPLETED WORKOUTS
// -- "TUE, DEC 15, 2026" (short weekday, short month, day, year). A plain,
// explicit formatter rather than Intl/toLocaleDateString's own
// locale-dependent punctuation, which has no guarantee of ever producing
// this exact comma-separated shape. Local (device-timezone) Date getters,
// the same convention every other day-based date display in this app
// already uses -- Eastern-time conversion is reserved specifically for COW
// cycle boundary math, a different concern this screen never touches.
const WEEKDAY_SHORT = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MONTH_SHORT = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

export function formatHistoryDate(timestamp: number): string {
  const d = new Date(timestamp);
  return `${WEEKDAY_SHORT[d.getDay()]}, ${MONTH_SHORT[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

/** The business runs on Kampala time (UTC+3, no daylight saving). */
const OFFSET_MS = 3 * 60 * 60 * 1000;

/** Midnight on the first of the current month in Kampala, as an instant. */
export function startOfMonth(now = new Date()): Date {
  const local = new Date(now.getTime() + OFFSET_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - OFFSET_MS);
}

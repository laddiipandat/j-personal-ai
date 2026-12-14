// Date/time helpers shared by edge functions and tests. No Deno or browser APIs.

export type Repeat = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** UTC offset of a time zone at a given moment, e.g. "+05:30". */
export function tzOffset(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' }).formatToParts(date);
  const name = parts.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
  const match = name.match(/([+-]\d{2}:\d{2})/);
  return match ? match[1] : '+00:00';
}

/** Local calendar date in a time zone, as YYYY-MM-DD. */
export function localDate(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

/** Human-readable local time, e.g. "Sun, 14 Dec 2026, 9:00 am". */
export function formatLocal(date: Date, timeZone: string): string {
  return date.toLocaleString('en-IN', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/** Parses an ISO 8601 date-time that includes an explicit offset or Z. Throws a readable error otherwise. */
export function parseDateTime(value: unknown, field: string): Date {
  if (typeof value !== 'string' || !ISO_WITH_ZONE.test(value.trim())) {
    throw new Error(`${field} must be an ISO 8601 date-time with timezone offset, e.g. 2026-12-14T09:00:00+05:30`);
  }
  const date = new Date(value.trim());
  if (Number.isNaN(date.getTime())) throw new Error(`${field} is not a real date.`);
  return date;
}

/**
 * All start times of a (possibly repeating) item that fall inside [from, to].
 * Non-repeating items return their single start if it is in range. Capped for safety.
 */
export function expandOccurrences(start: Date, repeat: Repeat, from: Date, to: Date, max = 100): Date[] {
  const out: Date[] = [];
  let current: Date | null = start;
  let guard = 0;
  while (current && current.getTime() <= to.getTime() && out.length < max && guard < 5000) {
    if (current.getTime() >= from.getTime()) out.push(current);
    current = repeat === 'none' ? null : nextOccurrence(current, repeat);
    guard++;
  }
  return out;
}

export function nextOccurrence(date: Date, repeat: Repeat): Date | null {
  const next = new Date(date.getTime());
  switch (repeat) {
    case 'daily':
      next.setUTCDate(next.getUTCDate() + 1);
      return next;
    case 'weekly':
      next.setUTCDate(next.getUTCDate() + 7);
      return next;
    case 'monthly':
      next.setUTCMonth(next.getUTCMonth() + 1);
      return next;
    case 'yearly':
      next.setUTCFullYear(next.getUTCFullYear() + 1);
      return next;
    default:
      return null;
  }
}

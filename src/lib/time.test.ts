import { describe, expect, it } from 'vitest';
import {
  expandOccurrences,
  formatLocal,
  isValidTimeZone,
  localDate,
  nextOccurrence,
  parseDateTime,
  tzOffset,
} from '../../supabase/functions/_shared/time.ts';

describe('time zones', () => {
  const at = new Date('2026-12-13T20:00:00Z');

  it('computes the UTC offset', () => {
    expect(tzOffset(at, 'Asia/Kolkata')).toBe('+05:30');
    expect(tzOffset(at, 'UTC')).toBe('+00:00');
  });

  it('gives the local calendar date', () => {
    // 20:00 UTC is already the next day in India.
    expect(localDate(at, 'Asia/Kolkata')).toBe('2026-12-14');
    expect(localDate(at, 'UTC')).toBe('2026-12-13');
  });

  it('validates time zone names', () => {
    expect(isValidTimeZone('Asia/Kolkata')).toBe(true);
    expect(isValidTimeZone('Mars/Base')).toBe(false);
  });

  it('formats in the given zone', () => {
    expect(formatLocal(at, 'Asia/Kolkata')).toContain('14');
  });
});

describe('parseDateTime', () => {
  it('accepts ISO with offset or Z', () => {
    expect(parseDateTime('2026-12-14T09:00:00+05:30', 'remind_at').toISOString()).toBe('2026-12-14T03:30:00.000Z');
    expect(parseDateTime('2026-12-14T09:00Z', 'x').toISOString()).toBe('2026-12-14T09:00:00.000Z');
  });

  it('rejects times without a zone, other formats and non-strings', () => {
    expect(() => parseDateTime('2026-12-14T09:00:00', 'remind_at')).toThrow(/offset/);
    expect(() => parseDateTime('kal subah 9 baje', 'remind_at')).toThrow();
    expect(() => parseDateTime(42, 'remind_at')).toThrow();
  });
});

describe('repeats', () => {
  const start = new Date('2026-01-10T04:00:00Z');

  it('moves to the next occurrence', () => {
    expect(nextOccurrence(start, 'daily')?.toISOString()).toBe('2026-01-11T04:00:00.000Z');
    expect(nextOccurrence(start, 'weekly')?.toISOString()).toBe('2026-01-17T04:00:00.000Z');
    expect(nextOccurrence(start, 'monthly')?.toISOString()).toBe('2026-02-10T04:00:00.000Z');
    expect(nextOccurrence(start, 'yearly')?.toISOString()).toBe('2027-01-10T04:00:00.000Z');
    expect(nextOccurrence(start, 'none')).toBeNull();
  });

  it('expands a yearly birthday into a later window', () => {
    const birthday = new Date('1995-03-14T00:00:00Z');
    const hits = expandOccurrences(birthday, 'yearly', new Date('2027-01-01T00:00:00Z'), new Date('2027-12-31T00:00:00Z'));
    expect(hits.map((d) => d.toISOString())).toEqual(['2027-03-14T00:00:00.000Z']);
  });

  it('returns a single event only when it is in range', () => {
    expect(expandOccurrences(start, 'none', new Date('2026-01-01T00:00:00Z'), new Date('2026-02-01T00:00:00Z'))).toHaveLength(1);
    expect(expandOccurrences(start, 'none', new Date('2026-02-01T00:00:00Z'), new Date('2026-03-01T00:00:00Z'))).toHaveLength(0);
  });

  it('caps the number of occurrences', () => {
    expect(expandOccurrences(start, 'daily', start, new Date('2030-01-01T00:00:00Z'), 10)).toHaveLength(10);
  });
});

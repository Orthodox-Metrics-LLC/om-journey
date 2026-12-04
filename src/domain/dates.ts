import type { BusinessDate, UtcTimestamp, YearMonth } from './types.ts';

export function assertBusinessDate(value: string): asserts value is BusinessDate {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      value.startsWith('0000-')) throw new RangeError('Use a valid YYYY-MM-DD business date.');
  const parsed = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new RangeError('Use a real calendar date.');
  }
}

export function assertUtcTimestamp(value: string): asserts value is UtcTimestamp {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?Z$/.test(value)) {
    throw new RangeError('Use an ISO UTC timestamp ending in Z.');
  }
  assertBusinessDate(value.slice(0, 10));
}

export function monthBounds(month: YearMonth): { start: BusinessDate; end: BusinessDate } {
  if (typeof month !== 'string' || !/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month)) {
    throw new RangeError('Use a YYYY-MM financial month.');
  }
  const start = month + '-01';
  assertBusinessDate(start);
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7));
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return { start, end: month + '-' + days[index - 1] };
}

export function mondayWeek(asOf: BusinessDate): { start: BusinessDate; end: BusinessDate } {
  assertBusinessDate(asOf);
  const date = new Date(asOf + 'T00:00:00Z');
  const monday = date.getTime() - ((date.getUTCDay() + 6) % 7) * 86_400_000;
  return {
    start: new Date(monday).toISOString().slice(0, 10),
    end: new Date(monday + 6 * 86_400_000).toISOString().slice(0, 10),
  };
}

/** Timestamp months use parish timezone; business-date strings never do. */
export function dateInTimeZone(timestamp: UtcTimestamp, timeZone: string): BusinessDate {
  assertUtcTimestamp(timestamp);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(timestamp));
  const part = (kind: string) => parts.find((item) => item.type === kind)!.value;
  return part('year').padStart(4, '0') + '-' + part('month') + '-' + part('day');
}

/** Calendar dates stay on their civil day. Only instants use the parish timezone. */
export function formatParishDate(
  value: string | null | undefined,
  timeZone: string,
  style: 'date' | 'dateTime' = 'dateTime',
): string {
  if (!value) return '—';
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = new Date(dateOnly ? value + 'T00:00:00Z' : value);
  if (!Number.isFinite(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: !dateOnly && style === 'dateTime' ? 'short' : undefined,
    timeZone: dateOnly ? 'UTC' : timeZone,
  }).format(date);
}

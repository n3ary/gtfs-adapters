import { describe, expect, it } from 'vitest';

import {
  addDays,
  epochToYyyymmdd,
  feedDay,
  feedWindow,
  monthNumber,
  parseRomanianDate,
  weekdayOf,
  yearsIn,
} from '../src/lib/dates.ts';

describe('date-only helpers', () => {
  it('adds days across a month boundary', () => {
    expect(addDays('20261130', 1)).toBe('20261201');
    expect(addDays('20261231', 1)).toBe('20270101');
    expect(addDays('20260301', -1)).toBe('20260228');
  });

  it('reports weekdays with 0 = Sunday', () => {
    expect(weekdayOf('20261130')).toBe(1); // Monday
    expect(weekdayOf('20261201')).toBe(2); // Tuesday
    expect(weekdayOf('20261128')).toBe(6); // Saturday
    expect(weekdayOf('20261129')).toBe(0); // Sunday
  });

  it('lists the years a window spans', () => {
    expect(yearsIn('20261130', '20270529')).toEqual([2026, 2027]);
    expect(yearsIn('20260101', '20261231')).toEqual([2026]);
  });
});

describe('the feed day', () => {
  it("is the operator's day, not the build machine's", () => {
    // 22:30 UTC is already 00:30 the next day in Bucharest (UTC+2 in
    // November), so the feed's day is the later one.
    expect(feedDay(new Date('2026-11-29T22:30:00Z'))).toBe('20261130');
    expect(feedDay(new Date('2026-11-29T21:30:00Z'))).toBe('20261129');
  });

  it("follows the operator's summer offset too", () => {
    // Bucharest is UTC+3 in July.
    expect(feedDay(new Date('2026-07-01T22:30:00Z'))).toBe('20260702');
    expect(feedDay(new Date('2026-07-01T20:30:00Z'))).toBe('20260701');
  });

  it('gives the window one start and one end, both as dates', () => {
    const window = feedWindow(new Date('2026-11-29T22:30:00Z'), 180);
    expect(window).toEqual({ startDate: '20261130', endDate: '20270529' });
  });

  it("puts a timestamp on the day it belongs to in the operator's timezone", () => {
    // 1795764240 = 2026-11-27 09:24 in Bucharest.
    expect(epochToYyyymmdd(1795764240)).toBe('20261127');
  });

  it('keeps a late-evening publication on its own day', () => {
    // 2026-11-27 23:30 Bucharest = 21:30 UTC — the same day either way.
    expect(epochToYyyymmdd(Math.floor(Date.parse('2026-11-27T21:30:00Z') / 1000))).toBe('20261127');
  });
});

describe('Romanian dates', () => {
  it('reads the day-and-month cells CTP publishes', () => {
    expect(parseRomanianDate('Luni, 30 noiembrie', 2026)).toBe('20261130');
    expect(parseRomanianDate('Marți, 1 decembrie', 2026)).toBe('20261201');
    expect(parseRomanianDate('Duminică, 29 noiembrie', 2026)).toBe('20261129');
  });

  it('prefers a year written in the cell', () => {
    expect(parseRomanianDate('Luni, 30 noiembrie 2027', 2026)).toBe('20271130');
  });

  it('rejects cells it cannot read', () => {
    expect(parseRomanianDate('Nu circulă.', 2026)).toBeNull();
  });

  it('looks a month name up whatever its spelling', () => {
    expect(monthNumber('noiembrie')).toBe(11);
    expect(monthNumber('Noiembrie')).toBe(11);
    expect(monthNumber('NOIEMBRIE')).toBe(11);
    expect(monthNumber('martie')).toBe(3);
    expect(monthNumber('luni')).toBeNull();
  });
});

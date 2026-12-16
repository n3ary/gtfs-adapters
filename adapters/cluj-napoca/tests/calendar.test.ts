import { describe, expect, it } from 'vitest';

import { reconcileCalendar } from '../src/assemble/derive/calendar.ts';
import { feedWindow } from '../src/lib/dates.ts';

describe('reconcileCalendar', () => {
  it('maps the service ids to the weekdays they run', () => {
    const { rows, unknownServiceIds } = reconcileCalendar({ serviceIds: new Set(['LV', 'S', 'D']) });
    expect(unknownServiceIds).toEqual([]);
    const byId = Object.fromEntries(rows.map((r) => [r.service_id, r]));
    expect(byId.LV.monday).toBe('1');
    expect(byId.LV.saturday).toBe('0');
    expect(byId.S.saturday).toBe('1');
    expect(byId.D.sunday).toBe('1');
  });

  it('reports a service id it does not know', () => {
    const { rows, unknownServiceIds } = reconcileCalendar({ serviceIds: new Set(['LV', 'XX']) });
    expect(unknownServiceIds).toEqual(['XX']);
    expect(rows.map((r) => r.service_id)).toEqual(['LV']);
  });

  it('declares the feed window, so it cannot drift from the ingest window', () => {
    // 22:30 UTC is already the next day in Bucharest: the calendar has to
    // start on the operator's day, not on the build machine's.
    const buildDate = new Date('2026-11-29T22:30:00Z');
    const { rows } = reconcileCalendar({ serviceIds: new Set(['LV']), daysAhead: 180, buildDate });
    const expected = feedWindow(buildDate, 180);
    expect(expected.startDate).toBe('20261130');
    for (const row of rows) {
      expect(row.start_date).toBe(expected.startDate);
      expect(row.end_date).toBe(expected.endDate);
    }
  });
});

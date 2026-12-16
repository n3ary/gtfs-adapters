import { describe, expect, it } from 'vitest';

import { reconcileCalendarDates } from '../src/assemble/derive/calendarDates.ts';
import { officialHolidaysForWindow } from '../src/assemble/derive/officialHolidays.ts';
import {
  type OfficialHoliday,
  resolveProgram,
  validateAnnouncements,
  weekdayProgram,
} from '../src/assemble/derive/serviceCalendar.ts';

const SERVICES = new Set(['LV', 'S', 'D']);

/** The official holidays of a window, as the assembler computes them. */
function holidays(startDate: string, endDate: string): Map<string, OfficialHoliday> {
  return officialHolidaysForWindow(startDate, endDate);
}

describe('weekdayProgram', () => {
  it('maps days to CTP’s three timetables', () => {
    expect(weekdayProgram('20261130')).toBe('LV'); // Monday
    expect(weekdayProgram('20261128')).toBe('S'); // Saturday
    expect(weekdayProgram('20261129')).toBe('D'); // Sunday
  });
});

describe('resolveProgram', () => {
  it('uses the plain weekday pattern on an ordinary day', () => {
    expect(resolveProgram('20261202')).toEqual({ program: 'LV', source: 'weekday' });
    expect(resolveProgram('20261128')).toEqual({ program: 'S', source: 'weekday' });
    expect(resolveProgram('20261129')).toEqual({ program: 'D', source: 'weekday' });
  });

  it('switches a weekday public holiday to the Sunday timetable', () => {
    // 30 Nov 2026 = Sfantul Andrei, 1 Dec 2026 = Ziua Nationala.
    const official = holidays('20261130', '20261201');
    expect(resolveProgram('20261130', new Map(), official)).toEqual({
      program: 'D',
      source: 'public-holiday',
    });
    expect(resolveProgram('20261201', new Map(), official)).toEqual({
      program: 'D',
      source: 'public-holiday',
    });
  });

  it('lets an announcement win over the public-holiday default', () => {
    const announcements = new Map([['20261130', 'D'] as const]);
    const official = holidays('20261130', '20261130');
    expect(resolveProgram('20261130', announcements, official)).toEqual({
      program: 'D',
      source: 'announcement',
    });

    // A bridge day that is not a public holiday at all: only the
    // announcement can say it runs the Saturday timetable.
    const bridge = new Map([['20260816', 'S'] as const]);
    expect(resolveProgram('20260816', bridge, holidays('20260816', '20260816'))).toEqual({
      program: 'S',
      source: 'announcement',
    });
  });

  it('lets an announcement keep the weekday timetable on a holiday', () => {
    // Christmas Eve is not a public holiday; CTP ran the weekday timetable.
    const announcements = new Map([['20251224', 'LV'] as const]);
    expect(resolveProgram('20251224', announcements, holidays('20251224', '20251224'))).toEqual({
      program: 'LV',
      source: 'announcement',
    });
  });

  it('resolves a date in the past from the statute, not from a hardcoded entry', () => {
    // 6 January 2024 (a Friday) is a public holiday by the statute, so the
    // rule applies. CTP ran the Saturday timetable that day; the
    // announcement says so and wins. Nothing about 2024 is written down.
    const official = holidays('20240106', '20240106');
    expect(resolveProgram('20240106', new Map(), official)).toEqual({
      program: 'D',
      source: 'public-holiday',
    });
    const announced = new Map([['20240106', 'S'] as const]);
    expect(resolveProgram('20240106', announced, official)).toEqual({
      program: 'S',
      source: 'announcement',
    });
  });
});

describe('validateAnnouncements', () => {
  it('reports an announced day that is not a public holiday', () => {
    // 16 Aug 2026 is a Sunday; CTP announced the Saturday programme for it
    // (a bridge day), which no official list covers.
    const announcements = new Map([['20260816', 'S'] as const]);
    const checks = validateAnnouncements(announcements, holidays('20260816', '20260816'));
    expect(checks).toEqual([
      { date: '20260816', program: 'S', rule: 'D', holiday: null, issue: 'not-a-public-holiday' },
    ]);
  });

  it('reports an announced holiday that differs from the rule', () => {
    const announcements = new Map([['20240106', 'S'] as const]);
    const checks = validateAnnouncements(announcements, holidays('20240106', '20240106'));
    expect(checks).toHaveLength(1);
    expect(checks[0].issue).toBe('different-from-the-rule');
    expect(checks[0].rule).toBe('D');
    expect(checks[0].holiday?.name).toBe('Botezul Domnului (Boboteaza)');
  });

  it('says nothing when the announcement agrees with the rule', () => {
    // 30 Nov 2026 is a public holiday; CTP announced the Sunday programme,
    // which is what the rule gives.
    const announcements = new Map([['20261130', 'D'] as const]);
    expect(validateAnnouncements(announcements, holidays('20261130', '20261130'))).toEqual([]);
  });

  it('ignores an announced day that runs its ordinary timetable', () => {
    // The minivacanta announcement covers the whole period: the Saturday
    // and the Sunday of the bridge weekend run their ordinary timetables.
    // Nothing about them is special, so there is nothing to check.
    const announcements = new Map([['20261128', 'S'] as const, ['20261129', 'D'] as const]);
    expect(validateAnnouncements(announcements, holidays('20261128', '20261129'))).toEqual([]);
  });
});

describe('reconcileCalendarDates', () => {
  it('emits no rows for an ordinary week', () => {
    const { rows, changes } = reconcileCalendarDates({
      serviceIds: SERVICES,
      startDate: '20261102',
      endDate: '20261106',
      officialHolidays: holidays('20261102', '20261106'),
    });
    expect(rows).toEqual([]);
    expect(changes).toEqual([]);
  });

  it('removes the weekday service and adds the Sunday one on a holiday', () => {
    const { rows, changes } = reconcileCalendarDates({
      serviceIds: SERVICES,
      startDate: '20261128',
      endDate: '20261202',
      officialHolidays: holidays('20261128', '20261202'),
    });

    expect(rows).toEqual([
      { service_id: 'LV', date: '20261130', exception_type: '2' },
      { service_id: 'D', date: '20261130', exception_type: '1' },
      { service_id: 'LV', date: '20261201', exception_type: '2' },
      { service_id: 'D', date: '20261201', exception_type: '1' },
    ]);
    expect(changes).toEqual([
      { date: '20261130', from: 'LV', to: 'D', source: 'public-holiday' },
      { date: '20261201', from: 'LV', to: 'D', source: 'public-holiday' },
    ]);
  });

  it('follows the announcement for a bridge day', () => {
    // CTP's 15-18 August 2024 announcement: the 15th (Thursday, a legal
    // holiday) ran the Sunday timetable, and the bridge day on the 16th
    // (Friday, NOT a legal holiday) ran the Saturday timetable.
    const announcements = new Map([['20240816', 'S'] as const]);
    const { rows } = reconcileCalendarDates({
      serviceIds: SERVICES,
      startDate: '20240815',
      endDate: '20240816',
      announcements,
      officialHolidays: holidays('20240815', '20240816'),
    });

    expect(rows).toEqual([
      { service_id: 'LV', date: '20240815', exception_type: '2' },
      { service_id: 'D', date: '20240815', exception_type: '1' },
      { service_id: 'LV', date: '20240816', exception_type: '2' },
      { service_id: 'S', date: '20240816', exception_type: '1' },
    ]);
  });

  it('still removes the weekday service when the announced one has no trips', () => {
    const { rows, warnings } = reconcileCalendarDates({
      serviceIds: new Set(['LV', 'S']),
      startDate: '20261130',
      endDate: '20261130',
      officialHolidays: holidays('20261130', '20261130'),
    });
    expect(rows).toEqual([{ service_id: 'LV', date: '20261130', exception_type: '2' }]);
    expect(warnings.some((w) => w.message.includes('no "D" service exists'))).toBe(true);
  });

  it('covers a long window without drifting', () => {
    const { rows } = reconcileCalendarDates({
      serviceIds: SERVICES,
      startDate: '20260401',
      endDate: '20260630',
      officialHolidays: holidays('20260401', '20260630'),
    });
    const dates = [...new Set(rows.map((r) => r.date))].sort();
    expect(dates).toEqual([
      '20260410', // Vinerea Mare
      '20260413', // a doua zi de Paste
      '20260501', // Ziua Muncii
      '20260601', // Ziua Copilului + a doua zi de Rusalii
    ]);
  });

  it('marks every public holiday of the window', () => {
    const { markers } = reconcileCalendarDates({
      serviceIds: SERVICES,
      startDate: '20261128',
      endDate: '20261202',
      officialHolidays: holidays('20261128', '20261202'),
    });
    // 30 Nov and 1 Dec are holidays; 28 Nov (Saturday) and 29 Nov (Sunday)
    // are not, even though 29 Nov is in the minivacanta.
    expect(markers).toEqual([
      { date: '20261130', kind: 'holiday', name: 'Sfântul Apostol Andrei' },
      { date: '20261201', kind: 'holiday', name: 'Ziua Națională a României' },
    ]);
  });

  it('marks an announced day that is not a public holiday as special', () => {
    const announcements = new Map([['20260816', 'S'] as const]);
    const { markers, warnings } = reconcileCalendarDates({
      serviceIds: SERVICES,
      startDate: '20260816',
      endDate: '20260816',
      announcements,
      officialHolidays: holidays('20260816', '20260816'),
    });
    expect(markers).toEqual([{ date: '20260816', kind: 'special', name: null }]);
    expect(warnings.some((w) => w.message.includes('is not a public holiday'))).toBe(true);
  });

  it('does not mark a bridge weekend day that runs its ordinary timetable', () => {
    // The minivacanta announcement covers 28 Nov - 1 Dec. The Saturday and
    // the Sunday of that weekend run their ordinary timetables, so they are
    // not marked -- only the two actual holidays are.
    const announcements = new Map([
      ['20261128', 'S'] as const,
      ['20261129', 'D'] as const,
      ['20261130', 'D'] as const,
      ['20261201', 'D'] as const,
    ]);
    const { markers } = reconcileCalendarDates({
      serviceIds: SERVICES,
      startDate: '20261128',
      endDate: '20261201',
      announcements,
      officialHolidays: holidays('20261128', '20261201'),
    });
    expect(markers).toEqual([
      { date: '20261130', kind: 'holiday', name: 'Sfântul Apostol Andrei' },
      { date: '20261201', kind: 'holiday', name: 'Ziua Națională a României' },
    ]);
  });
});

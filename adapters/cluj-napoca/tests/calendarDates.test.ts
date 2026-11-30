import { describe, expect, it } from 'vitest';

import { reconcileCalendarDates } from '../src/assemble/derive/calendarDates.ts';
import {
  indexOverrides,
  PROGRAM_OVERRIDES,
  resolveProgram,
  weekdayProgram,
} from '../src/assemble/derive/serviceCalendar.ts';

const SERVICES = new Set(['LV', 'S', 'D']);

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
    expect(resolveProgram('20261130')).toEqual({ program: 'D', source: 'legal-holiday' });
    expect(resolveProgram('20261201')).toEqual({ program: 'D', source: 'legal-holiday' });
  });

  it('lets an announcement win over the legal-holiday default', () => {
    const announcements = new Map([['20261130', 'D'] as const]);
    expect(resolveProgram('20261130', announcements)).toEqual({
      program: 'D',
      source: 'announcement',
    });

    // A bridge day that is not a public holiday at all: only the
    // announcement can say it runs the Saturday timetable.
    const bridge = new Map([['20260816', 'S'] as const]);
    expect(resolveProgram('20260816', bridge)).toEqual({
      program: 'S',
      source: 'announcement',
    });
  });

  it('lets an announcement keep the weekday timetable on a holiday', () => {
    // Christmas Eve is not a legal holiday; CTP ran the weekday timetable.
    const announcements = new Map([['20251224', 'LV'] as const]);
    expect(resolveProgram('20251224', announcements)).toEqual({
      program: 'LV',
      source: 'announcement',
    });
  });

  it('applies a documented override when no announcement is available', () => {
    const overrides = indexOverrides();
    expect(resolveProgram('20240106', new Map(), overrides)).toEqual({
      program: 'S',
      source: 'override',
    });
    expect(PROGRAM_OVERRIDES.map((o) => o.date)).toContain('20240106');
  });
});

describe('reconcileCalendarDates', () => {
  it('emits no rows for an ordinary week', () => {
    const { rows, changes } = reconcileCalendarDates({
      serviceIds: SERVICES,
      startDate: '20261102',
      endDate: '20261106',
    });
    expect(rows).toEqual([]);
    expect(changes).toEqual([]);
  });

  it('removes the weekday service and adds the Sunday one on a holiday', () => {
    const { rows, changes } = reconcileCalendarDates({
      serviceIds: SERVICES,
      startDate: '20261128',
      endDate: '20261202',
    });

    expect(rows).toEqual([
      { service_id: 'LV', date: '20261130', exception_type: '2' },
      { service_id: 'D', date: '20261130', exception_type: '1' },
      { service_id: 'LV', date: '20261201', exception_type: '2' },
      { service_id: 'D', date: '20261201', exception_type: '1' },
    ]);
    expect(changes).toEqual([
      { date: '20261130', from: 'LV', to: 'D', source: 'legal-holiday' },
      { date: '20261201', from: 'LV', to: 'D', source: 'legal-holiday' },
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
    });
    expect(rows).toEqual([{ service_id: 'LV', date: '20261130', exception_type: '2' }]);
    expect(warnings.some((w) => w.message.includes('no "D" service exists'))).toBe(true);
  });

  it('covers a long window without drifting', () => {
    const { rows } = reconcileCalendarDates({
      serviceIds: SERVICES,
      startDate: '20260401',
      endDate: '20260630',
    });
    const dates = [...new Set(rows.map((r) => r.date))].sort();
    expect(dates).toEqual([
      '20260410', // Vinerea Mare
      '20260413', // a doua zi de Paste
      '20260501', // Ziua Muncii
      '20260601', // Ziua Copilului + a doua zi de Rusalii
    ]);
  });
});

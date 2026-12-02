import { describe, expect, it } from 'vitest';

import {
  addDays,
  isStatutoryHoliday,
  orthodoxEaster,
  statutoryHolidays,
  weekdayOf,
  yearsIn,
} from '../src/assemble/derive/legalHolidays.ts';

describe('orthodoxEaster', () => {
  it('matches the published Orthodox Easter dates', () => {
    // Gregorian dates of Orthodox Easter, cross-checked against the
    // Romanian holiday lists (Paștele = Easter Sunday + Easter Monday).
    const cases: Array<[number, number, number]> = [
      [2024, 5, 5],
      [2025, 4, 20],
      [2026, 4, 12],
      [2027, 5, 2],
      [2028, 4, 16],
    ];
    for (const [year, month, day] of cases) {
      expect(orthodoxEaster(year), `Easter ${year}`).toEqual({ month, day });
    }
  });
});

describe('statutoryHolidays', () => {
  it('lists 16 distinct dates for 2026', () => {
    const holidays = statutoryHolidays(2026);
    expect(holidays.size).toBe(16);
    expect([...holidays.keys()]).toContain('20260101'); // Anul Nou
    expect([...holidays.keys()]).toContain('20260102'); // a doua zi de Anul Nou
    expect([...holidays.keys()]).toContain('20260106'); // Boboteaza
    expect([...holidays.keys()]).toContain('20260107'); // Sfantul Ioan Botezatorul
    expect([...holidays.keys()]).toContain('20260124'); // Ziua Unirii Principatelor
    expect([...holidays.keys()]).toContain('20260410'); // Vinerea Mare
    expect([...holidays.keys()]).toContain('20260412'); // Pastea
    expect([...holidays.keys()]).toContain('20260413'); // a doua zi de Paste
    expect([...holidays.keys()]).toContain('20260501'); // Ziua Muncii
    expect([...holidays.keys()]).toContain('20260531'); // Rusaliile
    expect([...holidays.keys()]).toContain('20260601'); // Ziua Copilului + a doua zi de Rusalii
    expect([...holidays.keys()]).toContain('20260815'); // Adormirea Maicii Domnului
    expect([...holidays.keys()]).toContain('20261130'); // Sfantul Andrei
    expect([...holidays.keys()]).toContain('20261201'); // Ziua Nationala
    expect([...holidays.keys()]).toContain('20261225'); // Craciunul
    expect([...holidays.keys()]).toContain('20261226');
  });

  it('lists 17 distinct dates for 2027', () => {
    const holidays = statutoryHolidays(2027);
    expect(holidays.size).toBe(17);
    expect([...holidays.keys()]).toContain('20270430'); // Vinerea Mare
    expect([...holidays.keys()]).toContain('20270502'); // Pastea
    expect([...holidays.keys()]).toContain('20270503'); // a doua zi de Paste
    expect([...holidays.keys()]).toContain('20270620'); // Rusaliile
    expect([...holidays.keys()]).toContain('20270621'); // a doua zi de Rusalii
    expect([...holidays.keys()]).toContain('20271130');
    expect([...holidays.keys()]).toContain('20271225');
  });

  it('keeps 1 June once even though it is two holidays', () => {
    const holidays = statutoryHolidays(2026);
    expect(holidays.get('20260601')).toContain('Ziua Copilului');
    expect(holidays.get('20260601')).toContain('Rusalii');
  });

  it('names the holidays', () => {
    expect(statutoryHolidays(2026).get('20261130')).toBe('Sfântul Apostol Andrei');
    expect(statutoryHolidays(2026).get('20261201')).toBe('Ziua Națională a României');
    expect(statutoryHolidays(2026).get('20260124')).toBe('Ziua Unirii Principatelor Române');
  });

  it('computes the same holidays for a year in the past as for one ahead', () => {
    // The whole point of deriving them from the statute: a date in the past
    // is not special, and nothing in the source file goes stale.
    expect(statutoryHolidays(2024).size).toBe(17);
    expect([...statutoryHolidays(2024).keys()]).toContain('20240124');
    expect([...statutoryHolidays(2030).keys()]).toContain('20300124');
  });
});

describe('date helpers', () => {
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

  it('recognises statutory holidays', () => {
    expect(isStatutoryHoliday('20261130')).toBe(true);
    expect(isStatutoryHoliday('20261201')).toBe(true);
    expect(isStatutoryHoliday('20261202')).toBe(false);
    expect(isStatutoryHoliday('20261128')).toBe(false);
  });
});

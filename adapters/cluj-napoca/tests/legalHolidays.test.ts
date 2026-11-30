import { describe, expect, it } from 'vitest';

import {
  addDays,
  isLegalHoliday,
  orthodoxEaster,
  romanianLegalHolidays,
  weekdayOf,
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

describe('romanianLegalHolidays', () => {
  it('lists 16 distinct dates for 2026', () => {
    const holidays = romanianLegalHolidays(2026);
    expect(holidays).toHaveLength(16);
    expect(holidays).toContain('20260101'); // Anul Nou
    expect(holidays).toContain('20260102'); // a doua zi de Anul Nou
    expect(holidays).toContain('20260106'); // Boboteaza
    expect(holidays).toContain('20260107'); // Sfantul Ioan Botezatorul
    expect(holidays).toContain('20260124'); // Ziua Unirii (2024-2027 only)
    expect(holidays).toContain('20260410'); // Vinerea Mare
    expect(holidays).toContain('20260412'); // Pastea
    expect(holidays).toContain('20260413'); // a doua zi de Paste
    expect(holidays).toContain('20260501'); // Ziua Muncii
    expect(holidays).toContain('20260531'); // Rusaliile
    expect(holidays).toContain('20260601'); // Ziua Copilului + a doua zi de Rusalii
    expect(holidays).toContain('20260815'); // Adormirea Maicii Domnului
    expect(holidays).toContain('20261130'); // Sfantul Andrei (2024-2027 only)
    expect(holidays).toContain('20261201'); // Ziua Nationala
    expect(holidays).toContain('20261225'); // Craciunul
    expect(holidays).toContain('20261226');
  });

  it('lists 17 distinct dates for 2027', () => {
    const holidays = romanianLegalHolidays(2027);
    expect(holidays).toHaveLength(17);
    expect(holidays).toContain('20270430'); // Vinerea Mare
    expect(holidays).toContain('20270502'); // Pastea
    expect(holidays).toContain('20270503'); // a doua zi de Paste
    expect(holidays).toContain('20270620'); // Rusaliile
    expect(holidays).toContain('20270621'); // a doua zi de Rusalii
    expect(holidays).toContain('20271130');
    expect(holidays).toContain('20271225');
  });

  it('drops the one-time additions outside 2024-2027', () => {
    // 24 January and 30 November only exist as extra holidays for 2024-2027.
    expect(romanianLegalHolidays(2028)).not.toContain('20280124');
    expect(romanianLegalHolidays(2028)).not.toContain('20281130');
    expect(romanianLegalHolidays(2027)).toContain('20271130');
  });

  it('keeps 1 June once even though it is two holidays', () => {
    const holidays = romanianLegalHolidays(2026);
    expect(holidays.filter((d) => d === '20260601')).toHaveLength(1);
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

  it('recognises legal holidays', () => {
    expect(isLegalHoliday('20261130')).toBe(true);
    expect(isLegalHoliday('20261201')).toBe(true);
    expect(isLegalHoliday('20261202')).toBe(false);
    expect(isLegalHoliday('20261128')).toBe(false);
  });
});

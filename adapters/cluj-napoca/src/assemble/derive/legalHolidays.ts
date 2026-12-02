// @ts-nocheck - full typing is a follow-up; this file was converted to .ts for tooling parity (tsc check, tsx run).
/**
 * Romanian public holidays.
 *
 * Why this exists: CTP publishes three timetables per line (`lv` = Mon-Fri,
 * `s` = Saturday, `d` = Sunday) and announces, a couple of days ahead, which
 * one applies on each day of a minivacanță. The feed's `calendar.txt` is
 * synthesized from the service-id prefix alone, so without a holiday calendar
 * every legal holiday renders as a normal weekday and riders wait for buses
 * that are not running.
 *
 * WHERE THE DATES COME FROM
 *
 * Two official sources, and neither of them is a list of dates written in this
 * file:
 *
 *   1. THE STATUTE. Codul Muncii (Legea nr. 53/2003) art. 139(1) names the
 *      public holidays Romania observes. The list is quoted below as the law
 *      states it -- a month and a day, plus the movable feasts -- and the
 *      dates are COMPUTED from it. That is why a date in the past is no
 *      different from a date in the future: 2024's holidays come out of the
 *      same rule as 2030's. Nothing here goes stale, and nothing has to be
 *      edited each year.
 *
 *      Sources read while writing this:
 *      - MMSS (Ministry of Labour), the republished Labour Code with art. 139
 *        in full: https://mmuncii.ro/j33/images/Documente/MMSS/Legislatie/legea_53.pdf
 *      - Legea nr. 52/2023 (the amendment that added 6 and 7 January), on the
 *        official legislative portal: https://legislatie.just.ro/Public/DetaliiDocument/265498
 *
 *   2. THE GOVERNMENT'S YEARLY DECISION. Art. 139(4) lets the Government add
 *      days ("zile libere") around the holidays for the budgetary sector, by
 *      decision, until 15 January each year. That list changes every year, so
 *      it is FETCHED from the official portal rather than written down here --
 *      see `sources/ro-holidays/`.
 *
 * All dates are 'YYYYMMDD' strings, the format the rest of the adapter uses.
 */

import { MONTH_NAMES } from './roHolidayMonths.ts';

/**
 * Art. 139(1) of Codul Muncii: the public holidays Romania observes.
 *
 * Quoted from the law, not from a calendar: the fixed ones are a month and a
 * day, the movable ones are computed from the Orthodox computus.
 */
const STATUTORY_FIXED: Array<[number, number, string]> = [
  [1, 1, 'Anul Nou'],
  [1, 2, 'A doua zi de Anul Nou'],
  [1, 6, 'Botezul Domnului (Boboteaza)'],
  [1, 7, 'Soborul Sfântului Proroc Ioan Botezătorul'],
  [1, 24, 'Ziua Unirii Principatelor Române'],
  [5, 1, 'Ziua Muncii'],
  [6, 1, 'Ziua Copilului'],
  [8, 15, 'Adormirea Maicii Domnului'],
  [11, 30, 'Sfântul Apostol Andrei'],
  [12, 1, 'Ziua Națională a României'],
  [12, 25, 'Crăciunul (prima zi)'],
  [12, 26, 'Crăciunul (a doua zi)'],
];

/**
 * Orthodox Easter (Gregorian) for a given year.
 *
 * Meeus' Julian algorithm: compute the Julian-calendar Easter, then convert
 * the Julian day number to the Gregorian calendar. Valid for any year the
 * feed's calendar window can reach.
 */
export function orthodoxEaster(year: number): { month: number; day: number } {
  const a = year % 4;
  const b = year % 7;
  const c = year % 19;
  const d = (19 * c + 15) % 30;
  const e = (2 * a + 4 * b - d + 34) % 7;
  const julianMonth = Math.floor((d + e + 114) / 31);
  const julianDay = ((d + e + 114) % 31) + 1;

  // Julian calendar -> Julian Day Number.
  // The month is shifted so that March is month 1, which keeps the
  // "153m + 2" day-of-year trick valid for every month.
  const shift = Math.floor((14 - julianMonth) / 12);
  const y = year + 4800 - shift;
  const m = julianMonth + 12 * shift - 3;
  const jdn = julianDay + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - 32083;

  // Julian Day Number -> Gregorian calendar (Fliegel-Van Flandern).
  const fa = jdn + 32044;
  const fb = Math.floor((4 * fa + 3) / 146097);
  const fc = fa - Math.floor((146097 * fb) / 4);
  const fd = Math.floor((4 * fc + 3) / 1461);
  const fe = fc - Math.floor((1461 * fd) / 4);
  const fm = Math.floor((5 * fe + 2) / 153);
  return {
    day: fe - Math.floor((153 * fm + 2) / 5) + 1,
    month: fm + 3 - 12 * Math.floor(fm / 10),
  };
}

/** Format a Date as 'YYYYMMDD' using UTC fields (no local-time drift). */
export function yyyymmdd(d: Date): string {
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
}

/** Parse 'YYYYMMDD' into a UTC Date. */
export function parseYyyymmdd(value: string): Date {
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(4, 6));
  const day = Number(value.slice(6, 8));
  return new Date(Date.UTC(year, month - 1, day));
}

/** Add (or subtract) days on a 'YYYYMMDD' date. */
export function addDays(value: string, days: number): string {
  const d = parseYyyymmdd(value);
  d.setUTCDate(d.getUTCDate() + days);
  return yyyymmdd(d);
}

/** Day of week for a 'YYYYMMDD' date: 0 = Sunday .. 6 = Saturday. */
export function weekdayOf(value: string): number {
  return parseYyyymmdd(value).getUTCDay();
}

/** Calendar year of a 'YYYYMMDD' date. */
export function yearOf(value: string): number {
  return Number(value.slice(0, 4));
}

/** The calendar years a window spans. */
export function yearsIn(startDate: string, endDate: string): number[] {
  const out: number[] = [];
  for (let year = yearOf(startDate); year <= yearOf(endDate); year += 1) out.push(year);
  return out;
}

/**
 * The public holidays of `year` that follow from the statute, with their
 * official names.
 *
 * Computed, so it holds for every year -- including the ones already gone.
 * 2026 gives 16 distinct dates (1 June is both Ziua Copilului and a doua zi
 * de Rusalii), 2027 gives 17.
 */
export function statutoryHolidays(year: number): Map<string, string> {
  const holidays = new Map<string, string>();

  const add = (month: number, day: number, name: string) => {
    const key = `${year}${String(month).padStart(2, '0')}${String(day).padStart(2, '0')}`;
    const existing = holidays.get(key);
    // 1 June can be two things at once (Ziua Copilului + a doua zi de
    // Rusalii). Keep both names rather than losing one.
    holidays.set(key, existing ? `${existing}, ${name}` : name);
  };

  for (const [month, day, name] of STATUTORY_FIXED) add(month, day, name);

  const easter = orthodoxEaster(year);
  const easterDate = `${year}${String(easter.month).padStart(2, '0')}${String(easter.day).padStart(2, '0')}`;
  add(easter.month, easter.day, 'Paștele');
  add(...dateParts(addDays(easterDate, -2)), 'Vinerea Mare');
  add(...dateParts(addDays(easterDate, 1)), 'A doua zi de Paște');
  add(...dateParts(addDays(easterDate, 49)), 'Rusaliile');
  add(...dateParts(addDays(easterDate, 50)), 'A doua zi de Rusalii');

  return holidays;
}

/** Split a 'YYYYMMDD' date back into [month, day] for `add()`. */
function dateParts(value: string): [number, number] {
  return [Number(value.slice(4, 6)), Number(value.slice(6, 8))];
}

/** Is `value` ('YYYYMMDD') a public holiday under the statute? */
export function isStatutoryHoliday(value: string): boolean {
  return statutoryHolidays(yearOf(value)).has(value);
}

/**
 * The official names of the months, for parsing Romanian dates.
 *
 * Exported from its own module so `sources/ro-holidays/` can use it without
 * importing the whole derive layer.
 */
export { MONTH_NAMES };

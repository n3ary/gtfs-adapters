// @ts-nocheck - full typing is a follow-up; this file was converted to .ts for tooling parity (tsc check, tsx run).
/**
 * Romanian public holidays (zile legale) per Codul Muncii art. 139.
 *
 * Why this exists: CTP publishes three timetables per line (`lv` = Mon-Fri,
 * `s` = Saturday, `d` = Sunday) and announces, a couple of days ahead, which
 * one applies on each day of a minivacanță. The feed's `calendar.txt` is
 * synthesized from the service-id prefix alone, so without a holiday calendar
 * every legal holiday renders as a normal weekday and riders wait for buses
 * that are not running.
 *
 * Two kinds of date live here:
 *   - FIXED dates: same day every year (1 Jan, 6 Jan, 1 May, 25 Dec, ...).
 *   - MOVABLE dates: Orthodox Easter / Pentecost, computed with the Julian
 *     computus so the table never needs a yearly edit.
 *
 * The one-time additions from Law 52/2023 (24 January, 30 November) apply
 * for 2024-2027 only — see `ADDITIONAL_HOLIDAY_YEARS`.
 *
 * All dates are 'YYYYMMDD' strings, the format the rest of the adapter uses.
 */

/**
 * Law 52/2023 added two extra one-time public holidays (24 January and
 * 30 November) on top of the art. 139 base list, valid for 2024-2027.
 */
const ADDITIONAL_HOLIDAY_YEARS = new Set([2024, 2025, 2026, 2027]);

/** Month-name -> number, for parsing the Romanian dates in CTP announcements. */
export const MONTH_NAMES: Record<string, number> = {
  ianuarie: 1,
  februarie: 2,
  martie: 3,
  aprilie: 4,
  mai: 5,
  iunie: 6,
  iulie: 7,
  august: 8,
  septembrie: 9,
  octombrie: 10,
  noiembrie: 11,
  decembrie: 12,
};

const FIXED_HOLIDAYS: Array<[number, number]> = [
  [1, 1], // Anul Nou
  [1, 2], // a doua zi de Anul Nou
  [1, 6], // Boboteaza
  [1, 7], // Sfantul Ioan Botezatorul
  [5, 1], // Ziua Muncii
  [6, 1], // Ziua Copilului
  [8, 15], // Adormirea Maicii Domnului
  [12, 1], // Ziua Nationala
  [12, 25], // Craciunul
  [12, 26], // a doua zi de Craciun
];

const ADDITIONAL_HOLIDAYS: Array<[number, number]> = [
  [1, 24], // Ziua Unirii Principatelor Romane
  [11, 30], // Sfantul Andrei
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

/**
 * Every Romanian public holiday in `year`, as sorted 'YYYYMMDD' strings.
 *
 * 2026 -> 16 distinct dates, 2027 -> 17. 1 June is both "Ziua Copilului"
 * and "a doua zi de Rusalii", so it appears once.
 */
export function romanianLegalHolidays(year: number): string[] {
  const dates = new Set<string>();

  const add = (month: number, day: number) => {
    dates.add(`${year}${String(month).padStart(2, '0')}${String(day).padStart(2, '0')}`);
  };

  for (const [month, day] of FIXED_HOLIDAYS) add(month, day);
  if (ADDITIONAL_HOLIDAY_YEARS.has(year)) {
    for (const [month, day] of ADDITIONAL_HOLIDAYS) add(month, day);
  }

  const easter = orthodoxEaster(year);
  const easterDate = `${year}${String(easter.month).padStart(2, '0')}${String(easter.day).padStart(2, '0')}`;
  dates.add(addDays(easterDate, -2)); // Vinerea Mare
  dates.add(easterDate); // Pastea
  dates.add(addDays(easterDate, 1)); // a doua zi de Paste
  dates.add(addDays(easterDate, 49)); // Rusaliile
  dates.add(addDays(easterDate, 50)); // a doua zi de Rusalii

  return [...dates].sort();
}

/** Is `value` ('YYYYMMDD') a Romanian public holiday? */
export function isLegalHoliday(value: string): boolean {
  return romanianLegalHolidays(yearOf(value)).includes(value);
}

// @ts-nocheck - full typing is a follow-up; this file was converted to .ts for tooling parity (tsc check, tsx run).
/**
 * The official public holidays of a window.
 *
 * Two official sources, neither of them a list of dates written in this
 * repository:
 *
 *   1. Codul Muncii (Legea nr. 53/2003) art. 139(1) -- the public holidays
 *      Romania observes. Computed per year from the law's structure, so it
 *      holds for every year and a date in the past is no different from a
 *      date in the future.
 *   2. The Government's yearly decision (art. 139(4)) -- the extra days it
 *      grants around the holidays for the budgetary sector. Fetched from the
 *      official legislative portal, because it changes every year.
 *
 * The result is the list the feed is checked against: a date in it is a
 * public holiday, and a date in it that CTP announces a special timetable
 * for is the operator agreeing with the law.
 */

import { yearOf } from '../../lib/dates.ts';
import { statutoryHolidays } from './legalHolidays.ts';
import type { OfficialHoliday } from './serviceCalendar.ts';

/** A day granted off by the Government's yearly decision. */
export interface GovernmentDay {
  /** 'YYYYMMDD' */
  date: string;
  name: string | null;
  /** The act that granted it, e.g. 'HG 2/2025'. */
  source: string;
}

/**
 * The public holidays in [startDate, endDate].
 *
 * @param startDate 'YYYYMMDD', inclusive
 * @param endDate   'YYYYMMDD', inclusive
 * @param decisions year -> the days that year's decision granted off
 */
export function officialHolidaysForWindow(
  startDate: string,
  endDate: string,
  decisions: Map<number, GovernmentDay[]> = new Map(),
): Map<string, OfficialHoliday> {
  const out = new Map<string, OfficialHoliday>();

  const firstYear = yearOf(startDate);
  const lastYear = yearOf(endDate);
  for (let year = firstYear; year <= lastYear; year += 1) {
    for (const [date, name] of statutoryHolidays(year)) {
      if (date < startDate || date > endDate) continue;
      out.set(date, { name, source: 'Codul Muncii art. 139' });
    }
  }

  for (const days of decisions.values()) {
    for (const day of days) {
      if (day.date < startDate || day.date > endDate) continue;
      // A day that is already a public holiday keeps the law's name.
      if (out.has(day.date)) continue;
      out.set(day.date, { name: day.name, source: day.source });
    }
  }

  return out;
}

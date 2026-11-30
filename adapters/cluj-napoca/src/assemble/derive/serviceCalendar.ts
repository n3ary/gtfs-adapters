// @ts-nocheck - full typing is a follow-up; this file was converted to .ts for tooling parity (tsc check, tsx run).
/**
 * Which of CTP's three timetables runs on a given date.
 *
 * CTP publishes three timetables per line and names them by service-id
 * prefix: `LV` (Luni-Vineri / Mon-Fri), `S` (Sâmbătă / Saturday), `D`
 * (Duminică / Sunday). `calendar.txt` maps those to weekday bits, which is
 * enough for an ordinary week — but not for a public holiday, where the
 * operator swaps in a different timetable and says so in an announcement.
 *
 * Resolution order (first match wins):
 *
 *   1. ANNOUNCEMENT — CTP's own "program special" table for a minivacanță.
 *      Authoritative: it covers legal holidays AND the bridge days around
 *      them, and it records when the operator deliberately kept the weekday
 *      timetable (e.g. Christmas Eve).
 *   2. OVERRIDE     — a documented deviation from the default rule, for the
 *      case where the announcement has already scrolled off the news index.
 *   3. LEGAL HOLIDAY — default rule: a Romanian public holiday runs the
 *      Sunday (`D`) timetable. This is what CTP publishes for every weekday
 *      holiday we have checked (New Year, Boboteaza, Easter, Pentecost,
 *      Labour Day, Children's Day, Sfântul Andrei, National Day, Christmas).
 *   4. WEEKDAY      — otherwise the plain weekday pattern: Mon-Fri `LV`,
 *      Saturday `S`, Sunday `D`.
 *
 * The legal-holiday default is a rule, not a fact: CTP's choices are not
 * perfectly regular (6 Jan 2024 ran the Saturday timetable). Rules 1 and 2
 * exist to correct it wherever we have evidence.
 */

import type { ServiceProgram } from '../../sources/ctp-announcements/parse.ts';
import { isLegalHoliday, weekdayOf } from './legalHolidays.ts';

export type { ServiceProgram };

export interface ProgramOverride {
  /** 'YYYYMMDD' */
  date: string;
  program: ServiceProgram;
  /** Why — quote the announcement so the entry can be re-checked later. */
  reason: string;
}

/**
 * Operator deviations from the default rule.
 *
 * Kept small on purpose: this is the fallback for announcements we can no
 * longer fetch, not a second copy of the announcement feed.
 */
export const PROGRAM_OVERRIDES: ProgramOverride[] = [
  {
    // CTP's Christmas 2023 announcement: 6 January 2024 (a Friday) ran the
    // SATURDAY timetable, not the Sunday one the legal-holiday default gives.
    date: '20240106',
    program: 'S',
    reason: 'CTP announcement 23.12.2023: "conform programului de transport pentru zilele de sâmbătă"',
  },
];

/** The plain weekday pattern for a date. */
export function weekdayProgram(date: string): ServiceProgram {
  const dow = weekdayOf(date); // 0 = Sunday .. 6 = Saturday
  if (dow === 6) return 'S';
  if (dow === 0) return 'D';
  return 'LV';
}

export type ProgramSource = 'announcement' | 'override' | 'legal-holiday' | 'weekday';

export interface ProgramResolution {
  program: ServiceProgram;
  source: ProgramSource;
}

/** Build the lookup maps the resolver takes. */
export function indexOverrides(overrides: ProgramOverride[] = PROGRAM_OVERRIDES): Map<string, ProgramOverride> {
  return new Map(overrides.map((o) => [o.date, o]));
}

/**
 * Resolve the timetable for one date.
 *
 * @param date          'YYYYMMDD'
 * @param announcements date -> program, from CTP's announcements
 * @param overrides     date -> override
 */
export function resolveProgram(
  date: string,
  announcements: Map<string, ServiceProgram> = new Map(),
  overrides: Map<string, ProgramOverride> = indexOverrides(),
): ProgramResolution {
  const announced = announcements.get(date);
  if (announced) return { program: announced, source: 'announcement' };

  const override = overrides.get(date);
  if (override) return { program: override.program, source: 'override' };

  if (isLegalHoliday(date)) return { program: 'D', source: 'legal-holiday' };

  return { program: weekdayProgram(date), source: 'weekday' };
}

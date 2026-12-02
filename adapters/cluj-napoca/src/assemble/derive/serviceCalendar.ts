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
 *   2. PUBLIC HOLIDAY — the default rule: a public holiday runs the Sunday
 *      (`D`) timetable. The holiday list comes from the official sources
 *      (Codul Muncii art. 139 plus the Government's yearly decision), not
 *      from a list written down here — see `derive/legalHolidays.ts` and
 *      `sources/ro-holidays/`.
 *   3. WEEKDAY       — otherwise the plain weekday pattern: Mon-Fri `LV`,
 *      Saturday `S`, Sunday `D`.
 *
 * There is deliberately NO hardcoded override list. An override would put a
 * holiday -- or a timetable -- into the source file, and the source file
 * cannot be right about the past (nothing official publishes it any more)
 * and cannot be trusted about the future (the announcement says otherwise
 * next week). The announcement and the official holiday list cover both
 * directions.
 *
 * The rule itself is a rule, not a fact: CTP's choices are not perfectly
 * regular (6 Jan 2024 ran the Saturday timetable). The announcement wins
 * whenever there is one, and `validateAnnouncements` reports the days where
 * the two disagree so a human can look.
 */

import { weekdayOf } from '../../lib/dates.ts';
import type { ServiceProgram } from '../../sources/ctp-announcements/parse.ts';

export type { ServiceProgram };

/** The plain weekday pattern for a date. */
export function weekdayProgram(date: string): ServiceProgram {
  const dow = weekdayOf(date); // 0 = Sunday .. 6 = Saturday
  if (dow === 6) return 'S';
  if (dow === 0) return 'D';
  return 'LV';
}

export type ProgramSource = 'announcement' | 'public-holiday' | 'weekday';

export interface ProgramResolution {
  program: ServiceProgram;
  source: ProgramSource;
}

/** An official holiday, with the act it came from. */
export interface OfficialHoliday {
  /** The official name, where the source gives one. */
  name: string | null;
  /** Where it came from: 'statute' or the act that granted it. */
  source: string;
}

/**
 * Resolve the timetable for one date.
 *
 * @param date             'YYYYMMDD'
 * @param announcements    date -> program, from CTP's announcements
 * @param officialHolidays date -> holiday, from the official sources
 */
export function resolveProgram(
  date: string,
  announcements: Map<string, ServiceProgram> = new Map(),
  officialHolidays: Map<string, OfficialHoliday> = new Map(),
): ProgramResolution {
  const announced = announcements.get(date);
  if (announced) return { program: announced, source: 'announcement' };

  if (officialHolidays.has(date)) return { program: 'D', source: 'public-holiday' };

  return { program: weekdayProgram(date), source: 'weekday' };
}

/** One finding of the announcement check. */
export interface AnnouncementCheck {
  date: string;
  /** The programme CTP announced for the date. */
  program: ServiceProgram;
  /** The programme the holiday rule gives for the date. */
  rule: ServiceProgram;
  /** The official holiday on that date, if any. */
  holiday: OfficialHoliday | null;
  /** Why the announced day is worth a look. */
  issue: AnnouncementIssue;
}

/**
 * What an announced day says about the official list.
 *
 *   - `not-a-public-holiday` — CTP runs a special timetable on a day that
 *     is not an official holiday. That happens and is not wrong (the clergy's
 *     6-7 January, a company-wide day off), but it means the holiday list
 *     alone does not explain the timetable.
 *   - `different-from-the-rule` — CTP runs a different timetable on an
 *     official holiday than the "holiday -> Sunday" rule gives. The
 *     announcement wins; the finding says so.
 */
export type AnnouncementIssue = 'not-a-public-holiday' | 'different-from-the-rule';

/**
 * Check the announced days against the official holidays.
 *
 * The comparison is against the RULE, not against the plain weekday: a
 * holiday runs the Sunday programme unless the operator says otherwise, so
 * an announcement that differs from the rule is what needs a human's eye.
 *
 * A day the announcement leaves alone is not reported: the minivacanta
 * announcement covers the whole period, including the weekend days that run
 * their ordinary timetables. An announced day that agrees with the rule is
 * not reported either -- there is nothing to look at.
 *
 * @param announcements    date -> program, from CTP's announcements
 * @param officialHolidays date -> holiday, from the official sources
 */
export function validateAnnouncements(
  announcements: Map<string, ServiceProgram>,
  officialHolidays: Map<string, OfficialHoliday>,
): AnnouncementCheck[] {
  const out: AnnouncementCheck[] = [];
  for (const [date, program] of announcements) {
    const holiday = officialHolidays.get(date) ?? null;
    // The rule: a public holiday runs the Sunday programme, every other day
    // runs its ordinary weekday programme.
    const rule = holiday ? 'D' : weekdayProgram(date);
    if (program === rule) continue;

    out.push({
      date,
      program,
      rule,
      holiday,
      issue: holiday ? 'different-from-the-rule' : 'not-a-public-holiday',
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

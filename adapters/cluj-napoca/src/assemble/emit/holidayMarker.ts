// @ts-nocheck - full typing is a follow-up; this file was converted to .ts for tooling parity (tsc check, tsx run).
/**
 * Emit the `_holidays` producer-extension CSV.
 *
 * **Why an extension**: `calendar_dates.txt` says "on this date the
 * timetable is different". It does not say WHICH holiday it is — GTFS has no
 * field for a holiday's name, and no standard mechanism marks a date as a
 * public holiday at all. A consumer that wants to say "today is Sfântul
 * Andrei" needs the name and the fact that the day is an official holiday.
 *
 * So the adapter publishes the marker itself, next to the public files:
 *
 *   date,kind,name
 *   20261130,holiday,Sfântul Apostol Andrei
 *   20261201,holiday,Ziua Națională a României
 *
 * `kind` is `holiday` for a date the official sources list as a public
 * holiday, and `special` for a date the operator announced a special
 * timetable for without it being an official holiday (the clergy's 6-7
 * January, a company-wide day off). Both mean "the timetable is different
 * today"; only the first means "the state calls it a holiday".
 *
 * The orchestrator reads the file from the zip and hands the rows to
 * `staticExtension()` (see `producerExtensions` in `../../static/extension.ts`),
 * which writes them into the `_holidays` table of the published SQLite.
 */

import type { HolidayMarkerRow } from '../derive/calendarDates.ts';

/** The DDL the publisher creates for the `_holidays` table. */
export const HOLIDAY_COLUMNS = [
  ['date', 'TEXT NOT NULL'],
  ['kind', 'TEXT NOT NULL'],
  ['name', 'TEXT'],
];

/** The CSV header of `_holidays.txt`. */
export const HOLIDAY_HEADER = 'date,kind,name';

/**
 * The `_holidays.txt` content.
 *
 * Returns '' when there is nothing to mark, so the caller drops the file
 * instead of shipping a header-only CSV.
 */
export function buildHolidaysTxt(markers: HolidayMarkerRow[]): string {
  if (markers.length === 0) return '';
  const lines = [HOLIDAY_HEADER];
  for (const marker of markers) {
    // The name can hold a comma ("Ziua Copilului, a doua zi de Rusalii"),
    // so it is quoted.
    const name = marker.name ? `"${marker.name.replace(/"/g, '""')}"` : '';
    lines.push(`${marker.date},${marker.kind},${name}`);
  }
  return `${lines.join('\n')}\n`;
}

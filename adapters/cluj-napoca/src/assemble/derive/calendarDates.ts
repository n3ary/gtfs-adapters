// @ts-nocheck - full typing is a follow-up; this file was converted to .ts for tooling parity (tsc check, tsx run).
/**
 * `calendar_dates.txt` — the per-date exceptions to the weekly pattern.
 *
 * `calendar.txt` (see `./calendar.ts`) is synthesized from the service-id
 * prefix, so it encodes an ordinary week: `LV` runs Mon-Fri, `S` on Saturday,
 * `D` on Sunday. On a public holiday CTP runs a different timetable — and
 * without an exception row the feed says the weekday timetable runs, so a
 * rider waits for a bus that does not exist.
 *
 * GTFS models this exactly: `calendar_dates.txt` removes a service on a date
 * (`exception_type = 2`) and/or adds one (`exception_type = 1`). We emit the
 * pair (remove the weekday pattern, add the announced one) only for the dates
 * where the two actually differ — an ordinary day produces no rows at all.
 *
 * This is the standard GTFS mechanism, so every consumer that reads
 * `calendar.txt` (the app included) picks the exception up for free.
 */

import { CalendarDateRowSchema, serializeRows } from '@n3ary/gtfs-spec/spec';

import { info, warnMsg } from '../../lib/log-severity.ts';
import {
  indexOverrides,
  type ProgramOverride,
  resolveProgram,
  type ServiceProgram,
  weekdayProgram,
} from './serviceCalendar.ts';

/** A service change on one date, for the build log. */
export interface ServiceChange {
  date: string;
  /** The timetable the plain weekday pattern would have given. */
  from: ServiceProgram;
  /** The timetable that actually runs. */
  to: ServiceProgram;
  source: string;
}

export interface CalendarDatesResult {
  rows: Array<{ service_id: string; date: string; exception_type: string }>;
  changes: ServiceChange[];
  warnings: Array<{ severity: string; message: string }>;
}

/**
 * Build the `calendar_dates.txt` rows for a calendar window.
 *
 * @param serviceIds     service_ids present in `calendar.txt` — a service we
 *                        have no trips for cannot be added or removed
 * @param startDate      'YYYYMMDD', inclusive
 * @param endDate        'YYYYMMDD', inclusive
 * @param announcements  date -> program, from CTP's announcements
 * @param overrides      date -> override
 */
export function reconcileCalendarDates({
  serviceIds,
  startDate,
  endDate,
  announcements = new Map(),
  overrides = indexOverrides(),
}: {
  serviceIds: Set<string> | string[];
  startDate: string;
  endDate: string;
  announcements?: Map<string, ServiceProgram>;
  overrides?: Map<string, ProgramOverride>;
}): CalendarDatesResult {
  const have = serviceIds instanceof Set ? serviceIds : new Set(serviceIds);
  const rows: CalendarDatesResult['rows'] = [];
  const changes: ServiceChange[] = [];
  const warnings: CalendarDatesResult['warnings'] = [];

  // Walk the window day by day. The window is at most ~180 days, so a simple
  // loop over UTC dates is plenty.
  let cursor = startDate;
  let guard = 0;
  while (cursor <= endDate && guard < 1000) {
    guard += 1;
    const base = weekdayProgram(cursor);
    const { program: target, source } = resolveProgram(cursor, announcements, overrides);

    if (target !== base) {
      const baseKnown = have.has(base);
      const targetKnown = have.has(target);

      if (!targetKnown) {
        // The announced timetable has no trips in this feed. Removing the
        // weekday pattern still matters: the day then has no service at all,
        // which is closer to the truth than showing a timetable that does not
        // run.
        warnings.push(
          warnMsg(
            `calendar_dates: ${cursor} announces the "${target}" programme but no "${target}" service exists in the feed`,
          ),
        );
      }

      if (baseKnown) {
        rows.push({ service_id: base, date: cursor, exception_type: '2' });
      }
      if (targetKnown) {
        rows.push({ service_id: target, date: cursor, exception_type: '1' });
      }
      if (!baseKnown && !targetKnown) {
        warnings.push(
          warnMsg(`calendar_dates: ${cursor} changes ${base} -> ${target} but neither service exists in the feed`),
        );
      } else {
        changes.push({ date: cursor, from: base, to: target, source });
      }
    }

    // Next day.
    const y = Number(cursor.slice(0, 4));
    const m = Number(cursor.slice(4, 6));
    const d = Number(cursor.slice(6, 8));
    const dt = new Date(Date.UTC(y, m - 1, d + 1));
    cursor = `${dt.getUTCFullYear()}${String(dt.getUTCMonth() + 1).padStart(2, '0')}${String(dt.getUTCDate()).padStart(
      2,
      '0',
    )}`;
  }

  if (changes.length > 0) {
    warnings.push(
      info(
        `calendar_dates: ${changes.length} date(s) differ from the weekday pattern — ` +
          changes
            .slice(0, 12)
            .map((c) => `${c.date} ${c.from}->${c.to} (${c.source})`)
            .join(', ') +
          (changes.length > 12 ? `, +${changes.length - 12} more` : ''),
      ),
    );
  }

  return { rows, changes, warnings };
}

/**
 * Serialize the rows to `calendar_dates.txt` content.
 *
 * Returns '' when there are no exceptions, so the caller drops the file
 * instead of shipping a header-only CSV (the assembler already skips empty
 * optional files).
 */
export async function calendarDatesToTxt(
  rows: Array<{ service_id: string; date: string; exception_type: string }>,
): Promise<string> {
  if (rows.length === 0) return '';
  return serializeRows(CalendarDateRowSchema, rows);
}

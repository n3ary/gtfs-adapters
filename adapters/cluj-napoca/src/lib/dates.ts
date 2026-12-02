// @ts-nocheck - full typing is a follow-up; this file was converted to .ts for tooling parity (tsc check, tsx run).
/**
 * Dates for the feed.
 *
 * Two kinds of "day" live here, and mixing them up is how a feed ends up a
 * day off:
 *
 *   - A DATE ('YYYYMMDD') -- a calendar day with no time and no zone.
 *     Formatted from UTC fields, so the same date comes out on every machine
 *     that builds the feed.
 *   - The FEED DAY -- the calendar day an instant belongs to in the
 *     operator's timezone. "What day is it for the feed" is a question about
 *     the operator, not about the build machine: a build that runs at 23:30
 *     UTC is already the next day in Bucharest, and the feed has to say so.
 *
 * Every instant becomes a feed day here, in one place, and the feed's window
 * is computed by one function -- so the window `calendar.txt` declares and
 * the window the ingest reads cannot drift apart.
 *
 * The Romanian month names live here too: the official sources write their
 * dates as prose ("23 ianuarie, 2 mai si 14 august 2023"), and that prose has
 * to become dates somewhere. Prose is read only where a source offers nothing
 * machine-readable; where a publisher exposes a timestamp, that timestamp is
 * used instead.
 */

/** The timezone the operator publishes in, and the feed's days are counted in. */
export const FEED_TIME_ZONE = 'Europe/Bucharest';

/** Romanian month names, as the official sources spell them. */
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

/** The Romanian letters that carry a diacritic, and the ASCII they fold to. */
const DIACRITIC_FOLD: Record<string, string> = {
  ă: 'a',
  â: 'a',
  î: 'i',
  ș: 's',
  ş: 's',
  ț: 't',
  ţ: 't',
};

/**
 * The month number of a Romanian month name, or null when it is not one.
 *
 * The name is folded to ASCII before the lookup, so the spelling of the
 * source does not matter ("Decembrie", "decembrie", "DECEMBRIE").
 */
export function monthNumber(monthName: string): number | null {
  const folded = monthName.toLowerCase().replace(/[ăâîșşțţ]/g, (c) => DIACRITIC_FOLD[c] ?? c);
  return MONTH_NAMES[folded] ?? null;
}

/**
 * Parse a Romanian date ("30 noiembrie" / "Luni, 30 noiembrie 2026").
 *
 * @param text     the raw text
 * @param yearHint the year to assume when the text does not carry one
 */
export function parseRomanianDate(text: string, yearHint: number): string | null {
  const m = text.match(/(\d{1,2})\s+([a-zA-ZăâîșşțţĂÂÎȘȚ]+)/);
  if (!m) return null;
  const day = Number(m[1]);
  const month = monthNumber(m[2]);
  if (!month || day < 1 || day > 31) return null;

  // An explicit year in the text wins over the hint.
  const explicit = text.match(/\b(20\d{2})\b/);
  const year = explicit ? Number(explicit[1]) : yearHint;
  return `${year}${String(month).padStart(2, '0')}${String(day).padStart(2, '0')}`;
}

/** Format a Date as 'YYYYMMDD' using UTC fields (no local-time drift). */
export function yyyymmdd(date: Date): string {
  return `${date.getUTCFullYear()}${String(date.getUTCMonth() + 1).padStart(2, '0')}${String(date.getUTCDate()).padStart(2, '0')}`;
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

/** The day format the feed's timezone needs. */
const FEED_DAY_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: FEED_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * The feed's calendar day for an instant.
 *
 * The day is the operator's, not the build machine's: the feed's own agency
 * timezone is `Europe/Bucharest`, so a build that runs at 23:30 UTC is
 * already the next day for the operator and the feed has to start there.
 */
export function feedDay(instant: Date): string {
  const parts = FEED_DAY_FORMAT.formatToParts(instant);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}${part('month')}${part('day')}`;
}

/**
 * The feed's window of `days` days, starting at the feed day of `instant`.
 *
 * One function for both callers -- the validity range `calendar.txt` declares
 * and the window the ingest reads -- so the two cannot drift apart.
 */
export function feedWindow(instant: Date, days: number): { startDate: string; endDate: string } {
  const startDate = feedDay(instant);
  return { startDate, endDate: addDays(startDate, days) };
}

/**
 * The feed's calendar day for a Unix timestamp (seconds).
 *
 * A publication timestamp belongs to the day the operator published it on,
 * not to the UTC day: an article published at 00:30 local is that day in the
 * archive, not the previous one.
 */
export function epochToYyyymmdd(epochSeconds: number): string {
  return feedDay(new Date(epochSeconds * 1000));
}

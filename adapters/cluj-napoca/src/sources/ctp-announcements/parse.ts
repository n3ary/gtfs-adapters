// @ts-nocheck - full typing is a follow-up; this file was converted to .ts for tooling parity (tsc check, tsx run).
/**
 * Parser for CTP's "program special" announcements.
 *
 * CTP publishes the per-day timetable for a minivacanță as a plain HTML table
 * on its news pages:
 *
 *   | Data             | Intervalul orar | Program aplicat      |
 *   | Sâmbătă, 28 noiembrie | 05:30 – 23:00 | Program de sâmbătă |
 *   | Luni, 30 noiembrie    | 06:00 – 23:00 | Program de duminică |
 *
 * That table is the operator's authoritative statement of which timetable runs
 * on which date, so it is the primary source for the feed's `calendar_dates`
 * exceptions. This module is pure: HTML in, typed rows out. The network side
 * lives in `./client.ts`.
 */

import { MONTH_NAMES } from '../../assemble/derive/legalHolidays.ts';

/** Which of CTP's three timetables applies. */
export type ServiceProgram = 'LV' | 'S' | 'D';

export interface AnnouncementRow {
  /** 'YYYYMMDD' */
  date: string;
  /** The program CTP announced for that date. */
  program: ServiceProgram;
  /** Announced operating window, e.g. '06:00–23:00'. Kept for the build log. */
  window: string | null;
  /** Unparsed cells, for diagnostics. */
  raw: { date: string; window: string; program: string };
}

/** Strip tags, decode the handful of entities CTP emits, collapse whitespace. */
export function htmlToText(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&[a-z]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Every `<table>...</table>` block in the document. */
export function extractTables(html: string): string[] {
  return html.match(/<table[\s\S]*?<\/table>/gi) ?? [];
}

/** The `<h1>` title, as text. */
export function extractTitle(html: string): string {
  const m = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  return m ? htmlToText(m[1]) : '';
}

/**
 * All four-digit years mentioned in the title, in order.
 *
 * A single-year announcement ("... 28 noiembrie - 1 decembrie 2026") yields
 * one year. A range that crosses new year ("... 28 decembrie 2026 - 3 ianuarie
 * 2027") yields two, and the row months decide which applies.
 */
export function extractYears(html: string): number[] {
  const title = extractTitle(html);
  const source = title.length > 0 ? title : htmlToText(html).slice(0, 4000);
  const years = [...source.matchAll(/\b(20\d{2})\b/g)].map((m) => Number(m[1]));
  return [...new Set(years)];
}

/**
 * Parse a Romanian date cell ("Luni, 30 noiembrie" / "30 noiembrie 2026").
 *
 * @param text     the raw cell text
 * @param yearHint the year to assume when the cell does not carry one
 */
export function parseRomanianDate(text: string, yearHint: number): string | null {
  const m = text.match(/(\d{1,2})\s+([a-zA-Zăâîșşțţ]+)/);
  if (!m) return null;
  const day = Number(m[1]);
  const monthName = m[2].toLowerCase().replace(/[ăâîșşțţ]/g, (c) => {
    const map: Record<string, string> = { ă: 'a', â: 'a', î: 'i', ș: 's', ş: 's', ț: 't', ţ: 't' };
    return map[c] ?? c;
  });
  const month = MONTH_NAMES[monthName];
  if (!month || day < 1 || day > 31) return null;

  // An explicit year in the cell wins over the hint.
  const explicit = text.match(/\b(20\d{2})\b/);
  const year = explicit ? Number(explicit[1]) : yearHint;
  return `${year}${String(month).padStart(2, '0')}${String(day).padStart(2, '0')}`;
}

/**
 * Map an announced program to one of CTP's three timetables.
 *
 * CTP's wording:
 *   "Program de sâmbătă"                     -> S
 *   "Program de duminică"                    -> D
 *   "... aferent zilelor lucrătoare"         -> LV
 *   "Luni - Vineri"                          -> LV
 */
export function parseProgram(text: string): ServiceProgram | null {
  const t = text.toLowerCase();
  if (t.includes('sâmbătă') || t.includes('sambata') || t.includes('sâmbata')) return 'S';
  if (t.includes('duminică') || t.includes('duminica')) return 'D';
  if (
    t.includes('lucrătoare') ||
    t.includes('lucratoare') ||
    t.includes('luni - vineri') ||
    t.includes('luni-vineri') ||
    t.includes('luni – vineri')
  ) {
    return 'LV';
  }
  return null;
}

/**
 * Split a table into its header cells and its data rows.
 *
 * The header may live in a `<thead>` (CTP's tables do) or be the first
 * `<tr>` of the table (a table with no thead). Data rows come from the
 * `<tbody>` when there is one.
 */
export function parseTableRows(tableHtml: string): { header: string[]; rows: string[][] } {
  const cellsOf = (html: string) =>
    [...html.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => htmlToText(c[1]));
  const rowsOf = (html: string) =>
    [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) => cellsOf(r[1])).filter((cells) => cells.length > 0);

  const thead = tableHtml.match(/<thead[^>]*>([\s\S]*?)<\/thead>/i);
  const tbody = tableHtml.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);

  let header = thead ? cellsOf(thead[1]) : [];
  const rows = rowsOf(tbody ? tbody[1] : tableHtml);

  // No <thead>: the first row is the header.
  if (header.length === 0 && rows.length > 0) {
    header = rows.shift() ?? [];
  }
  return { header, rows };
}

/**
 * Parse one announcement page into per-date programs.
 *
 * Only tables whose header mentions a date column and a program column are
 * considered, so an announcement that carries an unrelated table (a fare
 * table, a stop list) contributes nothing.
 *
 * @param html      the announcement page
 * @param yearHint  fallback year when the title carries none
 */
export function parseProgramAnnouncement(html: string, yearHint: number): { rows: AnnouncementRow[]; year: number } {
  const years = extractYears(html);
  const year = years.length > 0 ? years[0] : yearHint;

  const rows: AnnouncementRow[] = [];
  for (const table of extractTables(html)) {
    const { header, rows: bodyRows } = parseTableRows(table);
    if (bodyRows.length === 0) continue;

    const dateCol = header.findIndex((c) => c.toLowerCase().includes('data'));
    const programCol = header.findIndex((c) => {
      const c2 = c.toLowerCase();
      return c2.includes('program') || c2.includes('sâmbătă') || c2.includes('duminică');
    });
    if (dateCol === -1 || programCol === -1) continue;

    for (const cells of bodyRows) {
      if (cells.length <= Math.max(dateCol, programCol)) continue;
      const dateText = cells[dateCol];
      const programText = cells[programCol];
      const program = parseProgram(programText);
      if (!program) continue;

      // Two years in the title -> the announcement crosses new year. Rows in
      // the first half of the year belong to the later year.
      let rowYear = year;
      if (years.length >= 2) {
        const [startYear, endYear] = [years[0], years[1]].sort((a, b) => a - b);
        const parsed = parseRomanianDate(dateText, startYear);
        const month = parsed ? Number(parsed.slice(4, 6)) : 1;
        rowYear = month <= 6 ? endYear : startYear;
      }

      const parsedDate = parseRomanianDate(dateText, rowYear);
      if (!parsedDate) continue;

      const windowCell = cells.find((c) => /\d{1,2}:\d{2}\s*[–\-—]\s*\d{1,2}:\d{2}/.test(c));

      rows.push({
        date: parsedDate,
        program,
        window: windowCell ?? null,
        raw: { date: dateText, window: windowCell ?? '', program: programText },
      });
    }
  }

  return { rows, year };
}

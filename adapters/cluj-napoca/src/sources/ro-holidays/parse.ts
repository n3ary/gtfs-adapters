// @ts-nocheck - full typing is a follow-up; this file was converted to .ts for tooling parity (tsc check, tsx run).
/**
 * Parser for the Government's yearly decision on the extra non-working days.
 *
 * Art. 139(4) of Codul Muncii lets the Government add days around the
 * holidays for the budgetary sector, by decision, until 15 January each year:
 *
 *   HOTĂRÂRE nr. 2 din 10 ianuarie 2025 privind stabilirea zilelor
 *   lucrătoare pentru care se acordă zile libere, ... pentru anul 2025
 *
 *   Articolul 1 (1) Pentru personalul din sistemul bugetar, ziua de
 *   2 mai 2025 se stabilește ca zi liberă.
 *
 * The days are the ones in the "se stabilesc ca zile libere" clause. The
 * recovery-workday deadlines ("până la data de 31 mai 2025") are in the same
 * article but are not days off, so the clause is what gets read.
 *
 * This module is pure: text in, dates out. The network side lives in
 * `./client.ts`.
 */

import { monthNumber } from '../../lib/dates.ts';
import { htmlToText } from '../../lib/html.ts';

/** A day in the decision, with the official name where the text gives one. */
export interface GovernmentHoliday {
  /** 'YYYYMMDD' */
  date: string;
  /** The name of the day, when the decision names it. */
  name: string | null;
}

/**
 * The year a decision covers, from its title.
 *
 * The title ends with "pentru anul NNNN" -- that is the year the decision is
 * about, which is not always the year it was published in (the 2025 decision
 * was published in January 2025, the 2024 one in December 2023).
 */
export function parseDecisionYear(text: string): number | null {
  const match = text.match(/pentru\s+anul\s+(\d{4})/i);
  return match ? Number(match[1]) : null;
}

/**
 * The days off granted by a decision.
 *
 * Reads the "se stabilesc ca zile libere" clause of Articolul 1 and pulls
 * every date out of it. The verb is spelled in the singular for one day
 * ("se stabilește") and in the plural for several ("se stabilesc"), and the
 * portal mixes the pre-1993 and post-1993 Romanian s-comma/t-comma forms, so
 * both are spelled out.
 */
export function parseGovernmentDecisionDates(text: string): GovernmentHoliday[] {
  const clause = text.match(
    /(?:ziua|zilele|zile)\s+de\s+(.{0,400}?)\s+se\s+stabil(?:esc|e[șş]te)\s+ca\s+zi(?:le)?\s+liber(?:e|ă)/i,
  );
  if (!clause) return [];

  const list = clause[1];
  // The year is written once, at the end of the list: "zilele de 23 ianuarie,
  // 2 iunie și 14 august 2023".
  const yearMatch = list.match(/(\d{4})\s*$/);
  if (!yearMatch) return [];
  const year = Number(yearMatch[1]);

  const out: GovernmentHoliday[] = [];
  const seen = new Set<string>();
  for (const match of list.matchAll(/(\d{1,2})\s+([a-zA-ZăâîșşțĂÂÎȘȚț]+)/g)) {
    const day = Number(match[1]);
    const month = monthNumber(match[2]);
    if (!month || day < 1 || day > 31) continue;
    const key = `${year}${String(month).padStart(2, '0')}${String(day).padStart(2, '0')}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ date: key, name: null });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * The document ids on a search result page.
 *
 * The portal renders each hit as a link to the act's detail page.
 */
export function parseDocumentIds(html: string): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const match of html.matchAll(/\/Public\/DetaliiDocument\/(\d+)"/g)) {
    const id = match[1];
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

// @ts-nocheck - full typing is a follow-up; this file was converted to .ts for tooling parity (tsc check, tsx run).
/**
 * The Government's yearly decisions on the extra non-working days.
 *
 * Source: the official legislative portal of the Ministry of Justice
 * (legislatie.just.ro / N-Lex). The decision for a year is published in the
 * Monitorul Oficial and is titled "... pentru anul NNNN"; it lists the days
 * the Government grants off around the holidays for the budgetary sector.
 *
 * Why fetch it rather than write it down: it changes every year, and there is
 * one per year -- a list of decisions in the repo would be a list that rots.
 *
 * The portal is a plain ASP.NET app: a POST for the search (with an
 * antiforgery token), then GET for the result pages. Both are used below.
 *
 * Best-effort by design: the statutory list (Codul Muncii art. 139) covers
 * the holidays themselves, so a failure here costs the bridge days, not the
 * build.
 */

import {
  type GovernmentHoliday,
  htmlToText,
  parseDecisionYear,
  parseGovernmentDecisionDates,
  parseSearchResults,
} from './parse.ts';

const PORTAL = 'https://legislatie.just.ro';
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

/** How many search-result pages to walk. The yearly decisions are a handful. */
const MAX_RESULT_PAGES = 4;
/** How many candidate documents to open before giving up. */
const MAX_CANDIDATES = 24;
/** How many times a request is tried before it is given up on. */
const MAX_ATTEMPTS = 3;
/** Per-request timeout. The portal answers in well under a second. */
const REQUEST_TIMEOUT_MS = 15_000;

/** What a year's decision granted off. */
export interface YearDecision {
  /** The days the decision granted off. */
  holidays: GovernmentHoliday[];
  /** The act the days came from, e.g. "HG 2/2025". Null when there is none. */
  decision: string | null;
}

/**
 * Fetch with retries.
 *
 * The portal drops connections now and then — a request that hangs or is
 * refused costs the build its bridge days otherwise — so each request is
 * tried a few times with a pause between the attempts.
 */
async function withRetry(fn: () => Promise<Response>): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      const res = await fn();
      // A server-side error is worth another try; a 404 is an answer.
      if (res.status < 500) return res;
      lastError = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastError = err;
    }
    if (attempt < MAX_ATTEMPTS) await new Promise((r) => setTimeout(r, 2000 * attempt));
  }
  throw lastError;
}

/** The antiforgery token the search form needs. */
async function searchToken(fetchImpl: typeof fetch): Promise<string> {
  const res = await withRetry(() =>
    fetchImpl(`${PORTAL}/`, {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }),
  );
  const html = await res.text();
  const token = html.match(/name="__RequestVerificationToken"[^>]*value="([^"]+)"/);
  if (!token) throw new Error('ro-holidays: no antiforgery token on the portal home page');
  return token[1];
}

/** The act's number and date, e.g. "HG 2/2025". */
function actLabel(text: string): string {
  const match = text.match(/HOTĂRÂRE\s+nr\.\s*([\d.]+)\s*din\s*([\d]{1,2}\s+\w+\s+[\d]{4})/i);
  if (!match) return 'hotărâre de guvern';
  const year = match[2].match(/(\d{4})\s*$/);
  return `HG ${match[1]}/${year ? year[1] : ''}`;
}

/**
 * The days the Government granted off, per year.
 *
 * One search covers every year asked for: the candidate acts are the same
 * for all of them, so the portal is walked once and each act is read until
 * every wanted year has been found.
 *
 * A year with no decision (the Government does not have to grant any, and
 * the decision for the coming year is only taken in January) comes back
 * empty — that is an answer, not a failure.
 */
export async function fetchGovernmentHolidays(
  years: number[],
  opts: { fetchImpl?: typeof fetch } = {},
): Promise<Map<number, YearDecision>> {
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  const wanted = new Set(years);
  const out = new Map<number, YearDecision>();
  for (const year of wanted) out.set(year, { holidays: [], decision: null });

  let candidates: string[];
  try {
    candidates = await searchCandidates(fetchImpl);
  } catch (err) {
    console.warn(`[ro-holidays] search failed: ${err.message || err}`);
    return out;
  }

  for (const id of candidates.slice(0, MAX_CANDIDATES)) {
    if (out.size === 0) break;
    // Every wanted year has been found.
    if ([...wanted].every((year) => out.get(year)?.decision !== null)) break;

    let text: string;
    try {
      text = await fetchAct(fetchImpl, id);
    } catch (err) {
      // A single act that cannot be read is skipped; the next one may be
      // the decision for the year being looked for.
      console.warn(`[ro-holidays] act ${id} failed: ${err.message || err}`);
      continue;
    }

    const year = parseDecisionYear(text);
    if (year === null || !wanted.has(year)) continue;
    const holidays = parseGovernmentDecisionDates(text);
    if (holidays.length === 0) continue;
    out.set(year, { holidays, decision: actLabel(text) });
  }

  return out;
}

/** The candidate acts for "zile libere" government decisions. */
async function searchCandidates(fetchImpl: typeof fetch): Promise<string[]> {
  const ids: string[] = [];
  const seen = new Set<string>();

  // The search is a POST; the result pages are a GET carrying the criteria.
  const body = new URLSearchParams();
  body.set('__RequestVerificationToken', await searchToken(fetchImpl));
  body.set('TitleText', 'zile libere');
  body.set('DocumentType', '2');
  const res = await withRetry(() =>
    fetchImpl(`${PORTAL}/`, {
      method: 'POST',
      headers: {
        'User-Agent': UA,
        'Content-Type': 'application/x-www-form-urlencoded',
        Referer: `${PORTAL}/`,
      },
      body: body.toString(),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }),
  );
  for (const hit of parseSearchResults(await res.text())) {
    if (!seen.has(hit.id)) {
      seen.add(hit.id);
      ids.push(hit.id);
    }
  }

  for (let page = 2; page <= MAX_RESULT_PAGES; page += 1) {
    const url = `${PORTAL}/Public/RezultateCautare?page=${page}&titlu=zile+libere&tipdoc=2`;
    const pageRes = await withRetry(() =>
      fetchImpl(url, {
        headers: { 'User-Agent': UA, Referer: `${PORTAL}/` },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      }),
    );
    const hits = parseSearchResults(await pageRes.text());
    const fresh = hits.filter((h) => !seen.has(h.id));
    if (fresh.length === 0) break;
    for (const hit of fresh) ids.push(hit.id);
  }

  return ids;
}

/** One act's text. */
async function fetchAct(fetchImpl: typeof fetch, id: string): Promise<string> {
  const url = `${PORTAL}/Public/DetaliiDocument/${id}?isFormaDeBaza=True&rep=True`;
  const res = await withRetry(() =>
    fetchImpl(url, {
      headers: { 'User-Agent': UA, Referer: `${PORTAL}/` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }),
  );
  if (!res.ok) throw new Error(`ro-holidays: act ${id} -> HTTP ${res.status}`);
  return htmlToText(await res.text());
}

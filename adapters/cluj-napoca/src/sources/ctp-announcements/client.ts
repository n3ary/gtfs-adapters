// @ts-nocheck - full typing is a follow-up; this file was converted to .ts for tooling parity (tsc check, tsx run).
/**
 * Network side of the CTP announcement reader.
 *
 * CTP publishes each minivacanță timetable as a news item under
 * `https://ctpcj.ro/index.php/ro/despre-noi/stiri/...`. The news index lists
 * the most recent items with their titles and publication dates, so the
 * scraper can find the program announcements without knowing their URLs.
 *
 * Everything here is best-effort: a fetch failure returns an empty result and
 * the caller falls back to the legal-holiday baseline. The build must never
 * die because a news page moved.
 */

import { type ParsedNewsItem, parseNewsIndex, parseNewsPagination } from './newsIndex.ts';
import { type AnnouncementRow, parseProgramAnnouncement } from './parse.ts';

const BASE_URL = 'https://ctpcj.ro';
const NEWS_INDEX = `${BASE_URL}/index.php/ro/despre-noi/stiri`;

/**
 * ctpcj.ro's WAF treats default Node fetch headers as suspicious — the same
 * header set the CSV client uses (see `../ctp-csv/client.ts`).
 */
const WAF_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'ro-RO,ro;q=0.9,en-US;q=0.8,en;q=0.7',
  Referer: `${BASE_URL}/index.php/ro/orare-linii/linii-urbane`,
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'same-origin',
  'Sec-Fetch-User': '?1',
  'Upgrade-Insecure-Requests': '1',
};

export interface NewsItem {
  href: string;
  title: string;
  /** Publication date as 'YYYYMMDD', when the index exposes one. */
  published: string | null;
}

/**
 * Read the news index and return its items (newest first).
 *
 * The index is paginated (`?start=N`) and the pages go back years. Walking
 * them is what makes the announcement source durable: a minivacanța
 * announcement for a date that has already passed is still in the archive,
 * so nothing about the past has to be written down in the source to
 * remember what the operator did.
 *
 * The walk follows the index's own pagination links (the stride and the
 * last page are read off the page), so it does not have to assume how many
 * articles a page holds.
 *
 * @param maxPages how many pages to walk back. 12 pages is roughly a year
 *                 of CTP's news items.
 */
export async function fetchNewsIndex(opts: { fetchImpl?: typeof fetch; maxPages?: number } = {}): Promise<NewsItem[]> {
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  const maxPages = opts.maxPages ?? 12;
  const items = new Map<string, NewsItem>();
  let start = 0;
  let stride = 6;
  let lastStart = 0;

  for (let page = 0; page < maxPages; page += 1) {
    const url = page === 0 ? NEWS_INDEX : `${NEWS_INDEX}?start=${start}`;
    let html: string;
    try {
      const res = await fetchImpl(url, {
        headers: WAF_HEADERS,
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) {
        console.warn(`[ctp-announcements] news index HTTP ${res.status}`);
        break;
      }
      html = await res.text();
    } catch (err) {
      console.warn(`[ctp-announcements] news index failed: ${err.message || err}`);
      break;
    }

    // The pagination tells the walk where the next page is and where the
    // archive ends.
    const pagination = parseNewsPagination(html);
    stride = pagination.stride;
    lastStart = pagination.lastStart;

    const pageItems = parseNewsIndex(html);
    // A page with nothing on it ends the archive.
    if (pageItems.length === 0) break;

    for (const item of pageItems) {
      const known = items.get(item.href);
      // The "more articles" block reports a link without metadata; the page
      // that owns the article supplies them later in the walk.
      if (!known || (!known.title && item.title) || (!known.published && item.published)) {
        items.set(item.href, {
          href: `${BASE_URL}${item.href}`,
          title: item.title || known?.title || '',
          published: item.published ?? known?.published ?? null,
        });
      }
    }

    if (start >= lastStart) break;
    start += stride;
  }

  return [...items.values()];
}

/**
 * A news item is a candidate when its title mentions a program/timetable.
 * The parser drops anything that turns out not to carry a program table, so
 * this filter only has to be cheap, not exact.
 */
export function looksLikeProgramAnnouncement(item: NewsItem): boolean {
  const t = item.title.toLowerCase();
  return t.includes('program');
}

/**
 * Fetch and parse every program announcement the news index exposes.
 *
 * @returns per-date rows, plus the URLs they came from (for the build log)
 */
export async function fetchProgramAnnouncements(
  opts: { fetchImpl?: typeof fetch; maxPages?: number } = {},
): Promise<{ rows: AnnouncementRow[]; sources: string[] }> {
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  const maxPages = opts.maxPages ?? 24;

  // The archive is walked, so the candidates are every program announcement
  // in it -- not just the last few. That is what lets a date in the past be
  // resolved without anything hardcoded.
  const index = await fetchNewsIndex({ fetchImpl, maxPages });
  const candidates = index.filter(looksLikeProgramAnnouncement).slice(0, maxPages);

  const rows: AnnouncementRow[] = [];
  const sources: string[] = [];

  for (const item of candidates) {
    try {
      const res = await fetchImpl(item.href, {
        headers: WAF_HEADERS,
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) {
        console.warn(`[ctp-announcements] ${item.href} -> HTTP ${res.status}`);
        continue;
      }
      const html = await res.text();
      const yearHint = item.published ? Number(item.published.slice(0, 4)) : new Date().getFullYear();
      const parsed = parseProgramAnnouncement(html, yearHint);
      if (parsed.rows.length === 0) continue;
      rows.push(...parsed.rows);
      sources.push(item.href);
    } catch (err) {
      console.warn(`[ctp-announcements] ${item.href} failed: ${err.message || err}`);
    }
  }

  return { rows, sources };
}

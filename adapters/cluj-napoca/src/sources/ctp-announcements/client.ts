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

import { type AnnouncementRow, htmlToText, parseProgramAnnouncement } from './parse.ts';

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

const MONTHS: Record<string, number> = {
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

/**
 * Parse a Romanian publication date ("Noiembrie 27 2026") as 'YYYYMMDD'.
 */
export function parsePublishedDate(text: string): string | null {
  const m = text.match(/([a-zA-Zăâîșşțţ]+)\s+(\d{1,2})\s+(20\d{2})/);
  if (!m) return null;
  const month = MONTHS[m[1].toLowerCase()];
  if (!month) return null;
  return `${m[3]}${String(month).padStart(2, '0')}${String(Number(m[2])).padStart(2, '0')}`;
}

/**
 * Read the news index and return its items (newest first).
 */
export async function fetchNewsIndex(opts: { fetchImpl?: typeof fetch } = {}): Promise<NewsItem[]> {
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  try {
    const res = await fetchImpl(NEWS_INDEX, {
      headers: WAF_HEADERS,
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      console.warn(`[ctp-announcements] news index HTTP ${res.status}`);
      return [];
    }
    const html = await res.text();

    const items: NewsItem[] = [];
    // Each entry: <a href="/index.php/ro/despre-noi/stiri/<slug>/<id>" title="...">Title</a>
    // followed a little later by the publication date.
    const pattern =
      /<a href="(\/index\.php\/ro\/despre-noi\/stiri\/[^"]+)"[^>]*title="([^"]*)"[\s\S]{0,600}?([A-Za-zăâîșşțţ]+\s+\d{1,2}\s+20\d{2})/gi;
    for (const m of html.matchAll(pattern)) {
      items.push({
        href: `${BASE_URL}${m[1]}`,
        title: htmlToText(m[2]),
        published: parsePublishedDate(m[3]),
      });
    }
    // Fall back to a link-only scan if the date-proximity pattern missed.
    if (items.length === 0) {
      for (const m of html.matchAll(/<a href="(\/index\.php\/ro\/despre-noi\/stiri\/[^"]+)"/gi)) {
        items.push({ href: `${BASE_URL}${m[1]}`, title: '', published: null });
      }
    }
    return items;
  } catch (err) {
    console.warn(`[ctp-announcements] news index failed: ${err.message || err}`);
    return [];
  }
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
  const maxPages = opts.maxPages ?? 6;

  const index = await fetchNewsIndex({ fetchImpl });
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

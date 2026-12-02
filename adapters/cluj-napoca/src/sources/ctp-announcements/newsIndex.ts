// @ts-nocheck - full typing is a follow-up; this file was converted to .ts for tooling parity (tsc check, tsx run).
/**
 * Parser for CTP's news index.
 *
 * The index (`/index.php/ro/despre-noi/stiri`) lists the newest articles as
 * `TzItem` blocks. Every block carries the article's metadata as attributes:
 *
 *   <div class="TzItem" data-date="1795764240"
 *        data-title="Programul mijloacelor de transport public ...">
 *     <h4 class="title"><a href="/index.php/ro/despre-noi/stiri/.../1832">
 *       Programul mijloacelor de transport public ...</a></h4>
 *     <small class="date" itemprop="dateCreated"> 27 Noi 2026</small>
 *
 * `data-date` is the publication timestamp (Unix seconds) and `data-title` the
 * headline -- neither the anchor nor the date text is needed, and the date
 * text is abbreviated ("27 Noi 2026"), so the timestamp is the only reliable
 * source for the publication date.
 *
 * A page also ends with a "Mai multe articole" block of plain links whose
 * articles are published elsewhere in the archive. Those links carry no
 * metadata here, so they are reported without a title and date and filled in
 * when the page that owns them is walked.
 *
 * The pagination is a `?start=N` offset, six articles per page. The links
 * themselves give the stride and the last page, so the walk does not have to
 * assume a page size.
 *
 * This module is pure: HTML in, typed items out. The network side lives in
 * `./client.ts`.
 */

import { PUBLICATION_TIME_ZONE } from './timeZone.ts';

/** One article of the news index. */
export interface ParsedNewsItem {
  /** Site-relative path of the article. */
  href: string;
  /** The headline, when the page exposes one. */
  title: string;
  /** Publication date as 'YYYYMMDD', when the page exposes one. */
  published: string | null;
}

/** The article link shape the index uses. */
const ARTICLE_HREF = /href="(\/index\.php\/ro\/despre-noi\/stiri\/[^"]+)"/;

/** The same shape, scanning every match on a page. */
const ARTICLE_HREF_ALL = /href="(\/index\.php\/ro\/despre-noi\/stiri\/[^"]+)"/g;

/** The metadata attributes of an article block. */
const ITEM_META = /data-date="(\d+)"[\s\S]{0,400}?data-title="([^"]*)"/;

/** The pagination links, e.g. `?start=6`, `?start=36`. */
const PAGE_START = /[?&]start=(\d+)/g;

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
};

/** Decode the HTML entities a headline can carry. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, entity: string) => {
    if (entity.startsWith('#')) {
      const hex = entity[1] === 'x' || entity[1] === 'X';
      const code = hex ? Number.parseInt(entity.slice(2), 16) : Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[entity.toLowerCase()] ?? whole;
  });
}

/**
 * A publication timestamp as 'YYYYMMDD'.
 *
 * The timestamp is Unix seconds; the calendar day it belongs to is the one
 * in the operator's timezone, not the one in UTC -- an article published at
 * 00:30 local is still that day, not the previous one.
 */
export function epochToYyyymmdd(epochSeconds: number): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: PUBLICATION_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(new Date(epochSeconds * 1000)).replace(/-/g, '');
}

/**
 * The articles of one index page.
 *
 * Articles are read from their `TzItem` blocks, which carry the title and
 * the publication timestamp. The trailing "Mai multe articole" block lists
 * links without metadata; those are reported with an empty title so the
 * caller can still reach them.
 */
export function parseNewsIndex(html: string): ParsedNewsItem[] {
  const items: ParsedNewsItem[] = [];
  const seen = new Set<string>();

  // Split the page into article blocks. A block runs from its opening
  // `TzItem` tag to the next one (or to the end of the page), so the
  // metadata of one article never leaks into the next.
  const starts: number[] = [];
  for (const match of html.matchAll(/<div class="TzItem[^"]*"/g)) {
    starts.push(match.index ?? 0);
  }

  for (let i = 0; i < starts.length; i += 1) {
    const block = html.slice(starts[i], i + 1 < starts.length ? starts[i + 1] : html.length);
    const href = block.match(ARTICLE_HREF);
    if (!href) continue;
    if (seen.has(href[1])) continue;
    seen.add(href[1]);

    const meta = block.match(ITEM_META);
    const published = meta ? epochToYyyymmdd(Number(meta[1])) : null;
    const title = meta ? decodeEntities(meta[2]).trim() : '';

    items.push({ href: href[1], title, published });
  }

  // The "Mai multe articole" block: links to articles published elsewhere
  // in the archive. No metadata here -- the owning page supplies it.
  const more = html.match(/<div class="TzItemsMore">([\s\S]*?)<\/ol>/);
  if (more) {
    for (const match of more[1].matchAll(ARTICLE_HREF_ALL)) {
      if (seen.has(match[1])) continue;
      seen.add(match[1]);
      items.push({ href: match[1], title: '', published: null });
    }
  }

  return items;
}

/**
 * The pagination of the index: how many articles a page holds and where the
 * archive ends.
 *
 * The page links carry the offsets themselves (`?start=6`, `?start=36`), so
 * the stride is the smallest gap between them and the last page the largest.
 */
export function parseNewsPagination(html: string): { stride: number; lastStart: number } {
  const offsets = [...html.matchAll(PAGE_START)].map((m) => Number(m[1]));
  const unique = [...new Set(offsets)].sort((a, b) => a - b);
  if (unique.length === 0) return { stride: 6, lastStart: 0 };

  const stride = unique.length > 1 ? unique[1] - unique[0] : unique[0];
  return { stride: stride > 0 ? stride : 6, lastStart: unique[unique.length - 1] };
}

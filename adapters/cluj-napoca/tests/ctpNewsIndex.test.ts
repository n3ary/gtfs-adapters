import { describe, expect, it } from 'vitest';

import {
  decodeEntities,
  epochToYyyymmdd,
  parseNewsIndex,
  parseNewsPagination,
} from '../src/sources/ctp-announcements/newsIndex.ts';

/**
 * Trimmed copy of CTP's real news-index markup.
 *
 * The index lists each article as a `TzItem` block carrying the metadata as
 * attributes — `data-date` (the publication timestamp) and `data-title` (the
 * headline) — with the article link and an abbreviated date text inside.
 */
const INDEX_HTML = `
<div class="TzBlog tzblog-wrap blogblog_masonry" itemscope itemtype="http://schema.org/Blog">
  <div id="BlogMasonry" class="TzBlogContent">
    <div class="TzItem  "
         data-date="1795764240"
         data-title="Programul mijloacelor de transport public în perioada 28 noiembrie -  1 decembrie 2026"
         data-hits="30731"
         itemprop="blogPost" itemscope itemtype="http://schema.org/BlogPosting">
      <div class="TzBlogInner">
        <div class="tzblog-default">
          <h4 class="title" itemprop="name">
          <a                    href="/index.php/ro/despre-noi/stiri/program-1decembrie-2026/1832" itemprop="url">
                    Programul mijloacelor de transport public în perioada 28 noiembrie -  1 decembrie 2026</a>
          </h4>
          <div class="tzinfomation">
            <small class="date" itemprop="dateCreated"> 27 Noi 2026</small>
          </div>
        </div>
      </div>
    </div>
    <div class="TzItem  "
         data-date="1794970020"
         data-title="Noua linie metropolitană M28"
         itemprop="blogPost" itemscope itemtype="http://schema.org/BlogPosting">
      <div class="TzBlogInner">
        <div class="tzblog-default">
          <h4 class="title" itemprop="name">
          <a href="/index.php/ro/despre-noi/stiri/linie-m28/1680" itemprop="url">Noua linie metropolitană M28</a>
          </h4>
        </div>
      </div>
    </div>
    <div class="TzItemsMore">
      <h3 class="TzItemsMoreTitle">Mai multe articole...</h3>
      <ol>
        <li>
          <a href="/index.php/ro/despre-noi/stiri/trasee-deviate-avarie/1602">
            Traseele liniilor 46B, 44 și 49 sunt deviate temporar</a>
        </li>
      </ol>
    </div>
    <div class="clearfix"></div>
  </div>
  <div class="pagination">
    <ul class="pagination-list">
      <li><a title="2" href="/index.php/ro/despre-noi/stiri?start=6" class="pagenav">2</a></li>
      <li><a title="3" href="/index.php/ro/despre-noi/stiri?start=12" class="pagenav">3</a></li>
      <li><a title="Sfârșit" href="/index.php/ro/despre-noi/stiri?start=36">Sfârșit</a></li>
    </ul>
  </div>
</div>
`;

describe('parseNewsIndex', () => {
  it('reads the title and the publication date of every article', () => {
    const items = parseNewsIndex(INDEX_HTML);
    expect(items).toHaveLength(3);
    expect(items[0]).toEqual({
      href: '/index.php/ro/despre-noi/stiri/program-1decembrie-2026/1832',
      title: 'Programul mijloacelor de transport public în perioada 28 noiembrie -  1 decembrie 2026',
      published: '20261127',
    });
    expect(items[1]).toEqual({
      href: '/index.php/ro/despre-noi/stiri/linie-m28/1680',
      title: 'Noua linie metropolitană M28',
      published: '20261118',
    });
  });

  it('reports the "more articles" links without metadata', () => {
    const items = parseNewsIndex(INDEX_HTML);
    const more = items[2];
    expect(more.href).toBe('/index.php/ro/despre-noi/stiri/trasee-deviate-avarie/1602');
    expect(more.title).toBe('');
    expect(more.published).toBeNull();
  });

  it('reads a page with no articles at all', () => {
    expect(parseNewsIndex('<div class="TzBlogContent"></div>')).toEqual([]);
  });

  it('does not leak one article’s metadata into the next', () => {
    const items = parseNewsIndex(INDEX_HTML);
    // The second article has no `small.date`, but it has its own timestamp.
    expect(items[1].published).toBe('20261118');
  });
});

describe('parseNewsPagination', () => {
  it('reads the stride and the last page off the page links', () => {
    expect(parseNewsPagination(INDEX_HTML)).toEqual({ stride: 6, lastStart: 36 });
  });

  it('falls back to the default stride when the page has no links', () => {
    expect(parseNewsPagination('<div></div>')).toEqual({ stride: 6, lastStart: 0 });
  });
});

describe('epochToYyyymmdd', () => {
  it('puts a timestamp on the day it belongs to in the operator’s timezone', () => {
    // 1795764240 = 2026-11-27 09:24 in Bucharest.
    expect(epochToYyyymmdd(1795764240)).toBe('20261127');
  });

  it('keeps a late-evening publication on its own day', () => {
    // 2026-11-27 23:30 Bucharest = 21:30 UTC — the same day either way.
    expect(epochToYyyymmdd(Math.floor(Date.parse('2026-11-27T21:30:00Z') / 1000))).toBe('20261127');
  });
});

describe('decodeEntities', () => {
  it('decodes the entities a headline can carry', () => {
    expect(decodeEntities('A &amp; B &quot;C&quot; &#39;D&#39;')).toBe('A & B "C" \'D\'');
  });

  it('leaves unknown entities alone', () => {
    expect(decodeEntities('a &bogus; b')).toBe('a &bogus; b');
  });
});

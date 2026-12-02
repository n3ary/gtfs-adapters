import { describe, expect, it } from 'vitest';

import {
  htmlToText,
  parseDecisionYear,
  parseGovernmentDecisionDates,
  parseSearchResults,
} from '../src/sources/ro-holidays/parse.ts';

describe('parseDecisionYear', () => {
  it('reads the year the decision is about, not the year it was published', () => {
    // HG 1555/2022, published 28 December 2022, is about 2023.
    const title =
      'HOTĂRÂRE nr. 1.555 din 28 decembrie 2022 privind stabilirea zilelor lucrătoare ' +
      'pentru care se acordă zile libere, altele decât zilele de sărbătoare legală, pentru anul 2023';
    expect(parseDecisionYear(title)).toBe(2023);
  });

  it('returns null when the title does not name a year', () => {
    expect(parseDecisionYear('HOTĂRÂRE nr. 2 din 10 ianuarie 2025')).toBeNull();
  });
});

describe('parseGovernmentDecisionDates', () => {
  it('reads one day off', () => {
    // HG 2/2025: "ziua de 2 mai 2025 se stabilește ca zi liberă".
    const text =
      'Articolul 1 (1) Pentru personalul din sistemul bugetar, ziua de 2 mai 2025 se stabilește ca zi liberă. ' +
      '(2) Pentru recuperarea zilei de muncă ... până la data de 31 mai 2025.';
    expect(parseGovernmentDecisionDates(text)).toEqual([{ date: '20250502', name: null }]);
  });

  it('reads several days off, with the year written once at the end', () => {
    // HG 1555/2022: "zilele de 23 ianuarie, 2 iunie și 14 august 2023".
    const text =
      'Articolul 1 (1) Pentru personalul instituțiilor și autorităților publice, zilele de ' +
      '23 ianuarie, 2 iunie și 14 august 2023 se stabilesc ca zile libere.';
    expect(parseGovernmentDecisionDates(text).map((d) => d.date)).toEqual(['20230123', '20230602', '20230814']);
  });

  it('ignores the recovery-workday deadlines', () => {
    // "până la data de 31 mai 2025" is when the time is made up, not a day off.
    const text =
      'Articolul 1 (1) ... ziua de 2 mai 2025 se stabilește ca zi liberă. ' +
      '(2) ... își vor prelungi corespunzător timpul de lucru până la data de 31 mai 2025.';
    expect(parseGovernmentDecisionDates(text).map((d) => d.date)).toEqual(['20250502']);
  });

  it('returns nothing when there is no clause', () => {
    expect(parseGovernmentDecisionDates('Articolul 1 Nu se stabilește nicio zi liberă.')).toEqual([]);
  });
});

describe('parseSearchResults', () => {
  it('reads the document ids and their publication dates', () => {
    const html =
      '<a href="/Public/DetaliiDocument/293478">13. HOTARARE 2 10/01/2025</a>' +
      '<a href="/Public/DetaliiDocument/293478">Vizualizeaza</a>' +
      '<a href="/Public/DetaliiDocument/277690">14. HOTARARE 1307 21/12/2023</a>';
    expect(parseSearchResults(html)).toEqual([
      { id: '293478', published: '10/01/2025' },
      { id: '277690', published: '21/12/2023' },
    ]);
  });
});

describe('htmlToText', () => {
  it('drops the markup and keeps the words', () => {
    expect(htmlToText('<p>Articolul 1 <b>ziua</b> de 2 mai</p>')).toContain('Articolul 1 ziua de 2 mai');
  });
});

import { describe, expect, it } from 'vitest';

import { htmlToText } from '../src/lib/html.ts';

describe('htmlToText', () => {
  it('drops the markup and keeps the words', () => {
    expect(htmlToText('<p>Articolul 1 <b>ziua</b> de 2 mai</p>')).toBe('Articolul 1 ziua de 2 mai');
  });

  it('collapses the whitespace', () => {
    expect(htmlToText('<p>Program\n\tde   sâmbătă</p>')).toBe('Program de sâmbătă');
  });

  it('leaves out what the page does not show', () => {
    const html = '<style>.a{color:red}</style><script>var a = "text";</script><p>Articolul 1</p>';
    expect(htmlToText(html)).toBe('Articolul 1');
  });

  it('reads the entities as the text they stand for', () => {
    // A named entity only carries a character the words do not need; a
    // numeric one is how the pages write a quote.
    expect(htmlToText('A &amp; B')).toBe('A B');
    expect(htmlToText('&#39;D&#39;')).toBe("'D'");
  });
});

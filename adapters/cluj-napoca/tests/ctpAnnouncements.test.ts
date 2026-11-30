import { describe, expect, it } from 'vitest';
import { parsePublishedDate } from '../src/sources/ctp-announcements/client.ts';
import {
  extractYears,
  htmlToText,
  parseProgram,
  parseProgramAnnouncement,
  parseRomanianDate,
} from '../src/sources/ctp-announcements/parse.ts';

/**
 * Trimmed copy of CTP's real announcement markup — the "Programul
 * mijloacelor de transport public în perioada 28 noiembrie - 1 decembrie 2026"
 * page (https://ctpcj.ro/index.php/ro/despre-noi/stiri/program-1decembrie-2026/1832).
 */
const ANNOUNCEMENT_HTML = `
<html><body>
<h1>Programul mijloacelor de transport public în perioada 28 noiembrie -  1 decembrie 2026 </h1>
<p>Compania de Transport Public Cluj-Napoca S.A. informează publicul călător că, în perioada
<b>28 noiembrie – 1 decembrie 2026</b>, transportul public în municipiul Cluj-Napoca și în zona
metropolitană Cluj va funcționa după următorul program:</p>
<table style="width: 100%; border-collapse: collapse; margin: 20px 0;">
<thead><tr style="background-color: #f2f2f2;">
<th style="border: 1px solid #cccccc; padding: 10px; text-align: left;">Data</th>
<th style="border: 1px solid #cccccc; padding: 10px; text-align: center;">Intervalul orar</th>
<th style="border: 1px solid #cccccc; padding: 10px; text-align: center;">Program aplicat</th>
</tr></thead>
<tbody>
<tr><td style="border: 1px solid #cccccc; padding: 10px;">Sâmbătă, 28 noiembrie</td>
    <td style="border: 1px solid #cccccc; padding: 10px; text-align: center;"><b>05:30 – 23:00</b></td>
    <td style="border: 1px solid #cccccc; padding: 10px; text-align: center;">Program de sâmbătă</td></tr>
<tr><td style="border: 1px solid #cccccc; padding: 10px;">Duminică, 29 noiembrie</td>
    <td style="border: 1px solid #cccccc; padding: 10px; text-align: center;"><b>06:00 – 23:00</b></td>
    <td style="border: 1px solid #cccccc; padding: 10px; text-align: center;">Program de duminică</td></tr>
<tr><td style="border: 1px solid #cccccc; padding: 10px;">Luni, 30 noiembrie</td>
    <td style="border: 1px solid #cccccc; padding: 10px; text-align: center;"><b>06:00 – 23:00</b></td>
    <td style="border: 1px solid #cccccc; padding: 10px; text-align: center;">Program de duminică</td></tr>
<tr><td style="border: 1px solid #cccccc; padding: 10px;">Marți, 1 decembrie</td>
    <td style="border: 1px solid #cccccc; padding: 10px; text-align: center;"><b>06:00 – 23:00</b></td>
    <td style="border: 1px solid #cccccc; padding: 10px; text-align: center;">Program de duminică</td></tr>
</tbody></table>
</body></html>
`;

describe('parseProgram', () => {
  it('maps CTP’s wording to a timetable', () => {
    expect(parseProgram('Program de sâmbătă')).toBe('S');
    expect(parseProgram('Program de duminică')).toBe('D');
    expect(parseProgram('conform programului de circulație aferent zilelor lucrătoare')).toBe('LV');
    expect(parseProgram('Program de circulație aferent zilelor lucrătoare')).toBe('LV');
    expect(parseProgram('nimic util')).toBeNull();
  });
});

describe('parseRomanianDate', () => {
  it('reads the day-and-month cells CTP publishes', () => {
    expect(parseRomanianDate('Luni, 30 noiembrie', 2026)).toBe('20261130');
    expect(parseRomanianDate('Marți, 1 decembrie', 2026)).toBe('20261201');
    expect(parseRomanianDate('Duminică, 29 noiembrie', 2026)).toBe('20261129');
  });

  it('prefers a year written in the cell', () => {
    expect(parseRomanianDate('Luni, 30 noiembrie 2027', 2026)).toBe('20271130');
  });

  it('rejects cells it cannot read', () => {
    expect(parseRomanianDate('Nu circulă.', 2026)).toBeNull();
  });
});

describe('parseProgramAnnouncement', () => {
  it('reads the per-date programmes out of the announcement table', () => {
    const { rows, year } = parseProgramAnnouncement(ANNOUNCEMENT_HTML, 2026);
    expect(year).toBe(2026);
    expect(rows.map((r) => [r.date, r.program])).toEqual([
      ['20261128', 'S'],
      ['20261129', 'D'],
      ['20261130', 'D'],
      ['20261201', 'D'],
    ]);
  });

  it('keeps the announced operating window for the build log', () => {
    const { rows } = parseProgramAnnouncement(ANNOUNCEMENT_HTML, 2026);
    expect(rows[0].window).toBe('05:30 – 23:00');
    expect(rows[3].window).toBe('06:00 – 23:00');
  });

  it('ignores pages without a programme table', () => {
    const { rows } = parseProgramAnnouncement(
      '<html><body><h1>Noua linie metropolitană M28</h1><p>Text.</p></body></html>',
      2026,
    );
    expect(rows).toEqual([]);
  });

  it('assigns both years when the announcement crosses new year', () => {
    const html = ANNOUNCEMENT_HTML.replace(
      '28 noiembrie – 1 decembrie 2026',
      '28 decembrie 2026 – 3 ianuarie 2027',
    ).replace('Sâmbătă, 28 noiembrie', 'Luni, 28 decembrie');
    const { rows } = parseProgramAnnouncement(html, 2026);
    expect(rows[0].date).toBe('20261228');
  });
});

describe('helpers', () => {
  it('collapses whitespace and strips tags', () => {
    expect(htmlToText('<b>Program de sâmbătă</b>')).toBe('Program de sâmbătă');
  });

  it('finds the years mentioned in the title', () => {
    expect(extractYears(ANNOUNCEMENT_HTML)).toEqual([2026]);
  });

  it('reads a Romanian publication date', () => {
    expect(parsePublishedDate('Noiembrie 27 2026')).toBe('20261127');
    expect(parsePublishedDate('nu e o data')).toBeNull();
  });
});

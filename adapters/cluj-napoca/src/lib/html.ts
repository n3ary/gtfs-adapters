// @ts-nocheck - full typing is a follow-up; this file was converted to .ts for tooling parity (tsc check, tsx run).
/**
 * HTML to plain text.
 *
 * The sources the adapter reads are pages of a site, and their text is what
 * the parsers work on: the announcement table, the act's articles. One
 * helper for all of them, so the two sources cannot read the same page
 * differently.
 */
export function htmlToText(html: string): string {
  return (
    html
      // A script's body is not text the page shows, and it can hold anything.
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
      .replace(/&[a-z]+;/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

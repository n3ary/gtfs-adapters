// @ts-nocheck - full typing is a follow-up; this file was converted to .ts for tooling parity (tsc check, tsx run).
/**
 * Romanian month names, for parsing the dates in the official sources.
 *
 * Its own module so both the derive layer and `sources/ro-holidays/` can use
 * it without depending on each other.
 */
export const MONTH_NAMES: Record<string, number> = {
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

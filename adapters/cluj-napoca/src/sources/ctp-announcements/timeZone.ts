// @ts-nocheck - full typing is a follow-up; this file was converted to .ts for tooling parity (tsc check, tsx run).
/**
 * The timezone CTP publishes in.
 *
 * The news index carries each article's publication time as a Unix
 * timestamp; the calendar day that timestamp belongs to is the one in
 * Romania's timezone, not the one in UTC. An article published at 00:30
 * local time is that day in the archive, not the previous one.
 */
export const PUBLICATION_TIME_ZONE = 'Europe/Bucharest';

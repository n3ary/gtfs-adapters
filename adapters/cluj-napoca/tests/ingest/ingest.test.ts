// @ts-nocheck - matching the rest of the cluj adapter package.
// Tests for the programmatic ingestBuild entry added with the
// single-publisher R2 architecture (gtfs-adapters#@).

import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Module-level state shared between the vi.mock factory below and
// the per-test override for the WAF fail-fast case. vi.hoisted runs
// before any imports (including the vi.mock factory), so the same
// object reference is visible from both sides.
const ctpMockState = vi.hoisted(() => ({
  // When set, fetchAllCsvSchedules throws this on the next call.
  // Reset to null at the start of every test that doesn't need it.
  throwOnNext: null as Error | null,
}));

// The two clients that reach the network on their own: CTP's news index
// and the legislative portal. The test exercises the orchestration, not the
// portals -- without these the build fetches both on every run, which is
// slow and fails whenever either site is down.
const portalMockState = vi.hoisted(() => ({
  askedYears: [] as number[],
}));

vi.mock('../../src/sources/ctp-announcements/client.ts', () => ({
  fetchProgramAnnouncements: async () => ({ rows: [], sources: [] }),
}));

vi.mock('../../src/sources/ro-holidays/client.ts', () => ({
  fetchGovernmentHolidays: async (years: number[]) => {
    portalMockState.askedYears = years;
    return new Map();
  },
}));

// Mock Tranzy + Transitous + CTP so the test exercises only the
// orchestration in src/ingest/index.ts. The mocks use the existing
// fixture data via the seed-builder helper, so the produced zip is
// real (just synthesized sources, not live upstream fetches).
//
// `lastTranzyOpts` is exposed so the defaults-applied test below can
// assert what the ingestBuild() function actually fed the constructor
// (catches the "did the default really apply" regression where someone
// removes the `?? DEFAULT_AGENCY_ID` fallback).
vi.mock('../../src/sources/tranzy/index.ts', () => {
  const state: { lastTranzyOpts: any } = { lastTranzyOpts: null };
  return {
    state,
    TranzyClient: class {
      constructor(opts: any) {
        state.lastTranzyOpts = opts;
      }
      async fetchAll() {
        return {
          routes: [],
          stops: [],
          trips: [],
          shapes: [],
          stop_times: [],
          warnings: [],
        };
      }
    },
  };
});

vi.mock('../../src/sources/transitous/index.ts', async (importOriginal) => {
  const mod = await importOriginal();
  const { buildFixtureSeedMemory } = await import('../fixtures/seed-builder');
  const { seedPatternsByRouteDir } = mod;
  return {
    ...mod,
    loadTransitousSeed: async () => {
      // Use the real builder for patterns so reconcile() sees the same
      // shape a live fetch produces.
      const seed = buildFixtureSeedMemory();
      return {
        ...seed,
        patternsByRouteDir: seedPatternsByRouteDir(seed),
      };
    },
  };
});

vi.mock('../../src/sources/ctp-csv/index.ts', async (importOriginal) => {
  const mod = await importOriginal();
  const { fixtures } = await import('../fixtures/index');
  const { parseCtpCsv } = mod;

  return {
    fetchAllCsvSchedules: async (routes, opts) => {
      // Per-test override hook - the WAF fail-fast test sets
      // ctpMockState.throwOnNext to a real WAF-shaped error before
      // calling ingestBuild, and the mock throws that here. Tests
      // that don't touch ctpMockState get the default happy-path
      // fixture load (the original mock behaviour).
      if (ctpMockState.throwOnNext) {
        const err = ctpMockState.throwOnNext;
        ctpMockState.throwOnNext = null;
        throw err;
      }
      const byRouteService = new Map();
      for (const [shortName, bySvc] of Object.entries(fixtures.csv || {})) {
        const m = new Map();
        for (const [svcId, body] of Object.entries(bySvc)) {
          m.set(svcId, parseCtpCsv(body));
        }
        byRouteService.set(shortName, m);
      }
      return { byRouteService, warnings: [] };
    },
    readCtpCsvFromDisk: () => '', // unused under mocked fetchAllCsvSchedules
    fetchCtpCsv: async () => '', // unused under mocked fetchAllCsvSchedules
    parseCtpCsv: mod.parseCtpCsv,
  };
});

import { ingestBuild } from '../../src/ingest/index.ts';

const WORK = join(tmpdir(), `cluj-ingest-${Date.now()}`);

beforeAll(() => mkdirSync(WORK, { recursive: true }));
afterAll(() => rmSync(WORK, { recursive: true, force: true }));

describe('ingestBuild', () => {
  it('throws when secrets.TRANZY_API_KEY is missing', async () => {
    await expect(
      ingestBuild({
        outputDir: join(WORK, 'no-key'),
        secrets: { TRANZY_API_KEY: '' },
      }),
    ).rejects.toThrow(/TRANZY_API_KEY is required/);
  });

  it('runs end-to-end with mocked sources, returning a Buffer containing a real gtfs.zip', async () => {
    const outDir = join(WORK, 'happy');
    const result = await ingestBuild({
      outputDir: outDir,
      outputName: 'fixture.gtfs.zip',
      secrets: { TRANZY_API_KEY: 'fake' },
      ctp: { serviceKeys: ['lv', 's', 'd'] },
      calendarDays: 30,
      buildDate: new Date('2026-06-29T12:00:00Z'),
    });

    expect(result.sizeBytes).toBeGreaterThan(0);
    expect(result.zipPath).toBe(join(outDir, 'fixture.gtfs.zip'));
    expect(existsSync(result.zipPath)).toBe(true);

    // The returned Buffer must match the on-disk file (same sha256).
    const fs = readFileSync(result.zipPath);
    expect(fs.equals(result.zip)).toBe(true);

    // PK signature check - verify zip magic bytes.
    expect(result.zip[0]).toBe(0x50); // 'P'
    expect(result.zip[1]).toBe(0x4b); // 'K'
  });

  it('applies adapter-level defaults when agencyId/serviceKeys/rateLimitMs are omitted', async () => {
    // The mock TranzyClient exposes the opts the ingestBuild()
    // function actually fed it. Defaults must flow through - if a
    // future refactor drops the `DEFAULT_AGENCY_ID` constant,
    // lastTranzyOpts.agencyId will be undefined and this test fails.
    const { state } = await import('../../src/sources/tranzy/index.ts');
    state.lastTranzyOpts = null;

    const outDir = join(WORK, 'defaults');
    const result = await ingestBuild({
      outputDir: outDir,
      secrets: { TRANZY_API_KEY: 'fake' },
      // Note: no ctp block, no transitous block, no calendarDays, no buildDate.
    });

    expect(result.sizeBytes).toBeGreaterThan(0);
    expect(state.lastTranzyOpts).not.toBeNull();
    expect(state.lastTranzyOpts.agencyId).toBe('2'); // DEFAULT_AGENCY_ID
    expect(state.lastTranzyOpts.rateLimitMs).toBe(500); // TranzyClient default
    expect(state.lastTranzyOpts.apiKey).toBe('fake');
  });

  it('asks the legislative portal for the years its window spans', async () => {
    // The yearly decision is what adds the bridge days around the
    // holidays, so the ingest has to reach the portal -- and it has to ask
    // for every year the window touches, not just the first one.
    portalMockState.askedYears = [];
    await ingestBuild({
      outputDir: join(WORK, 'portal'),
      secrets: { TRANZY_API_KEY: 'fake' },
      calendarDays: 30,
      buildDate: new Date('2026-12-20T12:00:00Z'),
    });
    expect(portalMockState.askedYears).toEqual([2026, 2027]);
  });

  it('propagates WAF fail-fast from fetchAllCsvSchedules', async () => {
    // 12:49 UTC 2026-07-05 incident: CTP's WAF served captcha HTML
    // for every CSV fetch and the build silently shipped a feed with
    // 6% of its trips. fetchAllCsvSchedules now throws when ANY WAF
    // response is detected; ingestBuild must propagate the throw so
    // the orchestrator's STRICT=true handling fails the daily cron
    // loudly instead of publishing degraded data.
    ctpMockState.throwOnNext = new Error(
      'CTP CSV scrape aborted: 6 of 6 (100%) fetch(es) returned a non-CSV body ' +
        '(WAF / captcha / maintenance page). Scraped 0 routes successfully before aborting. ' +
        'Re-run the daily cron when CTP responds cleanly - do NOT loosen the WAF ' +
        "detection (CTP's WAF rotates fingerprints; the right fix is upstream).",
    );

    await expect(
      ingestBuild({
        outputDir: join(WORK, 'waf-fail-fast'),
        secrets: { TRANZY_API_KEY: 'fake' },
        ctp: { serviceKeys: ['lv', 's'] },
      }),
    ).rejects.toThrow(/CTP CSV scrape aborted.*WAF.*captcha.*maintenance/);
  });
});

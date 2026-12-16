// @ts-nocheck - full typing is a follow-up; this file was converted to .ts for tooling parity (tsc check, tsx run).

import { describe, expect, it } from 'vitest';

import { csvColumnsSwapped } from '../src/assemble/emit/trips.ts';
import { reconcile } from '../src/assemble/index.ts';
import { parseCtpCsv } from '../src/sources/ctp-csv/index.ts';
import { fixtures } from './fixtures/index.ts';
import { buildFixtureSeedMemory } from './fixtures/seed-builder.ts';

function buildCsvByRouteService() {
  // @ts-nocheck - full typing is a follow-up; this file was converted to .ts for tooling parity (tsc check, tsx run).
  /** @type {Map<string, Map<string, any>>} */
  const out = new Map();
  for (const [shortName, bySvc] of Object.entries(fixtures.csv)) {
    const m = new Map();
    for (const [svcId, body] of Object.entries(bySvc)) {
      // Use the real parser so the structure matches what production produces
      // (incl. the frequencyAnnotations field).
      const parsed = parseCtpCsv(body);
      m.set(svcId, parsed);
    }
    out.set(shortName, m);
  }
  return out;
}

describe('reconcile', () => {
  const seed = buildFixtureSeedMemory();
  const csv = {
    byRouteService: buildCsvByRouteService(),
    warnings: [],
  };

  it('emits all required GTFS files', async () => {
    const { files } = await reconcile({ seed, tranzy: null, csv, options: { buildDate: new Date('2026-06-29') } });
    expect(files['agency.txt']).toBeTruthy();
    expect(files['routes.txt']).toBeTruthy();
    expect(files['stops.txt']).toBeTruthy();
    expect(files['trips.txt']).toBeTruthy();
    expect(files['stop_times.txt']).toBeTruthy();
    expect(files['calendar.txt']).toBeTruthy();
    expect(files['feed_info.txt']).toBeTruthy();
  });

  it('emits agency.txt without trailing-blank rows (orchestrator CHECK + FK invariants)', async () => {
    // Regression for the daily-cron bug PR #84 surfaced: the seed
    // CSV ends with a trailing `\n`, so `seed.agencyTxt.split('\n')`
    // yielded an empty string as the last element. The pre-fix
    // ensureAgencyTimezone() processed that empty line by padding
    // it up to `header.length` columns and overwriting the timezone
    // column — producing a row like `,,,Europe/Bucharest,,,`. That
    // row had empty agency_id (PK violation) and empty agency_name
    // (NOT NULL violation) under the new spec DDL constraints. Before
    // the constraints, INSERT OR IGNORE silently dropped it.
    const { files } = await reconcile({ seed, tranzy: null, csv, options: { buildDate: new Date('2026-06-29') } });
    const lines = files['agency.txt']!.split('\n').filter((l) => l.trim().length > 0);
    // 1 header + ≥1 data row, NO empty trailing row.
    expect(lines.length).toBeGreaterThanOrEqual(2);
    // Every data row must have a non-empty agency_name (column 1).
    for (const line of lines.slice(1)) {
      const cols = line.split(',');
      expect(cols[1], `row has empty agency_name: ${JSON.stringify(line)}`).toBeTruthy();
      expect(cols[1].length).toBeGreaterThan(0);
    }
  });

  it('route 22 from Tranzy (orange, neary-gtfs#14) is included with its Tranzy color', async () => {
    // Non-black Tranzy colors are passed through unchanged; only black /
    // missing values get substituted with the per-type modal color.
    const { files } = await reconcile({
      seed,
      tranzy: fixtures.tranzy,
      csv,
      options: { buildDate: new Date('2026-06-29') },
    });
    const routesLines = files['routes.txt'].split('\n');
    const r22 = routesLines.find((l) => l.startsWith('22,'));
    expect(r22).toBeTruthy();
    expect(r22).toMatch(/EF8732/);
  });

  it('M26 direction=1 is resolvable via Tranzy fallback (fixes #15)', async () => {
    const { warnings } = await reconcile({
      seed,
      tranzy: fixtures.tranzy,
      csv,
      options: { buildDate: new Date('2026-06-29') },
    });
    // We should NOT have a warning about M26 dir=1 having no pattern.
    const has = warnings.some(
      (w) => w.message.includes('M26') && w.message.includes('dir=1') && w.message.includes('No pattern'),
    );
    expect(has).toBe(false);
  });

  it('generates trip_ids in ${route}_${dir}_${serviceId}_${seq}_${HHMM} format', async () => {
    const { files } = await reconcile({ seed, tranzy: null, csv, options: { buildDate: new Date('2026-06-29') } });
    const tripLines = files['trips.txt'].split('\n').slice(1).filter(Boolean);
    expect(tripLines.length).toBeGreaterThan(0);
    // 5-part format: <route>_<dir>_<serviceId>_<seq>_<HHMM>.
    // The seq is a per-departures index (0, 1, 2, ...) - see
    // makeTripId's JSDoc for the CTP-CSV-duplicate-time case.
    // Frequency anchors use `_FREQ_` in place of the seq slot;
    // they don't need a seq because the HHMM is a window-start and
    // windows are unique per direction.
    const tripIdRe = /^[A-Za-z0-9]+_[01]_(LV|S|D|LD)(?:_FREQ|_\d+)_\d{4}$/;
    for (const line of tripLines) {
      const cols = line.split(',');
      // trips.txt is now spec-driven: trip_id is the first column
      // (canonical GTFS order). The old hand-rolled writer emitted
      // `route_id, service_id, trip_id, ...` which was non-canonical
      // and made this assertion silently wrong — the spec-driven
      // serializer fixed that drift surface for free.
      const tripId = cols[0];
      // Format options:
      //   <route>_<dir>_<serviceId>_<seq>_<HHMM>          (regular trip)
      //   <route>_<dir>_<serviceId>_FREQ_<seq>_<HHMM>     (frequency anchor)
      // route may contain letters (M26, 25N). HHMM is the tail
      // (4 digits, no colon) — required for neary's parseLiveStartMin
      // fallback. We do NOT claim parity with the live RT feed's IDs;
      // the reconciler matches by (route, direction, time).
      expect(tripId).toMatch(tripIdRe);
      // Sanity: trip_id ends in 4 digits (HHMM tail).
      expect(tripId).toMatch(/_\d{4}$/);
    }
  });

  it('stop_times arrivals are monotonically non-decreasing within each trip', async () => {
    const { files } = await reconcile({ seed, tranzy: null, csv, options: { buildDate: new Date('2026-06-29') } });
    const lines = files['stop_times.txt'].split('\n').slice(1).filter(Boolean);
    /** @type {Map<string, number[]>} */
    const byTrip = new Map();
    for (const line of lines) {
      const cols = line.split(',');
      const tripId = cols[0];
      const arrSec = hhmmssToSeconds(cols[1]);
      if (!byTrip.has(tripId)) byTrip.set(tripId, []);
      byTrip.get(tripId).push(arrSec);
    }
    for (const arr of byTrip.values()) {
      for (let i = 1; i < arr.length; i++) {
        expect(arr[i]).toBeGreaterThanOrEqual(arr[i - 1]);
      }
    }
  });

  it('stop_times preserves stop_sequence from the upstream pattern (seed or Tranzy)', async () => {
    // Seed fixture has sequences 0, 1, 2 for route 35 dir=0 trips
    // (stops A, B, C). The reconciler must inherit those numbers,
    // not re-number with a fresh sequential index — re-numbering would
    // discard any non-contiguous numbering the operator uses.
    const { files } = await reconcile({ seed, tranzy: null, csv, options: { buildDate: new Date('2026-06-29') } });
    const lines = files['stop_times.txt'].split('\n').slice(1).filter(Boolean);
    /** @type {Map<string, Array<{stopId: string, sequence: number}>>} */
    const byTrip = new Map();
    for (const line of lines) {
      const cols = line.split(',');
      const tripId = cols[0];
      const seq = Number(cols[4]);
      const stopId = cols[3];
      if (!byTrip.has(tripId)) byTrip.set(tripId, []);
      byTrip.get(tripId).push({ stopId, sequence: seq });
    }
    // For trip 35_0_LV_0_0600 (35 dir=0 LV service at 06:00, seq=0),
    // the stops are A, B, C with sequences 0, 1, 2 from the seed.
    const trip0600 = byTrip.get('35_0_LV_0_0600');
    expect(trip0600).toBeDefined();
    const seqByStop = Object.fromEntries(trip0600.map((s) => [s.stopId, s.sequence]));
    expect(seqByStop.A).toBe(0);
    expect(seqByStop.B).toBe(1);
    expect(seqByStop.C).toBe(2);
  });

  it('calendar.txt has LV, S, D entries (services we actually scraped)', async () => {
    const { files } = await reconcile({ seed, tranzy: null, csv, options: { buildDate: new Date('2026-06-29') } });
    expect(files['calendar.txt']).toMatch(/^LV,/m);
    expect(files['calendar.txt']).toMatch(/^S,/m);
    expect(files['calendar.txt']).toMatch(/^D,/m);
  });

  it('gives a day the Government granted off the Sunday timetable', async () => {
    // The bridge days come from the yearly decision, which is fetched from
    // the legislative portal at ingest time. Without them the feed says the
    // weekday timetable runs on a day off and riders wait for buses that do
    // not exist.
    const { files } = await reconcile({
      seed,
      tranzy: null,
      csv,
      governmentDecisions: new Map([[2026, [{ date: '20260605', name: 'Ziua Copilului', source: 'HG 1.555/2022' }]]]),
      options: { buildDate: new Date('2026-05-25'), calendarDays: 30 },
    });
    const lines = files['calendar_dates.txt']!.split('\n');
    expect(lines).toContain('LV,20260605,2'); // the Friday timetable does not run
    expect(lines).toContain('D,20260605,1'); // the Sunday one does
  });

  it('drops phantom routes (Tranzy catalog entry but no trips anywhere) with a WARN', async () => {
    // Synthetic Tranzy response that lists route 999 ("Phantom") in /routes
    // but provides no /trips or /stop_times for it — mirrors the live
    // behavior observed for route_id=117 (short_name="2") and
    // route_id=73 (short_name="M35") where Tranzy catalogs the route but
    // carries no trip data. The phantom-route filter in
    // `src/assemble/index.js` should drop these with a WARN.
    const phantomTranzy = {
      routes: [
        { route_id: '999', agency_id: 2, route_short_name: 'Phantom', route_long_name: 'Phantom Route', route_type: 3 },
      ],
      stops: [],
      trips: [],
      stop_times: [],
      shapes: [],
      calendar: [],
    };
    const { files, warnings } = await reconcile({
      seed,
      tranzy: phantomTranzy,
      csv,
      options: { buildDate: new Date('2026-06-29') },
    });
    const routesLines = files['routes.txt'].split('\n').slice(1).filter(Boolean);
    expect(routesLines.find((l) => l.startsWith('999,'))).toBeUndefined();
    const phantomWarn = warnings.find((w) => w.message.includes('phantom route'));
    expect(phantomWarn).toBeDefined();
    expect(phantomWarn.severity).toBe('warn');
    expect(phantomWarn.message).toContain('Phantom');
    expect(phantomWarn.message).toContain('route_id=999');
  });

  it('keeps routes that have ONLY Tranzy fallback trips (no CSV)', async () => {
    // Mirror real Tranzy-fallback behavior: a route with no CSV coverage
    // but with /trips + /stop_times in Tranzy data should still produce
    // _NTxxx synthetic trip rows and survive the phantom filter.
    const fallbackTranzy = {
      routes: [
        { route_id: '888', agency_id: 2, route_short_name: 'M99', route_long_name: 'M99 Metroline', route_type: 3 },
      ],
      stops: [],
      trips: [{ trip_id: 'tranzy-M99-fwd', route_id: '888', direction_id: 0, trip_headsign: 'M99' }],
      stop_times: [
        { trip_id: 'tranzy-M99-fwd', stop_id: 'A', stop_sequence: 0 },
        { trip_id: 'tranzy-M99-fwd', stop_id: 'B', stop_sequence: 1 },
      ],
      shapes: [],
      calendar: [],
    };
    const { files, warnings } = await reconcile({
      seed,
      tranzy: fallbackTranzy,
      csv,
      options: { buildDate: new Date('2026-06-29') },
    });
    const routesLines = files['routes.txt'].split('\n').slice(1).filter(Boolean);
    expect(routesLines.find((l) => l.startsWith('888,'))).toBeDefined();
    const phantomWarn = warnings.find((w) => w.message.includes('phantom route'));
    expect(phantomWarn).toBeUndefined();
    // And the Tranzy fallback warning should be present.
    expect(warnings.some((w) => w.message.includes('Tranzy /trips fallback'))).toBe(true);
  });

  it('emits networks.txt + route_networks.txt with the 2-network split (gtfs-adapters#26)', async () => {
    // Synthesize a Tranzy response with one route per tag so we can pin
    // the file shape end-to-end without depending on the live catalog.
    //
    // Per gtfs-adapters#26: networks.txt has exactly 2 networks
    // (`school` Transport Elevi, `normal` Normal). Every route is in
    // one of them. route_networks.txt has one row per route (1:1 by
    // route_id per the public GTFS spec). The service-class tag
    // membership (festival / night / metroline / etc.) lives in
    // route_desc as the comma-joined label list.
    const tranzy = {
      routes: [
        { route_id: '93', route_short_name: 'TE1', route_long_name: 'Transport Elevi Manastur', route_type: 3 },
        { route_id: '145', route_short_name: 'M76A', route_long_name: 'TE2 Floresti str. Somesului', route_type: 3 },
        {
          route_id: '68',
          route_short_name: 'M26U',
          route_long_name: 'Uzinei Electrice - Floresti / Cetate (untold)',
          route_type: 3,
        },
        { route_id: '15', route_short_name: '25N', route_long_name: 'Str. Bucium - Str. Unirii', route_type: 11 },
        { route_id: '205', route_short_name: 'CS', route_long_name: 'CURSA SPECIALA', route_type: 3 },
        // Regular urban: tag-less, lives in the `normal` network.
        { route_id: '1', route_short_name: '1', route_long_name: 'Str. Bucium - P-ta 1 Mai', route_type: 3 },
      ],
      stops: [],
      trips: [
        { trip_id: 't-93', route_id: '93', direction_id: 0, trip_headsign: '' },
        { trip_id: 't-145', route_id: '145', direction_id: 0, trip_headsign: '' },
        { trip_id: 't-68', route_id: '68', direction_id: 0, trip_headsign: '' },
        { trip_id: 't-15', route_id: '15', direction_id: 0, trip_headsign: '' },
        { trip_id: 't-205', route_id: '205', direction_id: 0, trip_headsign: '' },
        { trip_id: 't-1', route_id: '1', direction_id: 0, trip_headsign: '' },
      ],
      stop_times: [
        { trip_id: 't-93', stop_id: 'A', stop_sequence: 0 },
        { trip_id: 't-145', stop_id: 'A', stop_sequence: 0 },
        { trip_id: 't-68', stop_id: 'A', stop_sequence: 0 },
        { trip_id: 't-15', stop_id: 'A', stop_sequence: 0 },
        { trip_id: 't-205', stop_id: 'A', stop_sequence: 0 },
        { trip_id: 't-1', stop_id: 'A', stop_sequence: 0 },
      ],
      shapes: [],
      calendar: [],
    };
    const { files } = await reconcile({
      seed: buildFixtureSeedMemory(),
      tranzy,
      csv,
      options: { buildDate: new Date('2026-06-29') },
    });

    // networks.txt — exactly 2 networks: school (TE*) and normal
    // (everything else). Declared in `getAllNetworks` order:
    // school first, then normal.
    //
    // Service-class tags (special, festival, night, airport,
    // metroline) are NOT networks anymore — they live in route_desc
    // as the comma-joined label list. The previous design emitted
    // one network per used tag, which violated the public spec's
    // 1:1 rule (issue #4). The new design is the resolution:
    // networks.txt = 2 rows, period.
    expect(files['networks.txt']).toBe('network_id,network_name\n' + 'normal,Normal\n' + 'school,Transport Elevi\n');

    // route_networks.txt -- one row per route, 1:1 by route_id.
    // Sorted by (network_id, route_id) for diff-stability.
    // - TE1 (route 93) and M76A (route 145) are in the school
    //   network (broad match: TE* short_name OR TE* long_name).
    // - Everything else (including M26 from the seed) is normal.
    // - route 40 (short_name=42) is also normal -- its short_name
    //   is "42" (numeric, no tag pattern), so the classifier
    //   treats it as a vanilla urban bus. The `route_id` and
    //   `route_short_name` are SEPARATE GTFS fields; the fixture
    //   exercises the realistic cluj case where they differ.
    const rnLines = files['route_networks.txt'].trim().split('\n');
    expect(rnLines[0]).toBe('network_id,route_id');
    expect(rnLines.length).toBe(10); // header + 9 data rows
    expect(rnLines).toContain('school,93');
    // M76A long_name starts with "TE2 Floresti" -> school network
    // (broad match: TE* in long_name).
    expect(rnLines).toContain('school,145');
    expect(rnLines).toContain('normal,1');
    expect(rnLines).toContain('normal,15');
    expect(rnLines).toContain('normal,40');
    expect(rnLines).toContain('normal,68');
    expect(rnLines).toContain('normal,205');
    expect(rnLines).toContain('normal,35');
    expect(rnLines).toContain('normal,M26');
    // Regression: 1:many emissions are gone. There must be NO row
    // for `metroline` (or any other tag id) -- only `school` and
    // `normal`.
    for (const line of rnLines.slice(1)) {
      const [networkId] = line.split(',');
      expect(['school', 'normal']).toContain(networkId);
    }

    // routes.txt -- route_desc carries tag labels (comma-joined) for
    // tagged routes, with parenthetical / cleaned desc via " | " when
    // applicable. School is a NETWORK, not a tag, so a school-route
    // with no tag gets the empty-desc fallback ("Transport Elevi")
    // -- the school designation is still surfaced in route_desc.
    const routesTxt = files['routes.txt'];
    const r93row = routesTxt.split('\n').find((l) => l.startsWith('93,'));
    // TE1: school network, no tag, no useful desc. Empty-desc
    // fallback fires -> route_desc = "Transport Elevi".
    expect(r93row).toMatch(/,Manastur,Transport Elevi,/);

    const r145row = routesTxt.split('\n').find((l) => l.startsWith('145,'));
    // M76A: "TE2 Floresti " stripped from long_name -> "str. Somesului".
    // Network = school (broad match: TE* in long_name). Tag = metroline.
    // route_desc is the metroline tag only ("Metropolitan") -- the
    // school label is in route_networks.txt + (via the empty-desc
    // fallback that doesn't apply here because route_desc is
    // non-empty).
    expect(r145row).toMatch(/,str\. Somesului,Metropolitan,/);

    const r68row = routesTxt.split('\n').find((l) => l.startsWith('68,'));
    // Trailing "(untold)" stripped from long_name. M26U is also
    // metroline (M* prefix) -> route_desc carries both tag labels.
    // CSV writer quotes the field because it contains a comma.
    // With the reordered TAGS (everyday-first: metroline=1
    // before festival=3), the comma-join in route_desc puts
    // Metropolitan before Untold for 1:many routes.
    expect(r68row).toMatch(/,Uzinei Electrice - Floresti \/ Cetate,"Metropolitan, Untold",/);

    const r15row = routesTxt.split('\n').find((l) => l.startsWith('15,'));
    // 25N: night tag. route_desc = "Noapte" (single tag).
    expect(r15row).toMatch(/,Str\. Bucium - Str\. Unirii,Noapte,/);

    const r205row = routesTxt.split('\n').find((l) => l.startsWith('205,'));
    // CS: special tag. route_desc = "Cursa Speciala" (single tag).
    // CS long_name cleared to '' (CS rule); the un-tagged branch
    // would try the stops fallback but the CS fixture has only
    // stop A (single-stop trip), so long_name stays empty.
    expect(r205row).toMatch(/,CS,,Cursa Speciala,/);

    // Regular urban: empty route_desc ("Normal" omitted from the
    // empty-desc fallback). The field after the destination string
    // is route_desc -- index 4 (0=route_id, 1=agency_id,
    // 2=route_short_name, 3=route_long_name, 4=route_desc).
    const r1row = routesTxt.split('\n').find((l) => l.startsWith('1,'));
    expect(r1row.split(',')[4]).toBe('');

    // Seed routes: M26 is metroline-only tag, 35 is un-tagged.
    // (M26's long_name was reversed to "Selimbar - Gara" by the
    // route desc/headsign processing -- the seed's published
    // direction-1 headsign is "Piata Garii" but the route_long_name
    // swap shows the canonical "Selimbar - Gara".)
    const rM26row = routesTxt.split('\n').find((l) => l.startsWith('M26,'));
    // M26: metroline tag. route_desc = "Metropolitan" (single tag).
    expect(rM26row).toMatch(/,Selimbar - Gara,Metropolitan,/);
    const r35row = routesTxt.split('\n').find((l) => l.startsWith('35,'));
    // 35: un-tagged regular urban, route_desc empty (Normal omitted).
    expect(r35row).toMatch(/,Piata Garii - Cart\. Zorilor,,/);
  });

  it('derives route_long_name from stop_times when cleanup leaves it empty', async () => {
    // Synthesize a route whose Tranzy long_name is just an annotation
    // (no start/end). After cleanup → empty. The orchestrator should
    // fall back to "<first stop> - <last stop>" from stop_times.
    const tranzy = {
      routes: [{ route_id: '777', route_short_name: '88X', route_long_name: '(untold)', route_type: 3 }],
      stops: [],
      trips: [
        { trip_id: 't-777-a', route_id: '777', direction_id: 0, trip_headsign: '' },
        { trip_id: 't-777-b', route_id: '777', direction_id: 0, trip_headsign: '' },
      ],
      stop_times: [
        // Trip A: short version (3 stops)
        { trip_id: 't-777-a', stop_id: 'A', stop_sequence: 0 },
        { trip_id: 't-777-a', stop_id: 'B', stop_sequence: 1 },
        { trip_id: 't-777-a', stop_id: 'C', stop_sequence: 2 },
        // Trip B: long version (5 stops) — should win as the canonical variant
        { trip_id: 't-777-b', stop_id: 'A', stop_sequence: 0 },
        { trip_id: 't-777-b', stop_id: 'B', stop_sequence: 1 },
        { trip_id: 't-777-b', stop_id: 'C', stop_sequence: 2 },
        { trip_id: 't-777-b', stop_id: 'D', stop_sequence: 3 },
        { trip_id: 't-777-b', stop_id: 'E', stop_sequence: 4 },
      ],
      shapes: [],
      calendar: [],
    };
    const { files, warnings } = await reconcile({
      seed: buildFixtureSeedMemory(),
      tranzy,
      csv,
      options: { buildDate: new Date('2026-06-29') },
    });

    const routesTxt = files['routes.txt'];
    const r777row = routesTxt.split('\n').find((l) => l.startsWith('777,'));
    // "(untold)" got stripped to empty → fallback to longest trip's
    // first/last stops: A=Piata Garii, E=Selimbar
    expect(r777row).toMatch(/,Piata Garii - Selimbar,/);

    // Build log surfaces the derived count. New format mentions "desc or
    // stops fallback" so the assertion key changes.
    const info = warnings.find((w) => w.severity === 'info' && w.message.includes('derived'));
    expect(info).toBeDefined();
    expect(info.message).toMatch(/derived 1 long_name\(s\)/);

    // Route 777 still classifies as festival (via "untold" in route_desc
    // which Tranzy provides on `(untold)`-style annotations? No — route_desc
    // is empty for this synthetic row, but the cleaned long_name still
    // doesn't contain "untold" post-strip. The classification uses the
    // cleaned long_name. So route 777 falls through to regular urban.
    // The point of this test is the fallback, not the classification.
  });

  it('emits distinct trip_ids when the CTP CSV repeats a departure time in one direction', async () => {
    // Regression for the 2026-08-22 pipeline failure: CTP's
    // orar_M21_lv.csv (route 63 LV) has "22:55" on two rows in dir0
    // (lines 76-77), which is the operator publishing two buses at
    // the same minute. The parser keeps both rows; the trip-emission
    // loop used to call makeTripId(route, dir, svc, depTime) for
    // each row, producing a duplicate trip_id, and the second
    // emission appended a second 12-row stop_times block, breaking
    // monotonicity. The makeTripId fix re-adds a per-`departures`
    // seq (the index `i`) so each row gets a unique id.
    //
    // Mini fixture: one Tranzy route (short_name=88, dir0 only) with
    // a 3-stop pattern, plus a CSV that lists the same minute twice
    // in dir0. Assert: two distinct trip_ids, each with its own
    // 3-stop block, sequences monotonic within each.
    const tranzy = {
      routes: [{ route_id: '888', route_short_name: '88', route_long_name: 'A - B', route_type: 3 }],
      stops: [],
      trips: [{ trip_id: 't-888', route_id: '888', direction_id: 0, trip_headsign: 'A' }],
      stop_times: [
        { trip_id: 't-888', stop_id: 'A', stop_sequence: 0 },
        { trip_id: 't-888', stop_id: 'B', stop_sequence: 1 },
        { trip_id: 't-888', stop_id: 'C', stop_sequence: 2 },
      ],
      shapes: [],
      calendar: [],
    };
    const csvBody = `route_long_name,"A - B"
service_name,"Luni - Vineri"
service_start,"01.06.2026"
in_stop_name,"A"
out_stop_name,"B"
06:00,06:30
22:55,07:00
22:55,07:30
`;
    const csvForDup = {
      byRouteService: (() => {
        const m = new Map();
        m.set('88', new Map([['LV', parseCtpCsv(csvBody)]]));
        return m;
      })(),
      warnings: [],
    };
    const { files } = await reconcile({
      seed: buildFixtureSeedMemory(),
      tranzy,
      csv: csvForDup,
      options: { buildDate: new Date('2026-06-29') },
    });

    // Two distinct trip_ids for the two 22:55 rows in dir0.
    // The seq is the per-`departures` index, so for the CSV
    //   06:00,06:30
    //   22:55,07:00   <- dir0 dep #1
    //   22:55,07:30   <- dir0 dep #2
    // the three dir0 trips are seq 0 (06:00), seq 1 (22:55 #1),
    // seq 2 (22:55 #2). The 22:55 pair is what we care about: the
    // two of them must differ in the seq slot and each must own its
    // own monotonic 0,1,2 stop_times block.
    const tripLines = files['trips.txt'].split('\n').slice(1).filter(Boolean);
    const dupTrips = tripLines.filter((l) => /^888_0_LV_[12]_2255,/.test(l));
    expect(dupTrips.length).toBe(2);
    const ids = new Set(dupTrips.map((l) => l.split(',')[0]));
    expect(ids.size).toBe(2);

    // Each trip's stop_times are monotonic 0,1,2.
    const stLines = files['stop_times.txt'].split('\n').slice(1).filter(Boolean);
    for (const id of ids) {
      const seqs = stLines.filter((l) => l.split(',')[0] === id).map((l) => Number(l.split(',')[4]));
      expect(seqs).toEqual([0, 1, 2]);
    }

    // Sanity: the earlier 06:00 departure still gets seq=0 (the
    // index is into the dir0 departures array, not a per-depTime
    // counter - a regression here would silently renumber earlier
    // trips and break downstream consumers that key on trip_id).
    const tripAt6 = tripLines.find((l) => l.startsWith('888_0_LV_0_0600,'));
    expect(tripAt6).toBeDefined();
  });

  it('feeds each CSV column to the direction its origin starts, even when columns are reversed', async () => {
    // Route 57 shape: both terminals sit in both patterns (one as
    // origin, one as destination). CTP lists the Cart. Zorilor
    // departures in col 0, but catalog dir 0 starts at Piata Garii.
    const tranzy = {
      routes: [{ route_id: '777', route_short_name: '77', route_long_name: 'X - Y', route_type: 3 }],
      stops: [],
      trips: [
        { trip_id: 't-777-0', route_id: '777', direction_id: 0, trip_headsign: 'Cart. Zorilor' },
        { trip_id: 't-777-1', route_id: '777', direction_id: 1, trip_headsign: 'Piata Garii' },
      ],
      stop_times: [
        { trip_id: 't-777-0', stop_id: 'A', stop_sequence: 0 },
        { trip_id: 't-777-0', stop_id: 'B', stop_sequence: 1 },
        { trip_id: 't-777-0', stop_id: 'C', stop_sequence: 2 },
        { trip_id: 't-777-1', stop_id: 'C', stop_sequence: 0 },
        { trip_id: 't-777-1', stop_id: 'B', stop_sequence: 1 },
        { trip_id: 't-777-1', stop_id: 'A', stop_sequence: 2 },
      ],
      shapes: [],
      calendar: [],
    };
    const csvBody = `route_long_name,"Cart. Zorilor - Piata Garii"
service_name,"Luni - Vineri"
service_start,"01.06.2026"
in_stop_name,"Cart. Zorilor"
out_stop_name,"Piata Garii"
06:05,06:40
07:05,07:40
`;
    const csvReversed = {
      byRouteService: new Map([['77', new Map([['LV', parseCtpCsv(csvBody)]])]]),
      warnings: [],
    };
    const { files } = await reconcile({
      seed: buildFixtureSeedMemory(),
      tranzy,
      csv: csvReversed,
      options: { buildDate: new Date('2026-06-29') },
    });

    const tripIds = files['trips.txt']
      .split('\n')
      .slice(1)
      .map((l) => l.split(',')[0])
      .filter((id) => id.startsWith('777_'));
    // Col 1 (Piata Garii origin) → dir 0; col 0 (Cart. Zorilor origin) → dir 1.
    expect(tripIds.sort()).toEqual(['777_0_LV_0_0640', '777_0_LV_1_0740', '777_1_LV_0_0605', '777_1_LV_1_0705']);

    const firstStop = (tripId) => {
      const rows = files['stop_times.txt']
        .split('\n')
        .slice(1)
        .filter((l) => l.split(',')[0] === tripId)
        .map((l) => l.split(','));
      rows.sort((a, b) => Number(a[4]) - Number(b[4]));
      return { stopId: rows[0][3], departure: rows[0][2] };
    };
    expect(firstStop('777_1_LV_0_0605')).toEqual({ stopId: 'C', departure: '06:05:00' });
    expect(firstStop('777_0_LV_0_0640')).toEqual({ stopId: 'A', departure: '06:40:00' });

    // Long name follows the dir 0 → dir 1 convention.
    const r777 = files['routes.txt'].split('\n').find((l) => l.startsWith('777,'));
    expect(r777).toContain('Piata Garii - Cart. Zorilor');
  });

  it('orients each service day by its own CSV labels', async () => {
    // Route 20 shape: CTP's labels differ per service day, so one
    // day's columns can match the catalog while another day's are
    // reversed.
    const tranzy = {
      routes: [{ route_id: '666', route_short_name: '66', route_long_name: 'X - Y', route_type: 3 }],
      stops: [],
      trips: [
        { trip_id: 't-666-0', route_id: '666', direction_id: 0, trip_headsign: 'Cart. Zorilor' },
        { trip_id: 't-666-1', route_id: '666', direction_id: 1, trip_headsign: 'Piata Garii' },
      ],
      stop_times: [
        { trip_id: 't-666-0', stop_id: 'A', stop_sequence: 0 },
        { trip_id: 't-666-0', stop_id: 'C', stop_sequence: 1 },
        { trip_id: 't-666-1', stop_id: 'C', stop_sequence: 0 },
        { trip_id: 't-666-1', stop_id: 'A', stop_sequence: 1 },
      ],
      shapes: [],
      calendar: [],
    };
    const csvFor = (inStop, outStop) => `route_long_name,"X - Y"
service_name,"x"
service_start,"01.06.2026"
in_stop_name,"${inStop}"
out_stop_name,"${outStop}"
06:05,06:40
`;
    const csvByDay = {
      byRouteService: new Map([
        [
          '66',
          new Map([
            ['LV', parseCtpCsv(csvFor('Piata Garii', 'Cart. Zorilor'))],
            ['S', parseCtpCsv(csvFor('Cart. Zorilor', 'Piata Garii'))],
          ]),
        ],
      ]),
      warnings: [],
    };
    const { files } = await reconcile({
      seed: buildFixtureSeedMemory(),
      tranzy,
      csv: csvByDay,
      options: { buildDate: new Date('2026-06-29') },
    });

    const tripIds = files['trips.txt']
      .split('\n')
      .slice(1)
      .map((l) => l.split(',')[0])
      .filter((id) => id.startsWith('666_'));
    // LV labels match the catalog: col 0 (06:05) stays on dir 0.
    // S labels are reversed: col 0 (06:05) moves to dir 1.
    expect(tripIds.sort()).toEqual(['666_0_LV_0_0605', '666_0_S_0_0640', '666_1_LV_0_0640', '666_1_S_0_0605']);
  });
});

describe('csvColumnsSwapped', () => {
  const stops = (...names) => names.map((name) => ({ name }));
  const jiuluiToAlverna = stops('Jiului', 'Dunarii Nord', 'Malinului Vest', 'Alverna Vest', 'Disp. Alverna');
  const alvernaToJiului = stops('Disp. Alverna', 'Alverna Est', 'Malinului Est', 'Dunarii Sud', 'Jiului');

  it('swaps when each column origin starts the other catalog direction', () => {
    expect(csvColumnsSwapped('Alverna', 'Jiului', jiuluiToAlverna, alvernaToJiului)).toBe(true);
  });

  it('keeps columns when they already match the catalog', () => {
    expect(csvColumnsSwapped('Jiului', 'Alverna', jiuluiToAlverna, alvernaToJiului)).toBe(false);
  });

  it('keeps columns when an origin sits just past the catalog start', () => {
    const dir0 = stops('Disp. Bucium', 'Calea Floresti', 'Piata Garii');
    const dir1 = stops('Piata Garii', 'Calea Floresti', 'Disp. Bucium');
    expect(csvColumnsSwapped('Calea Floresti', 'Piata Garii', dir0, dir1)).toBe(false);
  });

  it('swaps when an origin sits at the second stop of the other direction', () => {
    const dir0 = stops('Piata Garii', 'Horea', 'Calea Floresti', 'Disp. Bucium');
    const dir1 = stops('Disp. Bucium', 'Calea Floresti', 'Horea', 'Piata Garii');
    expect(csvColumnsSwapped('Calea Floresti', 'Piata Garii', dir0, dir1)).toBe(true);
  });

  it('treats a label found only at the end of a pattern as evidence against it', () => {
    // Route 30: neither catalog pattern starts at a CTP terminal; each
    // label is only the LAST stop of one direction. Buses arrive at
    // Disp. Grigorescu on dir 1, so the Grigorescu column is dir 0.
    const dir0 = stops('Radio Romania Cluj', 'Clinicilor', 'Horea', 'Disp. IRA');
    const dir1 = stops('EXPO Transilvania', 'Bucuresti', 'Aurel Vlaicu', 'Disp. Grigorescu');
    expect(csvColumnsSwapped('Disp. Grigorescu', 'Disp. IRA', dir0, dir1)).toBe(false);
  });

  it('ignores labels that only match mid-pattern', () => {
    // 43P on S/D: "Observatorului Nord" sits mid-route in both
    // directions and the other label matches nothing, so there is no
    // evidence to override CTP's column order.
    const dir0 = stops('VIVO', 'Ciresilor', 'Zorilor', 'Observatorului Nord', 'Clinicilor', 'Dacia Service');
    const dir1 = stops('Dacia Service', 'Clinicilor', 'Observatorului Nord', 'Zorilor', 'Ciresilor', 'VIVO Sosire');
    expect(csvColumnsSwapped('Observatorului Nord', 'VIVO! Cluj-Napoca', dir0, dir1)).toBe(false);
  });

  it('keeps columns when a direction has no pattern or nothing matches', () => {
    expect(csvColumnsSwapped('Alverna', 'Jiului', jiuluiToAlverna, null)).toBe(false);
    expect(csvColumnsSwapped('Foo', 'Bar', jiuluiToAlverna, alvernaToJiului)).toBe(false);
  });
});

function hhmmssToSeconds(hms) {
  const parts = hms.split(':').map(Number);
  return parts[0] * 3600 + parts[1] * 60 + (parts[2] || 0);
}

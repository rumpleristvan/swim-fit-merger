/**
 * Real swims read from the Apple Health export instead of Strava's FIT. Personal data is NOT
 * in the repository: tests/fixtures/personal/<name>/health.xml is the export cut to that day.
 * The result must match the merge of the verified Strava files (distance, rests, heart rate);
 * rest lengths may differ by a second or two, as the export keeps whole seconds only.
 */
import { describe as suite, it, expect } from 'vitest';
import { existsSync, readFileSync, openAsBlob } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readExport } from '../../src/health/read';
import { buildHeartRateFit, buildWatchFit, externalHeartRate, findSwim, swimScanOptions } from '../../src/health/watchSwim';
import { describe as describeFit, mergeSwim } from '../../src/merge/merge';
import { parseFit } from '../../src/fit/fit';

const CASES = [
  { name: '2026-12-01', distance: 1750, pauses: 27, hr: [143, 173], polarFlow: false },
  { name: '2026-12-03', distance: 1675, pauses: 20, hr: [149, 176], polarFlow: true },
];

for (const c of CASES) {
  const dir = new URL(`../fixtures/personal/${c.name}/`, import.meta.url);
  const present = existsSync(new URL('health.xml', dir)) && existsSync(new URL('polar.fit', dir));
  suite.skipIf(!present)(`real swim from the Health export ${c.name}`, () => {
    it('gives the same swim as the Strava file, with the H10 file and (if synced) without it', async () => {
      const polar = new Uint8Array(readFileSync(new URL('polar.fit', dir)));
      const p = describeFit(parseFit(polar));
      const scan = await readExport(await openAsBlob(fileURLToPath(new URL('health.xml', dir))), swimScanOptions(p.start, p.end));
      const w = findSwim(scan, p.start, p.end)!;
      const r = mergeSwim(buildWatchFit(w, scan), polar).report;
      expect([r.outDistance, r.pauses, r.hrAvg, r.hrMax]).toEqual([c.distance, c.pauses, ...c.hr]);

      const hr = externalHeartRate(w, scan);
      expect(!!hr).toBe(c.polarFlow);
      if (hr) {
        const r2 = mergeSwim(buildWatchFit(w, scan), buildHeartRateFit(hr.samples)).report;
        expect([r2.outDistance, r2.pauses, r2.hrAvg, r2.hrMax]).toEqual([c.distance, c.pauses, ...c.hr]);
      }
    });
  });
}

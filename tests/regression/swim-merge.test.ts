/**
 * Regression against real swims. Personal FIT files are NOT in the repository:
 * put them under tests/fixtures/personal/<name>/{watch.fit,polar.fit} locally to run this.
 * The expected hashes are the files that were uploaded to Strava and checked there.
 */
import { describe as suite, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { mergeSwim } from '../../src/merge/merge';

const CASES = [
  { name: '2026-12-01', expected: 'cd5a952790a20bdc1fb93e3e7c43edbbe2964cb76fb79b9219b9196bec21493a', distance: 1750, hr: [143, 173] },
  { name: '2026-12-03', expected: '5971328f5597aa74febb0e04024a3ca1b02a2908b3a8c58af984e411b4f739f0', distance: 1675, hr: [149, 176] },
];

for (const c of CASES) {
  const dir = new URL(`../fixtures/personal/${c.name}/`, import.meta.url);
  const present = existsSync(new URL('watch.fit', dir)) && existsSync(new URL('polar.fit', dir));
  suite.skipIf(!present)(`real swim ${c.name}`, () => {
    it('reproduces the verified Strava upload byte for byte', () => {
      const r = mergeSwim(new Uint8Array(readFileSync(new URL('watch.fit', dir))), new Uint8Array(readFileSync(new URL('polar.fit', dir))));
      expect(r.report.outDistance).toBe(c.distance);
      expect([r.report.hrAvg, r.report.hrMax]).toEqual(c.hr);
      expect(createHash('sha256').update(r.bytes).digest('hex')).toBe(c.expected);
    });
  });
}

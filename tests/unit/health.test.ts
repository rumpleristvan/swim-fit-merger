import { describe, expect, it } from 'vitest';
import { readExport } from '../../src/health/read';
import { buildHeartRateFit, buildWatchFit, coversSwim, externalHeartRate, findSwim, swimScanOptions, swimWindow } from '../../src/health/watchSwim';
import { describe as describeFit, mergeSwim } from '../../src/merge/merge';
import { MSG, dataMessages, parseFit } from '../../src/fit/fit';
import { SWIM_START, syntheticSwimExport } from '../helpers/healthSwim';

const polarSpan = [SWIM_START / 1000 - 60, SWIM_START / 1000 + 720] as const;

async function scan(withPolarFlow = true) {
  const opts = swimScanOptions(...polarSpan);
  return readExport(new Blob([syntheticSwimExport(withPolarFlow)]), opts);
}

describe('Watch swim from the Health export', () => {
  it('finds the swim and builds a Watch FIT the merge recognises', async () => {
    const s = await scan();
    const w = findSwim(s, ...polarSpan)!;
    expect(w).not.toBeNull();
    const file = parseFit(buildWatchFit(w, s));
    const d = describeFit(file);
    expect(d.role).toBe('watch');
    expect(d.distance).toBe(300);
    expect(d.laps).toBe(5);  // 3 sets and 2 rests
    const events = dataMessages(file.msgs, MSG.EVENT).map(m => m.vals[1]);
    expect(events).toEqual([0, 1, 0, 1, 0, 1, 4]);
    // all other messages come before the first record, as in Strava's file
    const firstRecord = file.msgs.findIndex(m => m.gnum === MSG.RECORD);
    expect(file.msgs.slice(firstRecord).every(m => m.gnum === MSG.RECORD)).toBe(true);
  });

  it('merges with the Polar Flow heart rate from the export, without an H10 file', async () => {
    const s = await scan();
    const w = findSwim(s, ...polarSpan)!;
    const hr = externalHeartRate(w, s)!;
    expect(hr.source).toBe('Polar Flow');
    expect(describeFit(parseFit(buildHeartRateFit(hr.samples))).role).toBe('polar');
    const r = mergeSwim(buildWatchFit(w, s), buildHeartRateFit(hr.samples)).report;
    expect(r.outDistance).toBe(300);
    expect(r.pauses).toBe(2);
    expect(r.pauseSeconds).toBe(120);
    expect(r.hrMissing).toBe(0);
  });

  it('knows when the samples of a swim were not read, and which window reads them', async () => {
    const xml = new Blob([syntheticSwimExport()]);
    const { types } = swimScanOptions(0, 0);
    const far = await readExport(xml, { types, from: SWIM_START + 86400_000, to: SWIM_START + 2 * 86400_000 });
    const w = far.workouts[0];  // workouts are always listed, samples only inside the window
    expect(coversSwim(far, w)).toBe(false);
    const near = await readExport(xml, { types, ...swimWindow(w) });
    expect(coversSwim(near, w)).toBe(true);
    expect(externalHeartRate(w, near)?.source).toBe('Polar Flow');
  });

  it('does not take sparse wrist heart rate for a chest strap when another app recorded the swim', async () => {
    const s = await scan();
    const w = findSwim(s, ...polarSpan)!;
    const type = 'HKQuantityTypeIdentifierHeartRate';
    const wrist = s.samples.get(type)!.filter((_, i) => i % 5 === 0).map(x => ({ ...x, source: w.source }));
    s.samples.set(type, wrist);
    expect(externalHeartRate({ ...w, source: 'Other swim app' }, s)).toBeNull();
  });

  it('reports no heart rate when Polar Flow did not write any', async () => {
    const s = await scan(false);
    expect(externalHeartRate(findSwim(s, ...polarSpan)!, s)).toBeNull();
  });
});

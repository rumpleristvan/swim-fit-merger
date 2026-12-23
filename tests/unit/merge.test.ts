import { describe as suite, it, expect } from 'vitest';
import { parseFit, dataMessages, MSG } from '../../src/fit/fit';
import { mergeSwim, describe, pyRound } from '../../src/merge/merge';
import { makeWatch, makePolar, hrAt, T0 } from '../helpers/synth';

const records = (bytes: Uint8Array) => dataMessages(parseFit(bytes).msgs, MSG.RECORD);

suite('pyRound', () => {
  it('rounds half to even like Python', () => {
    expect([0.5, 1.5, 2.5, 2.4, 2.6, 143.5].map(pyRound)).toEqual([0, 2, 2, 2, 3, 144]);
  });
});

suite('describe', () => {
  it('tells the Watch swim from the Polar recording', () => {
    const w = makeWatch({ lengths: [[0, 30], [0, 31]] });
    expect(describe(parseFit(w.bytes)).role).toBe('watch');
    expect(describe(parseFit(makePolar(T0, w.end))).role).toBe('polar');
  });
});

suite('mergeSwim', () => {
  const plan = { lengths: [[0, 30], [0, 32], [60, 31], [0, 33], [40, 30], [0, 34]] as [number, number][] };
  const w = makeWatch(plan);
  const polar = makePolar(T0 - 60, w.end + 30);
  const r = mergeSwim(w.bytes, polar);
  const recs = records(r.bytes);

  it('writes one record per second with H10 heart rate and distance', () => {
    expect(recs).toHaveLength(w.end - T0 + 1);
    for (const m of recs) {
      expect(m.vals[3]).toBe(hrAt(m.vals[253]));
      expect(m.vals[5]).toBeDefined();
    }
  });
  it('keeps every Watch distance point exactly and never goes backwards', () => {
    const d = recs.map(m => m.vals[5]);
    for (let i = 1; i < d.length; i++) expect(d[i]).toBeGreaterThanOrEqual(d[i - 1]);
    expect(d[d.length - 1]).toBe(w.distanceCm);
    expect(r.report.outDistance).toBe(w.distanceCm / 100);
  });
  it('holds distance during rests', () => {
    const restStart = T0 + 30 + 32;
    const during = recs.filter(m => m.vals[253] >= restStart && m.vals[253] < restStart + 60).map(m => m.vals[5]);
    expect(new Set(during).size).toBe(1);
    expect(r.report.pauses).toBe(2);
  });
  it('adds avg/max HR to session and laps, leaves the rest unchanged', () => {
    const f = parseFit(r.bytes);
    const ses = dataMessages(f.msgs, MSG.SESSION)[0];
    expect(ses.vals[16]).toBe(r.report.hrAvg);
    expect(ses.vals[17]).toBe(r.report.hrMax);
    expect(dataMessages(f.msgs, MSG.LAP)).toHaveLength(plan.lengths.length);
    expect(dataMessages(f.msgs, MSG.EVENT)).toHaveLength(dataMessages(parseFit(w.bytes).msgs, MSG.EVENT).length);
  });
  it('detects no clock offset between identical clocks', () => {
    expect(r.report.clock?.zero?.r).toBeGreaterThan(0.95);
    expect(r.report.warnings).toEqual([]);
  });
});

suite('special lengths', () => {
  it('treats a Watch rest inside a normal-length interval as swimming (kickboard)', () => {
    // 28 s "rest" reported, then 6 s swim: interval 34 s is a normal length
    const w = makeWatch({ lengths: [[0, 32], [0, 33], [0, 34], [28, 6], [0, 33]], restInsideSwim: [3] });
    const r = mergeSwim(w.bytes, makePolar(T0, w.end));
    expect(r.report.pauseOverrides).toHaveLength(1);
    expect(r.report.outDistance).toBe(125);
    const recs = records(r.bytes);
    const speeds = recs.slice(1).map((m, i) => (m.vals[5] - recs[i].vals[5]) / 100);
    expect(Math.max(...speeds)).toBeLessThan(1.2);
  });
  it('removes a push-off from the distance, or keeps it on request', () => {
    const w = makeWatch({ lengths: [[0, 32], [0, 33], [0, 34], [0, 8]] });
    const polar = makePolar(T0, w.end);
    const dropped = mergeSwim(w.bytes, polar);
    expect(dropped.report.shortLengths).toHaveLength(1);
    expect(dropped.report.outDistance).toBe(75);
    const f = parseFit(dropped.bytes);
    const lapSum = dataMessages(f.msgs, MSG.LAP).reduce((s, m) => s + m.vals[9], 0);
    expect(lapSum).toBe(7500);
    expect(dataMessages(f.msgs, MSG.SESSION)[0].vals[9]).toBe(7500);
    const kept = mergeSwim(w.bytes, polar, { keepShort: true });
    expect(kept.report.outDistance).toBe(100);
  });
});

suite('open water', () => {
  // distance points are GPS samples: [seconds, centimetres]
  const swim = (steps: [number, number][]) => {
    const w = makeWatch({ lengths: steps.map(([s]) => [0, s]), stepsCm: steps.map(([, cm]) => cm) });
    return { w, r: mergeSwim(w.bytes, makePolar(T0, w.end)) };
  };
  it('keeps the distance when the points are dense', () => {
    const { w, r } = swim(Array.from({ length: 120 }, () => [5, 500]));
    expect(r.report.pool).toBe(false);
    expect(r.report.outDistance).toBe(600);
    expect(r.report.removedM).toBe(0);
    expect(dataMessages(parseFit(r.bytes).msgs, MSG.SESSION)[0].vals[9]).toBe(w.distanceCm);
  });
  it('keeps the distance when only some of the points are dense', () => {
    const { w, r } = swim(Array.from({ length: 40 }, (_, i) => [i % 3 ? 20 : 8, 700 + 37 * i]));
    expect(r.report.pool).toBe(false);
    expect(r.report.outDistance).toBe(w.distanceCm / 100);
  });
  it('still sees a pool swim with rests and a push-off as one', () => {
    const w = makeWatch({ lengths: [[0, 32], [60, 33], [0, 8], [0, 34]] });
    expect(mergeSwim(w.bytes, makePolar(T0, w.end)).report.pool).toBe(true);
  });
});

suite('validation', () => {
  it('refuses a Polar file from another time', () => {
    const w = makeWatch({ lengths: [[0, 30], [0, 30]] });
    expect(() => mergeSwim(w.bytes, makePolar(T0 + 86400, T0 + 90000))).toThrow(/nem fedi le/);
  });
  it('marks missing H10 seconds instead of inventing them', () => {
    const w = makeWatch({ lengths: [[0, 30], [0, 30]] });
    const gap = Array.from({ length: 10 }, (_, i) => T0 + 20 + i);
    const r = mergeSwim(w.bytes, makePolar(T0, w.end, gap));
    expect(r.report.hrMissing).toBe(6); // 2 s tolerance on each side of a 10 s gap
    expect(r.report.warnings.join(' ')).toMatch(/nincs H10-pulzus/);
  });
});

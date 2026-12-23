/**
 * Merge an Apple Watch pool swim (Strava "Export Original") with a Polar H10
 * heart-rate recording (Polar Flow FIT export).
 *
 * Output keeps the Watch file's structure (file_id, session, laps, events,
 * developer fields) byte-for-byte, adds avg/max HR to laps and session, and
 * rebuilds the records at 1 Hz: H10 heart rate + Watch distance.
 *
 * Distance between two wall touches (Watch distance points) is spread evenly
 * over the swimming seconds of that length; Watch rest periods hold it constant.
 * - If a Watch rest leaves an implausibly short swim time for a length of normal
 *   duration (e.g. kickboard drills), the rest is ignored for that length.
 * - A "length" that is shorter than `shortS` even including rest is a push-off
 *   and is removed from the distance (records, its lap and the session).
 * - Both rules need one distance point per pool length. In open water the points are
 *   GPS samples, so neither applies and the distance is kept as it is.
 */
import {
  FIT_EPOCH, MSG, INVALID_U32, FitError, parseFit, dataMessages, concat, u32le,
  encodeDefinition, encodeDefinitionWith, fieldOffset, buildFile,
  type FitFile, type FitMessage, type DataMessage,
} from '../fit/fit';

export interface MergeOptions {
  /** Keep push-off lengths in the distance. */
  keepShort: boolean;
  /** A length shorter than this (seconds, rest included) is a push-off. */
  shortS: number;
  /** Polar sample may be at most this many seconds from the record. */
  maxGap: number;
  /** Shortest believable swim time for one length, as a fraction of the median length time. */
  minFrac: number;
}

export const DEFAULT_OPTIONS: MergeOptions = { keepShort: false, shortS: 15, maxGap: 2, minFrac: 0.6 };

export interface ClockResult { lag: number; r: number; mad: number; n: number }

export interface MergeReport {
  start: number; end: number;            // Unix seconds
  polarStart: number; polarEnd: number;
  records: number; hrMissing: number; polarSamples: number;
  hrAvg: number; hrMax: number;
  /** One distance point per pool length; false in open water. */
  pool: boolean;
  pauses: number; pauseSeconds: number; medianLength: number;
  pauseOverrides: { lengthEnd: number; total: number; watchSwim: number; used: number }[];
  shortLengths: { start: number; end: number; swim: number; m: number }[];
  removedM: number; watchDistance: number; outDistance: number; laps: number;
  clock: { best: ClockResult; zero: ClockResult | null } | null;
  warnings: string[];
}

export interface MergeResult { bytes: Uint8Array; report: MergeReport }

export type Role = 'watch' | 'polar' | 'unknown';

export interface FileSummary {
  role: Role; start: number; end: number; duration: number;
  distance: number | null; hrSamples: number; distanceSamples: number; laps: number;
}

/** Python-compatible round(): ties go to the even neighbour. */
export function pyRound(x: number): number {
  const f = Math.floor(x), d = x - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

const validHr = (v: number | undefined): v is number => v !== undefined && v !== 0 && v !== 255;

/**
 * True if the distance steps are pool lengths: typically at least `shortS` long, and most of
 * them the same distance (within 2 cm, for rounding). GPS samples are dense or irregular.
 */
export function isPoolSwim(steps: { seconds: number; cm: number }[], shortS: number): boolean {
  if (!steps.length) return true;
  const mid = (v: number[]) => v.sort((a, b) => a - b)[Math.floor(v.length / 2)];
  const length = mid(steps.map(s => s.cm));
  const same = steps.filter(s => Math.abs(s.cm - length) <= 2).length;
  return mid(steps.map(s => s.seconds)) >= shortS && same * 2 >= steps.length;
}

/** Tell a Watch swim from a Polar HR recording and give a short preview. */
export function describe(file: FitFile): FileSummary {
  const recs = dataMessages(file.msgs, MSG.RECORD);
  const ses = dataMessages(file.msgs, MSG.SESSION)[0];
  const hr = recs.filter(m => validHr(m.vals[3])).length;
  const dist = recs.filter(m => m.vals[5] !== undefined && m.vals[5] !== INVALID_U32).length;
  const ts = recs.map(m => m.vals[253]).filter((t): t is number => t !== undefined);
  const start = ses && ses.vals[2] !== undefined ? ses.vals[2] : Math.min(...ts);
  const end = ts.length ? Math.max(...ts) : start;
  const sesDist = ses && ses.vals[9] !== undefined && ses.vals[9] !== INVALID_U32 ? ses.vals[9] / 100 : null;
  let role: Role = 'unknown';
  if (dist > 0 && sesDist) role = 'watch';
  else if (hr > 0 && dist === 0) role = 'polar';
  return {
    role, start: start + FIT_EPOCH, end: end + FIT_EPOCH,
    duration: ses && ses.vals[7] !== undefined ? ses.vals[7] / 1000 : end - start,
    distance: sesDist, hrSamples: hr, distanceSamples: dist,
    laps: dataMessages(file.msgs, MSG.LAP).length,
  };
}

/** Compare the Watch's own wrist HR with the H10 at different lags to detect clock offsets. */
export function clockCheck(wm: FitMessage[], pm: FitMessage[]): MergeReport['clock'] {
  const toMap = (msgs: FitMessage[]) => {
    const o = new Map<number, number>();
    for (const m of dataMessages(msgs, MSG.RECORD)) if (validHr(m.vals[3])) o.set(m.vals[253], m.vals[3]);
    return o;
  };
  const w = toMap(wm), p = toMap(pm);
  if (w.size < 20) return null;
  let best: ClockResult | null = null, zero: ClockResult | null = null;
  for (let lag = -90; lag <= 90; lag += 3) {
    const a: number[] = [], b: number[] = [];
    for (const [t, h] of w) { const q = p.get(t + lag); if (q !== undefined) { a.push(h); b.push(q); } }
    if (a.length < 20) continue;
    const ma = a.reduce((x, y) => x + y) / a.length, mb = b.reduce((x, y) => x + y) / b.length;
    let sab = 0, saa = 0, sbb = 0, mad = 0;
    for (let i = 0; i < a.length; i++) {
      sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; mad += Math.abs(a[i] - b[i]);
    }
    const res = { lag, r: sab / Math.sqrt(saa * sbb), mad: mad / a.length, n: a.length };
    if (lag === 0) zero = res;
    if (!best || res.r > best.r) best = res;
  }
  return best ? { best, zero } : null;
}

export function mergeSwim(watchBytes: Uint8Array, polarBytes: Uint8Array, options: Partial<MergeOptions> = {}): MergeResult {
  const o: MergeOptions = { ...DEFAULT_OPTIONS, ...options };
  const W = parseFit(watchBytes), P = parseFit(polarBytes);
  const wm = W.msgs, pm = P.msgs;
  for (const m of wm) if (m.kind === 'def' && m.arch !== 0) throw new FitError('Big-endian Watch FIT: nem támogatott.');
  const warnings: string[] = [];

  // --- Polar heart rate
  const polar: [number, number][] = dataMessages(pm, MSG.RECORD)
    .filter(m => validHr(m.vals[3]) && m.vals[253] !== undefined)
    .map(m => [m.vals[253], m.vals[3]] as [number, number])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (!polar.length) throw new FitError('A Polar fájlban nincs pulzusadat.');
  const pt = polar.map(x => x[0]);
  const hrmap = new Map<number, number>();
  for (const [t, h] of polar) hrmap.set(t, h);
  const nearest = (t: number): number | null => {
    let lo = 0, hi = pt.length;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (pt[mid] < t) lo = mid + 1; else hi = mid; }
    const c = [lo - 1, lo].filter(j => j >= 0 && j < pt.length);
    if (!c.length) return null;
    let j = c[0];
    for (const k of c) {
      const dk = Math.abs(pt[k] - t), dj = Math.abs(pt[j] - t);
      if (dk < dj || (dk === dj && pt[k] < pt[j])) j = k;
    }
    return Math.abs(pt[j] - t) <= o.maxGap ? polar[j][1] : null;
  };

  // --- Watch window
  const ses = dataMessages(wm, MSG.SESSION)[0];
  if (!ses) throw new FitError('A Watch fájlban nincs session üzenet.');
  const recs = dataMessages(wm, MSG.RECORD);
  const wstart = ses.vals[2];
  const wend = Math.max(wstart + pyRound(ses.vals[7] / 1000), Math.max(...recs.map(m => m.vals[253])));
  if (pt[0] > wstart + 60 || pt[pt.length - 1] < wend - 60)
    throw new FitError('A Polar felvétel nem fedi le a Watch-edzést (eltérő nap vagy időpont?).');

  // --- rests (event order within the same second is kept)
  const evs = dataMessages(wm, MSG.EVENT).map((m, i) => [m.vals[253], m.vals[1], i])
    .sort((a, b) => a[0] - b[0] || a[2] - b[2]);
  const paused: [number, number][] = [];
  let stop: number | null = null;
  for (const [t, typ] of evs) {
    if ([1, 4, 8, 9].includes(typ) && stop === null) stop = t;
    else if (typ === 0 && stop !== null) { paused.push([stop, t]); stop = null; }
  }
  const isPaused = (t: number) => paused.some(([x, y]) => x <= t && t < y);

  // --- distance points (centimetres)
  const dmap = new Map<number, number>();
  for (const m of recs) { const v = m.vals[5]; if (v !== undefined && v !== INVALID_U32) dmap.set(m.vals[253], v); }
  let dpts = [...dmap.entries()].sort((a, b) => a[0] - b[0]);
  if (dpts.length < 2) throw new FitError('A Watch fájlban nincs elég távolságadat.');

  const intervals: [number, number, number, number][] = [];
  for (let i = 0; i + 1 < dpts.length; i++) {
    const [t1, d1] = dpts[i], [t2, d2] = dpts[i + 1];
    if (d2 > d1) {
      let mv = 0;
      for (let t = t1; t < t2; t++) if (!isPaused(t)) mv++;
      intervals.push([t1, t2, d2 - d1, mv]);
    }
  }
  const clean = intervals.filter(([t1, t2, , mv]) => mv === t2 - t1).map(([t1, t2]) => t2 - t1).sort((a, b) => a - b);
  const med = clean.length ? clean[Math.floor(clean.length / 2)] : 35;
  const plausible = Math.trunc(o.minFrac * med);
  const short: [number, number, number, number][] = [];
  const badpause: [number, number, number, number][] = [];
  const pool = isPoolSwim(intervals.map(([t1, t2, dd]) => ({ seconds: t2 - t1, cm: dd })), o.shortS);
  if (pool) for (const [t1, t2, dd, mv] of intervals) {
    if (t2 - t1 < o.shortS) short.push([t1, t2, dd, mv]);
    else if (mv < plausible) badpause.push([t1, t2, mv, Math.min(t2 - t1, med)]);
  }
  const drop = !o.keepShort;
  if (drop && short.length) {
    const ends = new Map(short.map(([, t2, dd]) => [t2, dd] as [number, number]));
    let cum = 0;
    dpts = dpts.map(([t, d]) => { cum += ends.get(t) ?? 0; return [t, d - cum]; });
  }
  const droppedIn = (x: number, y: number) =>
    drop ? short.filter(([, t2]) => x < t2 && t2 <= y).reduce((s, v) => s + v[2], 0) : 0;
  const droppedTotal = drop ? short.reduce((s, v) => s + v[2], 0) : 0;

  // --- per-second distance
  const dist = new Map<number, number>();
  for (let i = 0; i + 1 < dpts.length; i++) {
    const [t1, d1] = dpts[i], [t2, d2] = dpts[i + 1];
    let mov: number[] = [];
    for (let t = t1; t < t2; t++) if (!isPaused(t)) mov.push(t);
    if (!mov.length) for (let t = t1; t < t2; t++) mov.push(t);
    const bp = badpause.find(b => b[0] === t1);
    if (bp) { mov = []; for (let t = t2 - bp[3]; t < t2; t++) mov.push(t); } // rest at the wall first, then the length
    const movset = new Set(mov);
    let k = 0;
    for (let t = t1; t < t2; t++) {
      dist.set(t, d1 + (d2 - d1) * k / mov.length);
      if (movset.has(t)) k++;
    }
  }
  const last = dpts[dpts.length - 1];
  dist.set(last[0], last[1]);
  for (let t = wstart; t <= wend; t++) if (!dist.has(t)) dist.set(t, t > last[0] ? last[1] : dpts[0][1]);

  const hrstats = (x: number, y: number): [number, number] => {
    let s = 0, n = 0, mx = 0;
    for (const [t, h] of polar) if (x <= t && t <= y) { s += h; n++; if (h > mx) mx = h; }
    return n ? [pyRound(s / n), mx] : [255, 255];
  };

  // --- output
  const out: Uint8Array[] = [];
  const firstRec = wm.findIndex(m => m.gnum === MSG.RECORD);
  for (const m of wm.slice(0, firstRec)) {
    if (m.kind === 'def' && (m.gnum === MSG.LAP || m.gnum === MSG.SESSION)) {
      out.push(encodeDefinitionWith(m, m.gnum === MSG.LAP ? [[15, 1, 2], [16, 1, 2]] : [[16, 1, 2], [17, 1, 2]]));
    } else if (m.kind === 'data' && (m.gnum === MSG.LAP || m.gnum === MSG.SESSION)) {
      const [x, y] = m.gnum === MSG.LAP ? [m.vals[2], m.vals[253]] : [wstart, wend];
      const raw = m.raw.slice();
      const dd = m.gnum === MSG.LAP ? droppedIn(x, y) : droppedTotal;
      const off = fieldOffset(m.defn, 9);
      if (dd && off !== null) {
        const rdv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
        rdv.setUint32(off, rdv.getUint32(off, true) - dd, true);
      }
      let nf = 0;
      for (const f of m.defn.fields) nf += f[1];
      out.push(raw.subarray(0, 1 + nf), Uint8Array.from(hrstats(x, y)), raw.subarray(1 + nf));
    } else {
      out.push(m.raw);
    }
  }
  out.push(encodeDefinition(0, MSG.RECORD, [[253, 4, 134], [3, 1, 2], [5, 4, 134]]));
  let missing = 0;
  for (let t = wstart; t <= wend; t++) {
    const h = hrmap.get(t) ?? nearest(t);
    if (h == null) missing++;
    out.push(Uint8Array.from([0, ...u32le(t), h ?? 255, ...u32le(pyRound(dist.get(t)!))]));
  }
  // non-record messages after the records (none in Strava exports so far) are kept
  const tail = wm.slice(firstRec).filter((m): m is DataMessage => m.kind === 'data' && m.gnum !== MSG.RECORD);
  if (tail.length) {
    for (const m of tail) out.push(m.defn.raw, m.raw);
    warnings.push(`${tail.length} további üzenet a rekordok után megőrizve.`);
  }
  const bytes = buildFile(W.header, concat(out));

  const [avg, mx] = hrstats(wstart, wend);
  if (missing) warnings.push(`${missing} másodpercre nincs H10-pulzus (2 mp-en belül).`);
  const clock = clockCheck(wm, pm);
  if (clock && clock.zero && Math.abs(clock.best.lag) > 9 && clock.best.r - clock.zero.r > 0.05)
    warnings.push(`A két óra között kb. ${clock.best.lag} mp eltolás lehet – ellenőrizd az időbeállítást.`);

  return {
    bytes,
    report: {
      start: wstart + FIT_EPOCH, end: wend + FIT_EPOCH,
      polarStart: pt[0] + FIT_EPOCH, polarEnd: pt[pt.length - 1] + FIT_EPOCH,
      records: wend - wstart + 1, hrMissing: missing, polarSamples: polar.length,
      hrAvg: avg, hrMax: mx,
      pool,
      pauses: paused.length, pauseSeconds: paused.reduce((s, [x, y]) => s + y - x, 0), medianLength: med,
      pauseOverrides: badpause.map(([t1, t2, mv, sw]) => ({ lengthEnd: t2 - wstart, total: t2 - t1, watchSwim: mv, used: sw })),
      shortLengths: short.map(([t1, t2, dd, mv]) => ({ start: t1 - wstart, end: t2 - wstart, swim: mv, m: dd / 100 })),
      removedM: droppedTotal / 100, watchDistance: ses.vals[9] / 100, outDistance: last[1] / 100,
      laps: dataMessages(wm, MSG.LAP).length,
      clock, warnings,
    },
  };
}

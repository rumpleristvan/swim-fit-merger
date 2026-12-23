// Builds the Watch side of the merge from an Apple Health export instead of Strava's
// "Export Original" FIT. The file has the same shape as the one Strava makes from the
// same HealthKit workout, so mergeSwim() works on it unchanged:
//  - a timer start at the beginning of each swim segment, a stop at its end (rests between),
//  - one lap per segment and per rest, a session and an activity message,
//  - a distance record at the end of every length (cumulative) and wrist heart rate records.

import type { Sample, ScanOptions, ScanResult, Workout } from './export';
import { FIT_EPOCH, MSG, buildFile, concat, encodeDefinition, u16le, type FieldDef } from '../fit/fit';

const Q = 'HKQuantityTypeIdentifier';
const DISTANCE = `${Q}DistanceSwimming`;
const HEART_RATE = `${Q}HeartRate`;
const ENERGY = `${Q}ActiveEnergyBurned`;

/** What to read from the export: the samples needed, in a window around the H10 recording. */
export function swimScanOptions(polarStart: number, polarEnd: number): ScanOptions {
  const margin = 3 * 3600_000;
  return { types: new Set([DISTANCE, HEART_RATE]), from: polarStart * 1000 - margin, to: polarEnd * 1000 + margin };
}

/** What to read for one swim when there is no H10 file. */
export function swimWindow(w: Workout): { from: number; to: number } {
  return { from: w.start - 3600_000, to: w.end + 3600_000 };
}

/** Whether the samples of this swim were read in the scan. */
export function coversSwim(scan: ScanResult, w: Workout): boolean {
  return scan.window.from <= w.start && w.end <= scan.window.to;
}

/** The swim that overlaps the H10 recording most (Unix seconds), or null. */
export function findSwim(scan: ScanResult, polarStart: number, polarEnd: number): Workout | null {
  let best: Workout | null = null, bestOverlap = 0;
  for (const w of scan.workouts) {
    if (w.activity !== 'HKWorkoutActivityTypeSwimming') continue;
    const overlap = Math.min(w.end, polarEnd * 1000) - Math.max(w.start, polarStart * 1000);
    if (overlap > bestOverlap) { best = w; bestOverlap = overlap; }
  }
  return best;
}

// FIT base types used here: [size, invalid value]
const ENUM = 0x00, UINT8 = 0x02, UINT16 = 0x84, UINT32 = 0x86;
const SIZE: Record<number, number> = { [ENUM]: 1, [UINT8]: 1, [UINT16]: 2, [UINT32]: 4 };
const INVALID: Record<number, number> = { [ENUM]: 0xff, [UINT8]: 0xff, [UINT16]: 0xffff, [UINT32]: 0xffffffff };
const MSG_ACTIVITY = 34;
const TIMER = 0, START = 0, STOP = 1, STOP_ALL = 4;

type Field = [num: number, baseType: number];

/** Definition and data messages, one local type per global message. */
class Writer {
  parts: Uint8Array[] = [];
  private defs = new Map<number, { local: number; fields: Field[] }>();

  define(gnum: number, fields: Field[]): void {
    const local = this.defs.size;
    this.defs.set(gnum, { local, fields });
    this.parts.push(encodeDefinition(local, gnum, fields.map(([n, t]) => [n, SIZE[t], t] as FieldDef)));
  }

  write(gnum: number, values: (number | undefined)[]): void {
    const { local, fields } = this.defs.get(gnum)!;
    const bytes = new Uint8Array(fields.reduce((n, [, t]) => n + SIZE[t], 1));
    const view = new DataView(bytes.buffer);
    bytes[0] = local;
    let o = 1;
    fields.forEach(([, t], i) => {
      const v = values[i] === undefined ? INVALID[t] : Math.round(values[i]!);
      if (SIZE[t] === 1) view.setUint8(o, v);
      else if (SIZE[t] === 2) view.setUint16(o, v, true);
      else view.setUint32(o, v, true);
      o += SIZE[t];
    });
    this.parts.push(bytes);
  }
}

const fitTime = (ms: number) => Math.round(ms / 1000) - FIT_EPOCH;

export function buildWatchFit(w: Workout, scan: ScanResult): Uint8Array {
  // Samples during the workout; from the device that recorded it when it has any (the
  // workout's source name can differ from the samples', e.g. heart rate written by the watch).
  const inside = (type: string) => {
    const all = (scan.samples.get(type) ?? []).filter(s => s.end >= w.start && s.start <= w.end);
    const own = all.filter(s => s.source === w.source);
    return (own.length ? own : all).sort((a, b) => a.end - b.end);
  };
  const lengths = inside(DISTANCE);
  // The watch's own wrist heart rate only (used for the clock check against the H10);
  // heart rate written by other apps (Polar Flow) is the H10's and goes the other way.
  const wristHr = (scan.samples.get(HEART_RATE) ?? []).filter(s => s.source === w.source && s.end >= w.start && s.start <= w.end);
  if (!lengths.length) throw new Error('Az exportban ehhez az úszáshoz nincs távolságadat.');

  // Swim segments (between them the watch detected a rest)
  const segments = w.events
    .filter(e => e.type === 'HKWorkoutEventTypeSegment')
    .map(e => ({ from: e.date, to: e.date + e.durationS * 1000 }))
    .sort((a, b) => a.from - b.from);
  if (!segments.length) segments.push({ from: w.start, to: w.end });

  const start = fitTime(w.start), end = fitTime(w.end);
  const f = new Writer();
  // Same order as Strava's file: everything else first, the records last
  // (mergeSwim keeps the messages before the first record and rewrites the records).
  f.define(MSG.FILE_ID, [[0, ENUM], [1, UINT16], [2, UINT16], [4, UINT32]]);
  f.write(MSG.FILE_ID, [4 /* activity */, 255 /* development */, 0, start]);

  f.define(MSG_ACTIVITY, [[253, UINT32], [0, UINT32], [1, UINT16], [2, ENUM], [3, ENUM], [4, ENUM], [5, UINT32]]);
  const local = end - new Date(w.end).getTimezoneOffset() * 60;
  f.write(MSG_ACTIVITY, [start, w.durationS * 1000, 1, 0 /* manual */, 26 /* activity */, STOP, local]);

  const total = lengths.reduce((n, s) => n + s.value, 0);
  f.define(MSG.SESSION, [[253, UINT32], [2, UINT32], [7, UINT32], [8, UINT32], [9, UINT32], [11, UINT16],
    [5, ENUM], [0, ENUM], [1, ENUM]]);
  f.write(MSG.SESSION, [end, start, w.durationS * 1000, w.durationS * 1000, total * 100,
    w.stats[ENERGY]?.sum, 5 /* swimming */, 8 /* session */, STOP]);

  // Timer events: start/stop around each segment; the rests are between them.
  f.define(MSG.EVENT, [[253, UINT32], [0, ENUM], [1, ENUM]]);
  for (const s of segments) {
    f.write(MSG.EVENT, [fitTime(s.from), TIMER, START]);
    f.write(MSG.EVENT, [fitTime(s.to), TIMER, STOP]);
  }
  f.write(MSG.EVENT, [end, TIMER, STOP_ALL]);

  // Laps: every swim segment and every rest between them.
  const distanceAt = (ms: number) => lengths.filter(s => s.end <= ms).reduce((n, s) => n + s.value, 0);
  const spans: { from: number; to: number }[] = [];
  segments.forEach((s, i) => {
    spans.push(s);
    const next = segments[i + 1];
    if (next && next.from > s.to) spans.push({ from: s.to, to: next.from });
  });
  f.define(MSG.LAP, [[253, UINT32], [2, UINT32], [7, UINT32], [8, UINT32], [9, UINT32], [0, ENUM], [1, ENUM]]);
  for (const s of spans) {
    const secs = (s.to - s.from) / 1000;
    f.write(MSG.LAP, [fitTime(s.to), fitTime(s.from), secs * 1000, secs * 1000,
      (distanceAt(s.to) - distanceAt(s.from)) * 100, 9 /* lap */, STOP]);
  }

  // Records: distance at the end of each length (cumulative), wrist heart rate (one per second).
  type Rec = { t: number; hr?: number; cm?: number };
  const recs: Rec[] = [{ t: start, cm: 0 }];
  let sum = 0;
  for (const s of lengths) { sum += s.value; recs.push({ t: fitTime(s.end), cm: sum * 100 }); }
  const seen = new Set<number>();
  for (const s of wristHr) {
    const t = fitTime(s.start);
    if (!seen.has(t)) { seen.add(t); recs.push({ t, hr: s.value }); }
  }
  recs.sort((a, b) => a.t - b.t);
  f.define(MSG.RECORD, [[253, UINT32], [3, UINT8], [5, UINT32]]);
  for (const r of recs) f.write(MSG.RECORD, [r.t, r.hr, r.cm]);

  const header = Uint8Array.from([14, 0x20, ...u16le(2132), 0, 0, 0, 0, 0x2e, 0x46, 0x49, 0x54, 0, 0]);
  return buildFile(header, concat(f.parts));
}

/** Heart rate written to Health by another app during the swim (e.g. Polar Flow for the H10):
 *  the source with the most samples, or null. */
export function externalHeartRate(w: Workout, scan: ScanResult): { source: string; samples: Sample[] } | null {
  const margin = 5 * 60_000;
  const counts = new Map<string, Sample[]>();
  for (const s of scan.samples.get(HEART_RATE) ?? []) {
    if (s.source === w.source || s.end < w.start - margin || s.start > w.end + margin) continue;
    if (!counts.has(s.source)) counts.set(s.source, []);
    counts.get(s.source)!.push(s);
  }
  let best: { source: string; samples: Sample[] } | null = null;
  for (const [source, samples] of counts) if (!best || samples.length > best.samples.length) best = { source, samples };
  // A chest strap gives a sample every second; the watch's own wrist heart rate (every ~5-7 s)
  // also ends up here when another app recorded the workout, and must not pass for a strap.
  return best && best.samples.length >= (w.end - w.start) / 3_000 ? best : null;
}

/** A heart-rate-only FIT, shaped like the H10 file from Polar Flow, from Health samples. */
export function buildHeartRateFit(samples: Sample[]): Uint8Array {
  const f = new Writer();
  const sorted = [...samples].sort((a, b) => a.start - b.start);
  f.define(MSG.FILE_ID, [[0, ENUM], [1, UINT16], [2, UINT16], [4, UINT32]]);
  f.write(MSG.FILE_ID, [4, 255, 0, fitTime(sorted[0].start)]);
  f.define(MSG.RECORD, [[253, UINT32], [3, UINT8]]);
  const seen = new Set<number>();
  for (const s of sorted) {
    const t = fitTime(s.start);
    if (!seen.has(t)) { seen.add(t); f.write(MSG.RECORD, [t, s.value]); }
  }
  const header = Uint8Array.from([14, 0x20, ...u16le(2132), 0, 0, 0, 0, 0x2e, 0x46, 0x49, 0x54, 0, 0]);
  return buildFile(header, concat(f.parts));
}

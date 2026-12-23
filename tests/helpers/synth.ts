/**
 * Synthetic FIT files shaped like the real exports (no personal data):
 * - watch: Strava "Export Original" of an Apple Watch pool swim
 *   (file_id, session, events, laps, then distance-only and HR-only records)
 * - polar: Polar Flow export (1 Hz HR records)
 */
import { concat, encodeDefinition, buildFile, u16le, u32le, MSG } from '../../src/fit/fit';

const HEADER = Uint8Array.from([14, 0x20, ...u16le(2100), 0, 0, 0, 0, ...'.FIT'.split('').map(c => c.charCodeAt(0)), 0, 0]);

export const T0 = 1165253498; // FIT timestamp (2026-12-03 17:31:38 UTC)

export interface SwimPlan {
  /** Each entry is one 25 m length: [restBeforeSeconds, swimSeconds]. */
  lengths: [number, number][];
  /** Lengths (by index) whose rest is reported by the Watch *inside* the swim (kickboard case). */
  restInsideSwim?: number[];
  /** Distance of each entry in centimetres, when not 25 m (open water). */
  stepsCm?: number[];
}

/** Build a Watch FIT plus the expected distance/timing facts. */
export function makeWatch(plan: SwimPlan) {
  const events: [number, number][] = []; // [t, type] 0=start 1=stop
  const dist: [number, number][] = [[T0, 0]];
  let t = T0, d = 0;
  events.push([T0, 0]);
  plan.lengths.forEach(([rest, swim], i) => {
    if (rest > 0) {
      if (plan.restInsideSwim?.includes(i)) {
        // Watch thinks you rested at the wall although you were kicking
        events.push([t, 1], [t + rest, 0]);
        t += rest + swim;
      } else {
        events.push([t, 1], [t + rest, 0]);
        t += rest + swim;
      }
    } else t += swim;
    d += plan.stepsCm?.[i] ?? 2500;
    dist.push([t, d]);
  });
  const end = t;
  events.push([end, 4]);

  const parts: Uint8Array[] = [];
  // file_id: type(0) u8, manufacturer(1) u16, time_created(4) u32
  parts.push(encodeDefinition(0, MSG.FILE_ID, [[0, 1, 0], [1, 2, 132], [4, 4, 134]]));
  parts.push(Uint8Array.from([0, 4, ...u16le(265), ...u32le(end)]));
  // session: timestamp, start_time(2), total_elapsed_time(7, ms), total_timer_time(8), total_distance(9), sport(5)
  parts.push(encodeDefinition(0, MSG.SESSION, [[253, 4, 134], [2, 4, 134], [7, 4, 134], [8, 4, 134], [9, 4, 134], [5, 1, 0]]));
  parts.push(Uint8Array.from([0, ...u32le(T0), ...u32le(T0), ...u32le((end - T0) * 1000), ...u32le((end - T0) * 1000), ...u32le(d), 5]));
  // events: event(0), event_type(1), timestamp
  parts.push(encodeDefinition(0, MSG.EVENT, [[0, 1, 0], [1, 1, 0], [253, 4, 134]]));
  for (const [et, typ] of events) parts.push(Uint8Array.from([0, 0, typ, ...u32le(et)]));
  // laps: one per length; start_time(2), timestamp, total_distance(9)
  parts.push(encodeDefinition(0, MSG.LAP, [[253, 4, 134], [2, 4, 134], [9, 4, 134]]));
  for (let i = 1; i < dist.length; i++) parts.push(Uint8Array.from([0, ...u32le(dist[i][0]), ...u32le(dist[i - 1][0]), ...u32le(dist[i][1] - dist[i - 1][1])]));
  // records: distance-only (local 0) and Watch wrist HR-only every 7 s (local 1)
  parts.push(encodeDefinition(0, MSG.RECORD, [[253, 4, 134], [5, 4, 134]]));
  parts.push(encodeDefinition(1, MSG.RECORD, [[253, 4, 134], [3, 1, 2]]));
  const recs: [number, Uint8Array][] = dist.map(([rt, rd]) => [rt, Uint8Array.from([0, ...u32le(rt), ...u32le(rd)])]);
  for (let rt = T0; rt <= end; rt += 7) recs.push([rt, Uint8Array.from([1, ...u32le(rt), hrAt(rt) - 4])]);
  recs.sort((a, b) => a[0] - b[0]);
  for (const [, r] of recs) parts.push(r);

  return { bytes: buildFile(HEADER, concat(parts)), end, distanceCm: d, laps: plan.lengths.length };
}

export function hrAt(t: number): number {
  return Math.round(130 + 20 * Math.sin((t - T0) / 120));
}

/** Polar H10 recording: 1 Hz HR from `from` to `to` (FIT timestamps). */
export function makePolar(from: number, to: number, skip: number[] = []) {
  const parts: Uint8Array[] = [];
  parts.push(encodeDefinition(0, MSG.FILE_ID, [[0, 1, 0], [1, 2, 132], [4, 4, 134]]));
  parts.push(Uint8Array.from([0, 4, ...u16le(123), ...u32le(to)]));
  parts.push(encodeDefinition(0, MSG.RECORD, [[253, 4, 134], [3, 1, 2]]));
  for (let t = from; t <= to; t++) if (!skip.includes(t)) parts.push(Uint8Array.from([0, ...u32le(t), hrAt(t)]));
  return buildFile(HEADER, concat(parts));
}

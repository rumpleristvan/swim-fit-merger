// Reads the parts of Apple Health export.xml that matter for workouts:
// every <Workout>, and the samples (<Record>) of selected types inside a time window.
// In the export all records come first and the workouts last, so the window cannot be
// derived from the workouts in the same pass; the caller chooses it.

import { TagScanner, attr, parseAttrs, type Tag } from './xml';
import { parseHealthDate, toBase } from './units';

export interface Sample {
  start: number;   // epoch ms
  end: number;
  value: number;   // in base unit (see units.ts)
  source: string;  // sourceName, e.g. "István Apple Watch-ja"
}

export interface WorkoutStat {
  sum?: number;
  average?: number;
  minimum?: number;
  maximum?: number;
  unit: string;    // base unit
}

export interface WorkoutEvent {
  type: string;    // e.g. HKWorkoutEventTypePause
  date: number;
  durationS: number;
}

export interface Workout {
  activity: string;   // e.g. HKWorkoutActivityTypeRunning
  source: string;
  start: number;
  end: number;
  durationS: number;  // active time, pauses excluded
  stats: Record<string, WorkoutStat>;  // key: HKQuantityTypeIdentifier...
  metadata: Record<string, string>;
  events: WorkoutEvent[];
  routeFile?: string; // e.g. /workout-routes/route_2026-12-18_6.40pm.gpx
}

export interface ScanOptions {
  types: Set<string>;  // record types to keep
  from: number;        // keep records that overlap [from, to]
  to: number;
}

export interface ScanResult {
  workouts: Workout[];
  samples: Map<string, Sample[]>;  // by record type
  window: { from: number; to: number };
}

/** Consumes export.xml as text chunks. */
export class ExportParser {
  private scanner = new TagScanner();
  private workouts: Workout[] = [];
  private samples = new Map<string, Sample[]>();
  private current: Workout | null = null;
  private depth = 0;  // nesting below the current <Workout>

  constructor(private opts: ScanOptions) {}

  push(text: string): void {
    this.scanner.push(text, tag => this.onTag(tag));
  }

  result(): ScanResult {
    return { workouts: this.workouts, samples: this.samples, window: { from: this.opts.from, to: this.opts.to } };
  }

  private onTag(tag: Tag): void {
    if (tag.name === 'Record') { if (!tag.closing) this.onRecord(tag.attrText); return; }
    if (tag.name === 'Workout') {
      if (tag.closing) { this.current = null; return; }
      const w = newWorkout(tag.attrText);
      this.workouts.push(w);
      this.current = tag.selfClosing ? null : w;
      this.depth = 0;
      return;
    }
    const w = this.current;
    if (!w) return;
    // Statistics and events directly under <Workout>; newer exports repeat them inside
    // <WorkoutActivity> for each activity, which would count them twice.
    if (tag.closing) { this.depth--; return; }
    if (this.depth === 0) {
      const a = parseAttrs(tag.attrText);
      if (tag.name === 'WorkoutStatistics') w.stats[a.type] = toStat(a);
      else if (tag.name === 'MetadataEntry') w.metadata[a.key] = a.value;
      else if (tag.name === 'WorkoutEvent') w.events.push(toEvent(a));
    }
    if (tag.name === 'FileReference') w.routeFile = parseAttrs(tag.attrText).path;
    if (!tag.selfClosing) this.depth++;
  }

  private onRecord(attrText: string): void {
    const type = attr(attrText, 'type');
    if (!type || !this.opts.types.has(type)) return;
    const start = parseHealthDate(attr(attrText, 'startDate') ?? '');
    const end = parseHealthDate(attr(attrText, 'endDate') ?? '');
    if (!(end >= this.opts.from && start <= this.opts.to)) return;
    const raw = Number(attr(attrText, 'value'));
    if (!Number.isFinite(raw)) return;
    const { value } = toBase(raw, attr(attrText, 'unit') ?? '');
    let list = this.samples.get(type);
    if (!list) this.samples.set(type, list = []);
    list.push({ start, end, value, source: attr(attrText, 'sourceName') ?? '' });
  }
}

function newWorkout(attrText: string): Workout {
  const a = parseAttrs(attrText);
  const start = parseHealthDate(a.startDate), end = parseHealthDate(a.endDate);
  const dur = a.duration ? toBase(Number(a.duration), a.durationUnit ?? 'min').value : (end - start) / 1000;
  const w: Workout = {
    activity: a.workoutActivityType, source: a.sourceName ?? '', start, end, durationS: dur,
    stats: {}, metadata: {}, events: [],
  };
  // Older exports keep totals as attributes instead of <WorkoutStatistics>.
  if (a.totalDistance)
    w.stats.HKQuantityTypeIdentifierDistanceWalkingRunning = toStat({ sum: a.totalDistance, unit: a.totalDistanceUnit });
  if (a.totalEnergyBurned)
    w.stats.HKQuantityTypeIdentifierActiveEnergyBurned = toStat({ sum: a.totalEnergyBurned, unit: a.totalEnergyBurnedUnit });
  return w;
}

function toStat(a: Record<string, string>): WorkoutStat {
  const stat: WorkoutStat = { unit: toBase(1, a.unit ?? '').unit };
  for (const k of ['sum', 'average', 'minimum', 'maximum'] as const)
    if (a[k] !== undefined) stat[k] = toBase(Number(a[k]), a.unit ?? '').value;
  return stat;
}

function toEvent(a: Record<string, string>): WorkoutEvent {
  return {
    type: a.type,
    date: parseHealthDate(a.date),
    durationS: a.duration ? toBase(Number(a.duration), a.durationUnit ?? 'min').value : 0,
  };
}

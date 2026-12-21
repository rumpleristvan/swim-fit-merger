// A synthetic Apple Health export.xml with one pool swim, structured like a real one:
// segment events (swimming between rests), a DistanceSwimming sample per 25 m length,
// and heart rate written by Polar Flow once a second.

const WATCH = 'István Apple Watch-ja';
const Q = 'HKQuantityTypeIdentifier';

export const SWIM_START = Date.UTC(2026, 11, 3, 17, 30, 0);  // 18:30 local

function hd(ms: number): string {
  const d = new Date(ms + 3600_000).toISOString();
  return `${d.slice(0, 10)} ${d.slice(11, 19)} +0100`;
}

/** Three sets of 4 × 25 m at 40 s per length, with 60 s rests between them. */
export function syntheticSwimExport(withPolarFlow = true): string {
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<HealthData locale="hu_HU">'];
  const segments: [number, number][] = [];
  let t = SWIM_START;
  for (let set = 0; set < 3; set++) {
    const from = t;
    for (let l = 0; l < 4; l++) {
      lines.push(` <Record type="${Q}DistanceSwimming" sourceName="${WATCH}" unit="m" startDate="${hd(t)}" endDate="${hd(t + 40_000)}" value="25"/>`);
      t += 40_000;
    }
    segments.push([from, t]);
    if (set < 2) t += 60_000;
  }
  const end = t;
  if (withPolarFlow)
    for (let s = SWIM_START - 60_000; s <= end + 60_000; s += 1000)
      lines.push(` <Record type="${Q}HeartRate" sourceName="Polar Flow" unit="count/min" startDate="${hd(s)}" endDate="${hd(s)}" value="${130 + ((s / 1000) % 20)}"/>`);
  lines.push(` <Workout workoutActivityType="HKWorkoutActivityTypeSwimming" duration="${(end - SWIM_START) / 60000}" durationUnit="min" sourceName="${WATCH}" startDate="${hd(SWIM_START)}" endDate="${hd(end)}">`);
  lines.push('  <MetadataEntry key="HKLapLength" value="25 m"/>');
  for (const [from, to] of segments)
    lines.push(`  <WorkoutEvent type="HKWorkoutEventTypeSegment" date="${hd(from)}" duration="${(to - from) / 60000}" durationUnit="min"/>`);
  lines.push(`  <WorkoutStatistics type="${Q}DistanceSwimming" startDate="${hd(SWIM_START)}" endDate="${hd(end)}" sum="300" unit="m"/>`);
  lines.push(' </Workout>', '</HealthData>');
  return lines.join('\n') + '\n';
}

// Health export values carry the user's display units (km or mi, km/hr, cm, ms ...).
// Everything is converted to one base unit per dimension: m, m/s, s, kcal.

const FACTORS: Record<string, [number, string]> = {
  // length
  m: [1, 'm'], km: [1000, 'm'], cm: [0.01, 'm'], mm: [0.001, 'm'],
  mi: [1609.344, 'm'], yd: [0.9144, 'm'], ft: [0.3048, 'm'], in: [0.0254, 'm'],
  // speed
  'm/s': [1, 'm/s'], 'km/hr': [1 / 3.6, 'm/s'], 'km/h': [1 / 3.6, 'm/s'], 'mi/hr': [1609.344 / 3600, 'm/s'],
  // time
  s: [1, 's'], ms: [0.001, 's'], min: [60, 's'], hr: [3600, 's'],
  // energy
  kcal: [1, 'kcal'], Cal: [1, 'kcal'], kJ: [1 / 4.184, 'kcal'],
};

export function toBase(value: number, unit: string): { value: number; unit: string } {
  const f = FACTORS[unit];
  return f ? { value: value * f[0], unit: f[1] } : { value, unit };
}

/** "2026-12-18 18:40:12 +0100" → epoch milliseconds. */
export function parseHealthDate(s: string): number {
  // → 2026-12-18T18:40:12+01:00, which Date.parse reads everywhere
  return Date.parse(`${s.slice(0, 10)}T${s.slice(11, 19)}${s.slice(20, 23)}:${s.slice(23, 25)}`);
}

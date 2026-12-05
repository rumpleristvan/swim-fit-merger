/**
 * Minimal FIT reader/writer.
 *
 * Reads every message of a FIT file and keeps its raw bytes, so a file can be
 * written back byte-for-byte except for the parts we deliberately change.
 * Only uncompressed record headers are supported (Strava and Polar exports use them).
 */

export const FIT_EPOCH = 631065600; // 1989-12-31T00:00:00Z in Unix seconds

export const MSG = { FILE_ID: 0, SESSION: 18, LAP: 19, RECORD: 20, EVENT: 21 } as const;

export const INVALID_U32 = 0xffffffff;

export class FitError extends Error {}

export type FieldDef = [num: number, size: number, baseType: number];

export interface DefMessage {
  kind: 'def';
  local: number;
  arch: number;
  littleEndian: boolean;
  gnum: number;
  fields: FieldDef[];
  devfields: FieldDef[];
  raw: Uint8Array;
}

export interface DataMessage {
  kind: 'data';
  local: number;
  gnum: number;
  defn: DefMessage;
  raw: Uint8Array;
  /** Decoded numeric values by field number (only fixed-size numeric fields). */
  vals: Record<number, number>;
}

export type FitMessage = DefMessage | DataMessage;

export interface FitFile {
  header: Uint8Array;
  msgs: FitMessage[];
}

type Reader = 'u8' | 'i8' | 'u16' | 'i16' | 'u32' | 'i32' | 'f32' | 'f64';
const BASE_TYPES: Record<number, [Reader, number]> = {
  0x00: ['u8', 1], 0x01: ['i8', 1], 0x02: ['u8', 1], 0x0a: ['u8', 1], 0x0d: ['u8', 1],
  0x83: ['i16', 2], 0x84: ['u16', 2], 0x8b: ['u16', 2],
  0x85: ['i32', 4], 0x86: ['u32', 4], 0x8c: ['u32', 4], 0x88: ['f32', 4], 0x89: ['f64', 8],
};

const CRC_TABLE = [0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401,
  0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400];

/** FIT CRC-16. Running it over a whole file including its trailing CRC yields 0. */
export function crc16(bytes: Uint8Array, crc = 0): number {
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    let tmp = CRC_TABLE[crc & 0xf];
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ tmp ^ CRC_TABLE[b & 0xf];
    tmp = CRC_TABLE[crc & 0xf];
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ tmp ^ CRC_TABLE[(b >> 4) & 0xf];
  }
  return crc;
}

function readValue(dv: DataView, off: number, reader: Reader, le: boolean): number {
  switch (reader) {
    case 'u8': return dv.getUint8(off);
    case 'i8': return dv.getInt8(off);
    case 'u16': return dv.getUint16(off, le);
    case 'i16': return dv.getInt16(off, le);
    case 'u32': return dv.getUint32(off, le);
    case 'i32': return dv.getInt32(off, le);
    case 'f32': return dv.getFloat32(off, le);
    case 'f64': return dv.getFloat64(off, le);
  }
}

export function parseFit(buf: Uint8Array): FitFile {
  if (buf.length < 14) throw new FitError('A fájl túl rövid, nem FIT fájl.');
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const hsize = buf[0];
  const sig = String.fromCharCode(buf[8], buf[9], buf[10], buf[11]);
  if (sig !== '.FIT') throw new FitError('Nem FIT fájl (hiányzó .FIT aláírás).');
  const dsize = dv.getUint32(4, true);
  if (hsize + dsize + 2 > buf.length) throw new FitError('A FIT fájl csonka.');
  if (crc16(buf.subarray(0, hsize + dsize + 2)) !== 0) throw new FitError('Hibás CRC: a fájl sérült.');

  const header = buf.slice(0, hsize);
  const defs: Record<number, DefMessage> = {};
  const msgs: FitMessage[] = [];
  let pos = hsize;
  const end = hsize + dsize;
  while (pos < end) {
    const h = buf[pos];
    if (h & 0x80) throw new FitError('Tömörített időbélyeg-fejléc: nem támogatott.');
    const local = h & 0x0f;
    if (h & 0x40) {
      const hasDev = !!(h & 0x20);
      const arch = buf[pos + 2];
      const le = arch === 0;
      const gnum = dv.getUint16(pos + 3, le);
      const n = buf[pos + 5];
      const fields: FieldDef[] = [];
      for (let i = 0; i < n; i++) fields.push([buf[pos + 6 + 3 * i], buf[pos + 7 + 3 * i], buf[pos + 8 + 3 * i]]);
      let p = pos + 6 + 3 * n;
      const devfields: FieldDef[] = [];
      if (hasDev) {
        const nd = buf[p];
        for (let i = 0; i < nd; i++) devfields.push([buf[p + 1 + 3 * i], buf[p + 2 + 3 * i], buf[p + 3 + 3 * i]]);
        p = p + 1 + 3 * nd;
      }
      const d: DefMessage = { kind: 'def', local, arch, littleEndian: le, gnum, fields, devfields, raw: buf.slice(pos, p) };
      defs[local] = d;
      msgs.push(d);
      pos = p;
    } else {
      const d = defs[local];
      if (!d) throw new FitError('Definíció nélküli adatüzenet.');
      let size = 0;
      for (const f of d.fields) size += f[1];
      for (const f of d.devfields) size += f[1];
      const raw = buf.slice(pos, pos + 1 + size);
      const rdv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
      const vals: Record<number, number> = {};
      let off = 1;
      for (const [num, sz, bt] of d.fields) {
        const t = BASE_TYPES[bt];
        if (t && t[1] === sz) vals[num] = readValue(rdv, off, t[0], d.littleEndian);
        off += sz;
      }
      msgs.push({ kind: 'data', local, gnum: d.gnum, defn: d, raw, vals });
      pos += 1 + size;
    }
  }
  return { header, msgs };
}

export const dataMessages = (msgs: FitMessage[], gnum: number): DataMessage[] =>
  msgs.filter((m): m is DataMessage => m.kind === 'data' && m.gnum === gnum);

// ---- writing helpers ----

export const u16le = (v: number): number[] => [v & 0xff, (v >> 8) & 0xff];
export const u32le = (v: number): number[] => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];

export function concat(parts: Uint8Array[]): Uint8Array {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** Little-endian definition message without developer fields. */
export function encodeDefinition(local: number, gnum: number, fields: FieldDef[]): Uint8Array {
  return Uint8Array.from([0x40 | local, 0, 0, ...u16le(gnum), fields.length, ...fields.flat()]);
}

/** Re-encode an existing definition with extra (normal) fields appended before its developer fields. */
export function encodeDefinitionWith(defn: DefMessage, extra: FieldDef[]): Uint8Array {
  const h = 0x40 | defn.local | (defn.devfields.length ? 0x20 : 0);
  const all = defn.fields.concat(extra);
  const arr = [h, 0, 0, ...u16le(defn.gnum), all.length, ...all.flat()];
  if (defn.devfields.length) arr.push(defn.devfields.length, ...defn.devfields.flat());
  return Uint8Array.from(arr);
}

export function fieldOffset(defn: DefMessage, num: number): number | null {
  let off = 1;
  for (const [n, sz] of defn.fields) {
    if (n === num) return off;
    off += sz;
  }
  return null;
}

/** Wrap data messages with a header (copied from `template`) and a trailing CRC. */
export function buildFile(template: Uint8Array, body: Uint8Array): Uint8Array {
  const hdr = template.slice();
  const hdv = new DataView(hdr.buffer);
  hdv.setUint32(4, body.length, true);
  if (hdr.length === 14) hdv.setUint16(12, crc16(hdr.subarray(0, 12)), true);
  const noCrc = concat([hdr, body]);
  return concat([noCrc, Uint8Array.from(u16le(crc16(noCrc)))]);
}

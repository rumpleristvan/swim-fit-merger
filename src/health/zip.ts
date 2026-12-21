// Minimal ZIP reader for one large entry. The central directory at the end of the file
// gives each entry's exact position and size, so nothing has to be guessed while streaming
// (the Health export writes sizes after the data, which streaming unzippers must search for).
// Decompression uses the browser's own DecompressionStream.

export interface ZipEntry {
  name: string;
  method: number;          // 0 stored, 8 deflate
  compressedSize: number;
  size: number;
  localOffset: number;     // offset of the local file header
}

const EOCD = 0x06054b50, EOCD64_LOCATOR = 0x07064b50, CENTRAL = 0x02014b50, LOCAL = 0x04034b50;
const MAX32 = 0xffffffff;

export async function listZip(file: Blob): Promise<ZipEntry[]> {
  // End of central directory: in the last 22 bytes + up to 64 KiB of comment.
  const tailStart = Math.max(0, file.size - 22 - 0xffff);
  const tail = await view(file, tailStart, file.size);
  let at = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === EOCD) { at = i; break; }
  if (at < 0) throw new Error('Nem ZIP-fájl, vagy sérült (hiányzik a tartalomjegyzéke).');

  let count = tail.getUint16(at + 10, true);
  let cdSize = tail.getUint32(at + 12, true);
  let cdOffset = tail.getUint32(at + 16, true);
  if (cdOffset === MAX32 || cdSize === MAX32 || count === 0xffff) {
    // ZIP64: the locator just before the EOCD points to the ZIP64 end record.
    const loc = at - 20;
    if (loc < 0 || tail.getUint32(loc, true) !== EOCD64_LOCATOR) throw new Error('Sérült ZIP64-fájl.');
    const recAt = u64(tail, loc + 8);
    const rec = await view(file, recAt, recAt + 56);
    count = u64(rec, 32);
    cdSize = u64(rec, 40);
    cdOffset = u64(rec, 48);
  }

  const cd = await view(file, cdOffset, cdOffset + cdSize);
  const entries: ZipEntry[] = [];
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (cd.getUint32(p, true) !== CENTRAL) throw new Error('Sérült ZIP-tartalomjegyzék.');
    const nameLen = cd.getUint16(p + 28, true), extraLen = cd.getUint16(p + 30, true), commentLen = cd.getUint16(p + 32, true);
    const e: ZipEntry = {
      name: new TextDecoder().decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen)),
      method: cd.getUint16(p + 10, true),
      compressedSize: cd.getUint32(p + 20, true),
      size: cd.getUint32(p + 24, true),
      localOffset: cd.getUint32(p + 42, true),
    };
    readZip64Extra(cd, p + 46 + nameLen, extraLen, e);
    entries.push(e);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/** The entry's uncompressed bytes as a stream; onRead reports compressed bytes read. */
export async function entryStream(file: Blob, e: ZipEntry, onRead?: (bytes: number) => void): Promise<ReadableStream<Uint8Array>> {
  const local = await view(file, e.localOffset, e.localOffset + 30);
  if (local.getUint32(0, true) !== LOCAL) throw new Error('Sérült ZIP-fájl.');
  const dataStart = e.localOffset + 30 + local.getUint16(26, true) + local.getUint16(28, true);

  let read = 0;
  const counted = file.slice(dataStart, dataStart + e.compressedSize).stream().pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, out) { read += chunk.length; onRead?.(read); out.enqueue(chunk); },
    }));
  if (e.method === 0) return counted;
  if (e.method === 8) return counted.pipeThrough(new DecompressionStream('deflate-raw') as unknown as TransformStream<Uint8Array, Uint8Array>);
  throw new Error(`Ismeretlen tömörítés a ZIP-ben (${e.method}).`);
}

/** ZIP64 extra field: 64-bit values for the fields set to 0xFFFFFFFF, in this order. */
function readZip64Extra(v: DataView, start: number, len: number, e: ZipEntry): void {
  for (let p = start; p + 4 <= start + len;) {
    const id = v.getUint16(p, true), size = v.getUint16(p + 2, true);
    if (id === 0x0001) {
      let q = p + 4;
      if (e.size === MAX32) { e.size = u64(v, q); q += 8; }
      if (e.compressedSize === MAX32) { e.compressedSize = u64(v, q); q += 8; }
      if (e.localOffset === MAX32) e.localOffset = u64(v, q);
    }
    p += 4 + size;
  }
}

async function view(file: Blob, start: number, end: number): Promise<DataView> {
  return new DataView(await file.slice(start, end).arrayBuffer());
}

function u64(v: DataView, at: number): number {
  return v.getUint32(at, true) + v.getUint32(at + 4, true) * 2 ** 32;
}

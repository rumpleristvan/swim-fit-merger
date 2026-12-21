// Streams an Apple Health export from disk: either the ZIP as exported from the iPhone,
// or export.xml itself (macOS unpacks the ZIP on double-click). Nothing is held in memory
// except what ExportParser keeps.

import { ExportParser, type ScanOptions, type ScanResult } from './export';
import { entryStream, listZip } from './zip';

export type Progress = (readBytes: number, totalBytes: number) => void;

export async function readExport(file: Blob, opts: ScanOptions, onProgress?: Progress): Promise<ScanResult> {
  let stream: ReadableStream<Uint8Array>;
  if (await isZip(file)) {
    const entry = (await listZip(file))
      .filter(e => isExportXml(e.name))
      .sort((a, b) => b.size - a.size)[0];
    if (!entry) throw new Error('A ZIP-ben nincs export.xml. Biztosan az Egészség app exportja?');
    stream = await entryStream(file, entry, read => onProgress?.(read, entry.compressedSize));
  } else {
    let read = 0;
    stream = file.stream().pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, out) { read += chunk.length; onProgress?.(read, file.size); out.enqueue(chunk); },
    }));
  }

  const parser = new ExportParser(opts);
  const decoder = new TextDecoder('utf-8');
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parser.push(decoder.decode(value, { stream: true }));
  }
  parser.push(decoder.decode());
  return parser.result();
}

async function isZip(file: Blob): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  return head[0] === 0x50 && head[1] === 0x4b;  // "PK"
}

/** apple_health_export/export.xml; the name is localised in some languages
 *  (Hungarian: exportálás.xml), and export_cda.xml (clinical documents) sits next to it. */
export function isExportXml(path: string): boolean {
  const parts = path.split('/');
  const name = parts[parts.length - 1].toLowerCase();
  return parts.length <= 2 && name.endsWith('.xml') && !name.includes('cda');
}


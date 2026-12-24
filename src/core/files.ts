import { configure, BlobReader, BlobWriter, ZipReader, type FileEntry } from '@zip.js/zip.js/lib/zip-core-native.js';
import { baseName, classify, isJunk, mimeType, missingParts, parsePart, withoutCopyNumber } from './names.ts';
import { dosTimeToUtc } from './time.ts';
import type { FileRecord, InputFile, Problem, TimeSource } from './types.ts';

// Wij draaien zelf al in een worker, en de browser kan deflate zonder wasm uitpakken.
configure({ useWebWorkers: false, useCompressionStream: true });

interface Stored {
  record: FileRecord;
  crc: number | null;
  /** Direct te lezen, zonder uitpakken. */
  stored: boolean;
  read(): Promise<Blob>;
}

export interface FileIndex {
  files: FileRecord[];
  problems: Problem[];
  duplicates: number;
  /** Pakt één bestand uit, pas op het moment dat het nodig is. */
  read(id: number): Promise<Blob>;
  /** Waar als een stukje lezen kan zonder het hele bestand uit te pakken. */
  isStored(id: number): boolean;
}

export interface Hooks {
  signal?: AbortSignal | undefined;
  onProgress?: ((done: number, total: number) => void) | undefined;
}

const isZip = (name: string) => /\.zip$/i.test(name);

export async function indexFiles(inputs: InputFile[], { signal, onProgress }: Hooks = {}): Promise<FileIndex> {
  const problems: Problem[] = [];
  const byName = new Map<string, Stored[]>();
  const parts = new Map<string, Set<number>>();
  const addPart = (name: string) => {
    const found = parsePart(name);
    if (found) parts.set(found.exportId, (parts.get(found.exportId) ?? new Set()).add(found.part));
  };
  let nextId = 0;
  let duplicates = 0;

  const add = async (path: string, size: number, mtime: number | null, source: TimeSource,
    crc: number | null, stored: boolean, read: () => Promise<Blob>) => {
    const key = `${withoutCopyNumber(baseName(path))}|${size}`;
    const twins = byName.get(key) ?? [];
    const item: Stored = {
      record: { id: nextId, key, name: baseName(path), path, size, ...classify(path), mtime, mtimeSource: source },
      crc, stored, read,
    };
    for (const twin of twins) {
      if (await same(twin, item)) {
        duplicates++;
        // Zonder " (2)" is het de naam uit de export.
        if (item.record.name.length < twin.record.name.length) Object.assign(twin.record, { name: item.record.name, path });
        // Een tijd uit een zip is meer waard dan die van een uitgepakt bestand.
        if (twin.record.mtimeSource === 'folder' && source !== 'folder') {
          Object.assign(twin.record, { mtime, mtimeSource: source });
        } else if (source === 'folder' && twin.record.mtimeSource === 'folder' && mtime !== null) {
          // Kopiëren of uitpakken kan een tijd alleen later maken, dus de oudste is de echte.
          twin.record.mtime = Math.min(mtime, twin.record.mtime ?? mtime);
        }
        return;
      }
    }
    nextId++;
    byName.set(key, [...twins, item]);
  };

  let done = 0;
  for (const { file, path } of inputs) {
    signal?.throwIfAborted();
    if (isJunk(path)) {
      // overslaan
    } else if (isZip(file.name)) {
      addPart(file.name);
      try {
        await indexZip(file, add, signal);
      } catch (error) {
        signal?.throwIfAborted();
        const encrypted = error instanceof ZipEncrypted;
        problems.push({ code: encrypted ? 'zip-encrypted' : 'zip-unreadable', detail: file.name });
      }
    } else {
      // Uitgepakte delen heten vaak nog naar hun zip.
      for (const folder of path.split('/').slice(0, -1)) addPart(folder);
      await add(path, file.size, file.lastModified || null, 'folder', null, true,
        async () => file.slice(0, file.size, mimeType(file.name)));
    }
    onProgress?.(++done, inputs.length);
  }

  for (const [exportId, numbers] of parts) {
    const missing = missingParts([...numbers]);
    if (missing.length) problems.push({ code: 'parts-missing', detail: `mydata~${exportId}: ${missing.join(', ')}` });
  }
  if (parts.size > 1) problems.push({ code: 'several-exports', detail: [...parts.keys()].join(', ') });

  const stored: Stored[] = [];
  for (const group of byName.values()) {
    // Zelfde naam en grootte maar andere inhoud: de controlesom maakt de sleutel uniek.
    if (group.length > 1) for (const item of group) item.record.key += `|${(await checksum(item)).toString(16)}`;
    stored.push(...group);
  }
  const byId = new Map(stored.map(item => [item.record.id, item]));
  return {
    files: stored.map(item => item.record).sort((a, b) => a.id - b.id),
    problems,
    duplicates,
    isStored: id => byId.get(id)?.stored ?? false,
    read: async id => {
      const item = byId.get(id);
      if (!item) throw new Error(`Onbekend bestand: ${id}`);
      return item.read();
    },
  };
}

class ZipEncrypted extends Error {}

type Add = (path: string, size: number, mtime: number | null, source: TimeSource,
  crc: number | null, stored: boolean, read: () => Promise<Blob>) => Promise<void>;

async function indexZip(file: File, add: Add, signal?: AbortSignal): Promise<void> {
  const reader = new ZipReader(new BlobReader(file), { strictness: 'tolerant' });
  let encrypted = false;
  for await (const entry of reader.getEntriesGenerator()) {
    signal?.throwIfAborted();
    if (entry.directory || isJunk(entry.filename)) continue;
    if (entry.encrypted) { encrypted = true; continue; }
    const { mtime, source } = entryTime(entry);
    await add(entry.filename, entry.uncompressedSize, mtime, source, entry.crc32 ?? null, entry.compressionMethod === 0, () => readEntry(file, entry));
  }
  if (encrypted) throw new ZipEncrypted();
}

function entryTime(entry: FileEntry): { mtime: number | null; source: TimeSource } {
  const exact = entry.extraFieldExtendedTimestamp?.lastModDate ?? entry.extraFieldNTFS?.lastModDate;
  if (exact && exact.getTime() > 0) return { mtime: exact.getTime(), source: 'zip-utc' };
  return { mtime: dosTimeToUtc(Number(entry.rawLastModDate)), source: 'zip-dos' };
}

async function readEntry(zip: File, entry: FileEntry): Promise<Blob> {
  const type = mimeType(entry.filename);
  if (entry.compressionMethod === 0) {
    // Niet gecomprimeerd: verwijs naar het stuk van de zip zelf, zonder iets te kopiëren.
    const header = new DataView(await zip.slice(entry.offset, entry.offset + 30).arrayBuffer());
    if (header.byteLength === 30 && header.getUint32(0, true) === 0x04034b50) {
      const start = entry.offset + 30 + header.getUint16(26, true) + header.getUint16(28, true);
      if (start + entry.uncompressedSize <= zip.size) return zip.slice(start, start + entry.uncompressedSize, type);
    }
  }
  return entry.getData(new BlobWriter(type), { checkSignature: true });
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
  return n;
});

/** Twee losse bestanden vergelijken gaat veel vlugger dan van allebei een controlesom maken. */
async function same(a: Stored, b: Stored): Promise<boolean> {
  if (a.crc !== null || b.crc !== null) return await checksum(a) === await checksum(b);
  const [left, right] = await Promise.all([a.read(), b.read()]);
  if (left.size !== right.size) return false;
  const STEP = 2 ** 22;
  for (let at = 0; at < left.size; at += STEP) {
    const [x, y] = await Promise.all([left, right].map(blob => blob.slice(at, at + STEP).arrayBuffer())) as [ArrayBuffer, ArrayBuffer];
    if (x.byteLength !== y.byteLength) return false;
    // Per vier bytes, en de laatste paar los.
    const words = x.byteLength >> 2;
    const [p, q] = [new Uint32Array(x, 0, words), new Uint32Array(y, 0, words)];
    for (let i = 0; i < words; i++) if (p[i] !== q[i]) return false;
    const [r, s] = [new Uint8Array(x, words * 4), new Uint8Array(y, words * 4)];
    for (let i = 0; i < r.length; i++) if (r[i] !== s[i]) return false;
  }
  return true;
}

async function checksum(item: Stored): Promise<number> {
  if (item.crc !== null) return item.crc;
  let crc = -1;
  const reader = (await item.read()).stream().getReader();
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    for (const byte of chunk.value) crc = CRC_TABLE[(crc ^ byte) & 255]! ^ (crc >>> 8);
  }
  return item.crc = (crc ^ -1) >>> 0;
}

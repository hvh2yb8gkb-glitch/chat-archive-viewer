import type { MediaType } from './types.ts';

const ascii = (view: DataView, at: number, length: number) => {
  let out = '';
  for (let i = 0; i < length; i++) out += String.fromCharCode(view.getUint8(at + i));
  return out;
};

const load = async (blob: Blob, from: number, to: number) => new DataView(await blob.slice(from, to).arrayBuffer());

/** Grootte van een blok met uitleg over de sporen. Groter dan dit is geen normale mp4. */
const MAX_MOOV = 2 ** 26;

/**
 * Kijkt of een mp4 beeld bevat of alleen geluid. Leest alleen de blokkoppen en het
 * `moov`-blok, niet het filmpje zelf. Geeft null als dat niet te bepalen is.
 */
export async function probeMp4(blob: Blob): Promise<Extract<MediaType, 'video' | 'audio'> | null> {
  for (let at = 0, boxes = 0; at + 8 <= blob.size && boxes < 10_000; boxes++) {
    const head = await load(blob, at, at + 16);
    let size = head.getUint32(0);
    let start = 8;
    if (size === 1 && head.byteLength === 16) { size = Number(head.getBigUint64(8)); start = 16; }
    if (size === 0) size = blob.size - at;
    if (size < start) return null;
    if (ascii(head, 4, 4) === 'moov') {
      if (size > MAX_MOOV) return null;
      const handlers = handlerTypes(await load(blob, at + start, at + size));
      return handlers.includes('vide') ? 'video' : handlers.includes('soun') ? 'audio' : null;
    }
    at += size;
  }
  return null;
}

function handlerTypes(view: DataView): string[] {
  const found: string[] = [];
  const visit = (at: number, end: number) => {
    while (at + 8 <= end) {
      const size = view.getUint32(at);
      if (size < 8 || at + size > end) return;
      const type = ascii(view, at + 4, 4);
      if (type === 'trak' || type === 'mdia') visit(at + 8, at + size);
      if (type === 'hdlr' && size >= 20) found.push(ascii(view, at + 16, 4));
      at += size;
    }
  };
  visit(0, view.byteLength);
  return found;
}

/** Leest de opnamedag (JJJJ-MM-DD) uit een JPEG. EXIF kent geen tijdzone, dus geen tijdstip. */
export async function exifDay(blob: Blob): Promise<string | null> {
  try {
    const view = await load(blob, 0, 2 ** 17);
    if (view.getUint16(0) !== 0xffd8) return null;
    for (let at = 2; view.getUint8(at) === 0xff && view.getUint8(at + 1) !== 0xda; at += 2 + view.getUint16(at + 2)) {
      if (view.getUint8(at + 1) === 0xe1 && ascii(view, at + 4, 4) === 'Exif') return tiffDay(view, at + 10);
    }
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
  }
  return null;
}

function tiffDay(view: DataView, base: number): string | null {
  const little = view.getUint16(base) === 0x4949;
  const u16 = (at: number) => view.getUint16(base + at, little);
  const u32 = (at: number) => view.getUint32(base + at, little);
  const find = (directory: number, tag: number): number | null => {
    for (let i = 0; i < u16(directory); i++) {
      const at = directory + 2 + i * 12;
      if (u16(at) === tag) return u32(at + 8);
    }
    return null;
  };
  const main = u32(4);
  const details = find(main, 0x8769);
  const value = (details === null ? null : find(details, 0x9003)) ?? find(main, 0x0132);
  const m = value === null ? null : /^(\d{4}):(\d{2}):(\d{2}) /.exec(ascii(view, base + value, 19));
  return m && Number(m[1]) ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

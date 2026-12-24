import { crc32, deflateRawSync } from 'node:zlib';

export interface ZipEntry {
  name: string;
  data: Buffer;
  /** Tijd in UTC. */
  mtime: number;
  /** Zet ook het extra tijdveld in UTC (0x5455). */
  exactTime?: boolean;
  compress?: boolean;
  /** Vult de inhoud aan met zoveel nullen, zonder ze te maken. Voor tests met enorme zips. */
  zeros?: number;
}

export interface Segment { offset: number; bytes: Buffer }

function dosTime(ms: number): [time: number, date: number] {
  const d = new Date(ms);
  return [
    d.getUTCHours() << 11 | d.getUTCMinutes() << 5 | d.getUTCSeconds() >> 1,
    (d.getUTCFullYear() - 1980) << 9 | (d.getUTCMonth() + 1) << 5 | d.getUTCDate(),
  ];
}

/**
 * Bepaalt de opbouw van een zip als losse stukken. Een eigen schrijver, zodat we de
 * tijdvelden en ZIP64 precies in de hand hebben en onze lezer niet zichzelf test.
 */
export function layoutZip(entries: ZipEntry[], forceZip64 = false): { segments: Segment[]; size: number } {
  const segments: Segment[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  const push = (bytes: Buffer) => { segments.push({ offset, bytes }); offset += bytes.length; };

  for (const { name, data, mtime, exactTime, compress, zeros = 0 } of entries) {
    const filename = Buffer.from(name);
    const body = compress ? deflateRawSync(data) : data;
    const crc = zeros ? 0 : crc32(data);
    const packed = body.length + zeros;
    const full = data.length + zeros;
    const start = offset;
    const big = forceZip64 || packed >= 0xffffffff || start >= 0xffffffff;
    const [time, date] = dosTime(mtime);

    const stamp = Buffer.alloc(exactTime ? 9 : 0);
    if (exactTime) {
      stamp.writeUInt16LE(0x5455, 0);
      stamp.writeUInt16LE(5, 2);
      stamp.writeUInt8(1, 4);
      stamp.writeInt32LE(Math.floor(mtime / 1000), 5);
    }
    const wide = (withOffset: boolean) => {
      if (!big) return Buffer.alloc(0);
      const extra = Buffer.alloc(withOffset ? 28 : 20);
      extra.writeUInt16LE(1, 0);
      extra.writeUInt16LE(extra.length - 4, 2);
      extra.writeBigUInt64LE(BigInt(full), 4);
      extra.writeBigUInt64LE(BigInt(packed), 12);
      if (withOffset) extra.writeBigUInt64LE(BigInt(start), 20);
      return extra;
    };
    const shared = (extra: Buffer) => {
      const h = Buffer.alloc(26);
      h.writeUInt16LE(big ? 45 : 20, 0);
      h.writeUInt16LE(0x800, 2);
      h.writeUInt16LE(compress ? 8 : 0, 4);
      h.writeUInt16LE(time, 6);
      h.writeUInt16LE(date, 8);
      h.writeUInt32LE(crc, 10);
      h.writeUInt32LE(big ? 0xffffffff : packed, 14);
      h.writeUInt32LE(big ? 0xffffffff : full, 18);
      h.writeUInt16LE(filename.length, 22);
      h.writeUInt16LE(extra.length, 24);
      return h;
    };

    const localExtra = Buffer.concat([wide(false), stamp]);
    push(Buffer.concat([Buffer.from('PK\x03\x04'), shared(localExtra), filename, localExtra, body]));
    offset += zeros;

    const centralExtra = Buffer.concat([wide(true), stamp]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(big ? 0xffffffff : start, 10);
    central.push(Buffer.concat([Buffer.from('PK\x01\x02\x2d\x00'), shared(centralExtra), tail, filename, centralExtra]));
  }

  const directory = Buffer.concat(central);
  const at = offset;
  push(directory);
  const wideEnd = forceZip64 || at >= 0xffffffff || entries.length >= 0xffff;
  if (wideEnd) {
    const record = Buffer.alloc(76);
    record.write('PK\x06\x06', 0, 'latin1');
    record.writeBigUInt64LE(44n, 4);
    record.writeUInt16LE(45, 12);
    record.writeUInt16LE(45, 14);
    record.writeBigUInt64LE(BigInt(entries.length), 24);
    record.writeBigUInt64LE(BigInt(entries.length), 32);
    record.writeBigUInt64LE(BigInt(directory.length), 40);
    record.writeBigUInt64LE(BigInt(at), 48);
    record.write('PK\x06\x07', 56, 'latin1');
    record.writeBigUInt64LE(BigInt(offset), 64);
    record.writeUInt32LE(1, 72);
    push(record);
  }
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1');
  end.writeUInt16LE(wideEnd ? 0xffff : entries.length, 8);
  end.writeUInt16LE(wideEnd ? 0xffff : entries.length, 10);
  end.writeUInt32LE(wideEnd ? 0xffffffff : directory.length, 12);
  end.writeUInt32LE(wideEnd ? 0xffffffff : at, 16);
  push(end);
  return { segments, size: offset };
}

export const makeZip = (entries: ZipEntry[], forceZip64 = false): Buffer =>
  Buffer.concat(layoutZip(entries, forceZip64).segments.map(s => s.bytes));

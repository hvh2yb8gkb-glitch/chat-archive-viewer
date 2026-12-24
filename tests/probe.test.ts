import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { exifDay, probeMp4 } from '../src/core/probe.ts';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const blob = (data: Buffer | string) => new Blob([typeof data === 'string' ? data : new Uint8Array(data)]);

it('ziet het verschil tussen een filmpje en alleen geluid', async () => {
  expect(await probeMp4(blob(fixture('video.mp4')))).toBe('video');
  expect(await probeMp4(blob(fixture('spraak.mp4')))).toBe('audio');
});

it('leest het filmpje zelf niet, ook als de uitleg achteraan staat', async () => {
  const video = fixture('video.mp4');
  const at = video.indexOf('moov') - 4;
  const moov = video.subarray(at, at + video.readUInt32BE(at));
  const mdat = Buffer.alloc(16);
  mdat.writeUInt32BE(1, 0);
  mdat.write('mdat', 4);
  const body = 3 * 2 ** 20;
  mdat.writeBigUInt64BE(BigInt(16 + body), 8);
  const file = blob(Buffer.concat([video.subarray(0, video.readUInt32BE(0)), mdat, Buffer.alloc(body), moov]));
  let read = 0;
  const slice = file.slice.bind(file);
  file.slice = (from, to) => { const part = slice(from, to); read += part.size; return part; };
  expect(await probeMp4(file)).toBe('video');
  expect(read).toBeLessThan(10_000);
});

it.each(['', 'kort', 'dit is helemaal geen mp4-bestand', '\0\0\0\0moov'])('geeft null bij onzin: %j', async data => {
  expect(await probeMp4(blob(data))).toBeNull();
  expect(await exifDay(blob(data))).toBeNull();
});

it.each(['II', 'MM'])('leest de dag uit EXIF (%s)', async order => {
  const little = order === 'II';
  const tiff = Buffer.alloc(64);
  const u16 = (v: number, at: number) => little ? tiff.writeUInt16LE(v, at) : tiff.writeUInt16BE(v, at);
  const u32 = (v: number, at: number) => little ? tiff.writeUInt32LE(v, at) : tiff.writeUInt32BE(v, at);
  tiff.write(order, 0);
  u16(42, 2); u32(8, 4);
  u16(1, 8); u16(0x8769, 10); u16(4, 12); u32(1, 14); u32(26, 18);
  u16(1, 26); u16(0x9003, 28); u16(2, 30); u32(20, 32); u32(44, 36);
  tiff.write('2019:08:07 12:34:56\0', 44);
  const exif = Buffer.concat([Buffer.from([0xff, 0xe1, 0, 8 + tiff.length]), Buffer.from('Exif\0\0'), tiff]);
  const jpg = fixture('foto-1.jpg');
  expect(await exifDay(blob(Buffer.concat([jpg.subarray(0, 2), exif, jpg.subarray(2)])))).toBe('2019-08-07');
  expect(await exifDay(blob(jpg))).toBeNull();
});

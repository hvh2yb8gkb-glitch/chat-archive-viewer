import { describe, expect, it } from 'vitest';
import { layoutZip, makeZip, type ZipEntry } from '../scripts/zip-schrijver.ts';
import { indexFiles } from '../src/core/files.ts';
import type { InputFile } from '../src/core/types.ts';

const T = Date.UTC(2021, 6, 9, 10, 20, 31);
const entry = (name: string, data: string, more: Partial<ZipEntry> = {}): ZipEntry =>
  ({ name, data: Buffer.from(data), mtime: T, ...more });
const zip = (name: string, entries: ZipEntry[], zip64 = false): InputFile =>
  ({ path: name, file: new File([new Uint8Array(makeZip(entries, zip64))], name) });
const loose = (path: string, data: string, lastModified = T): InputFile =>
  ({ path, file: new File([data], path.split('/').at(-1)!, { lastModified }) });

describe('zips', () => {
  it.each([false, true])('leest gewone en gecomprimeerde bestanden (ZIP64: %s)', async zip64 => {
    const index = await indexFiles([zip('a.zip', [
      entry('chat_media/2021-07-09_b~een.jpg', 'gewoon'),
      entry('json/friends.json', 'lang '.repeat(500), { compress: true }),
    ], zip64)]);
    expect(index.problems).toEqual([]);
    const [photo, json] = index.files;
    const blob = await index.read(photo!.id);
    expect([await blob.text(), blob.type]).toEqual(['gewoon', 'image/jpeg']);
    expect(await (await index.read(json!.id)).text()).toBe('lang '.repeat(500));
  });

  it('leest de gewone tijd als UTC op 2 seconden, en het extra veld exact', async () => {
    const { files } = await indexFiles([zip('a.zip', [
      entry('chat_media/a.jpg', 'a'), entry('chat_media/b.jpg', 'bb', { exactTime: true }),
    ])]);
    expect(files.map(f => [f.mtime, f.mtimeSource])).toEqual([[T - 1000, 'zip-dos'], [T, 'zip-utc']]);
  });

  it('meldt een kapotte zip en leest de rest', async () => {
    const broken = { path: 'stuk.zip', file: new File(['dit is geen zip'], 'stuk.zip') };
    const index = await indexFiles([broken, zip('goed.zip', [entry('chat_media/a.jpg', 'a')])]);
    expect(index.problems).toEqual([{ code: 'zip-unreadable', detail: 'stuk.zip' }]);
    expect(index.files).toHaveLength(1);
  });

  it('meldt ontbrekende delen en gemengde exports', async () => {
    const { problems } = await indexFiles([zip('mydata~11.zip', []), zip('mydata~11-3.zip', []), zip('mydata~22.zip', [])]);
    expect(problems).toEqual([
      { code: 'parts-missing', detail: 'mydata~11: 2' },
      { code: 'several-exports', detail: '11, 22' },
    ]);
  });

  it('stopt bij annuleren', async () => {
    await expect(indexFiles([zip('a.zip', [])], { signal: AbortSignal.abort() })).rejects.toThrow();
  });
});

describe('dubbele bestanden', () => {
  it('bewaart identieke bestanden één keer, ook in een andere map of los', async () => {
    const index = await indexFiles([
      loose('map/2021-07-09_b~een.jpg', 'zelfde', T + 5_000_000),
      zip('a.zip', [entry('chat_media/2021-07-09_b~een.jpg', 'zelfde')]),
      zip('b.zip', [entry('media/2021-07-09_b~een.jpg', 'zelfde')]),
    ]);
    expect(index.duplicates).toBe(2);
    expect(index.files).toHaveLength(1);
    expect(index.files[0]).toMatchObject({ mtime: T - 1000, mtimeSource: 'zip-dos' });
  });

  it('vergelijkt losse bestanden op hun hele inhoud, ook voorbij het eerste stuk', async () => {
    const long = 'x'.repeat(2 ** 22);
    const count = async (...texts: string[]) => {
      const index = await indexFiles(texts.map((text, i) => loose(`map${i}/x.jpg`, text)));
      return [index.files.length, index.duplicates];
    };
    expect(await count('', '')).toEqual([1, 1]);
    expect(await count(`${long}abc`, `${long}abc`)).toEqual([1, 1]);
    expect(await count(`${long}abc`, `${long}abd`)).toEqual([2, 0]);
    expect(await count(`${long}abcdef`, `${long}abcdeg`, `${long}abcdef`)).toEqual([2, 1]);
    expect(await count(`a${long}`, `b${long}`)).toEqual([2, 0]);
  });

  it('houdt van twee losse kopieën de oudste tijd, in elke volgorde en ook met "(2)" in de naam', async () => {
    const copy = loose('chat_media/2021-07-09_media~x (2).jpg', 'zelfde', T + 9_000_000_000);
    const original = loose('mydata~11/chat_media/2021-07-09_media~x.jpg', 'zelfde', T);
    for (const inputs of [[copy, original], [original, copy]]) {
      const index = await indexFiles(inputs);
      expect(index.duplicates).toBe(1);
      expect(index.files).toMatchObject([{ mtime: T, name: '2021-07-09_media~x.jpg', mediaId: 'media~x', key: '2021-07-09_media~x.jpg|6' }]);
    }
  });

  it('meldt ook ontbrekende delen als de zips al uitgepakt zijn', async () => {
    const index = await indexFiles([2, 3, 3, 5].map((part, i) => loose(`snap/mydata~11-${part}/chat_media/${i}.jpg`, String(i))));
    expect(index.problems).toEqual([{ code: 'parts-missing', detail: 'mydata~11: 1, 4' }]);
  });

  it('houdt gelijke namen met andere inhoud apart, met sleutels die niet van de volgorde afhangen', async () => {
    const a = zip('a.zip', [entry('chat_media/x.jpg', 'aaa')]);
    const b = zip('b.zip', [entry('chat_media/x.jpg', 'bbb')]);
    const keys = async (inputs: InputFile[]) => (await indexFiles(inputs)).files.map(f => f.key).sort();
    const first = await keys([a, b]);
    expect(new Set(first).size).toBe(2);
    expect(await keys([b, a])).toEqual(first);
  });

  it('geeft een los bestand dezelfde sleutel als hetzelfde bestand in een zip', async () => {
    const [a] = (await indexFiles([loose('chat_media/x.jpg', 'abc')])).files;
    const [b] = (await indexFiles([zip('a.zip', [entry('chat_media/x.jpg', 'abc')])])).files;
    expect(a!.key).toBe(b!.key);
  });
});

it('opent een zip van meer dan 4 GB en leest maar een klein stukje', async () => {
  const { segments, size } = layoutZip([
    entry('chat_media/2021-07-09_b~voor.jpg', 'voor'),
    entry('chat_media/2021-07-09_b~groot.mp4', '', { zeros: 5 * 2 ** 30 }),
    entry('chat_media/2021-07-09_b~na.jpg', 'na de grens', { exactTime: true }),
    entry('json/friends.json', '{"Friends":[]}', { compress: true }),
  ]);
  expect(size).toBeGreaterThan(5 * 2 ** 30);

  let bytesRead = 0;
  const slice = (from = 0, to = size, type = ''): Blob => {
    const read = () => {
      const length = to - from;
      bytesRead += length;
      if (length > 2 ** 24) throw new Error(`Te veel ineens gelezen: ${length}`);
      const out = Buffer.alloc(length);
      for (const { offset, bytes } of segments) {
        if (offset < to && offset + bytes.length > from) {
          bytes.copy(out, Math.max(0, offset - from), Math.max(0, from - offset), to - offset);
        }
      }
      return new Uint8Array(out);
    };
    return {
      size: to - from, type,
      slice: (a = 0, b = to - from, t = '') => slice(from + a, from + Math.min(b, to - from), t),
      arrayBuffer: async () => read().buffer,
      text: async () => new TextDecoder().decode(read()),
      stream: () => new Blob([read()]).stream(),
    } as unknown as Blob;
  };
  const file = Object.assign(slice(), { name: 'groot.zip', lastModified: 0 }) as unknown as File;

  const index = await indexFiles([{ file, path: 'groot.zip' }]);
  expect(index.problems).toEqual([]);
  expect(index.files.map(f => f.size)).toEqual([4, 5 * 2 ** 30, 11, 14]);
  expect(await (await index.read(index.files[2]!.id)).text()).toBe('na de grens');
  expect(await (await index.read(index.files[3]!.id)).text()).toBe('{"Friends":[]}');
  // De video zelf wordt een verwijzing naar de zip, geen kopie.
  expect((await index.read(index.files[1]!.id)).size).toBe(5 * 2 ** 30);
  expect(bytesRead).toBeLessThan(2 ** 21);
});

import { beforeAll, describe, expect, it } from 'vitest';
import { BIG, BIG_COUNT, DELETED, EMPTY, GROUP, makeExport, SELF, XSS, type TestExport } from '../scripts/testdata.ts';
import { importFiles, type Imported } from '../src/core/import.ts';
import { summarize } from '../src/core/summary.ts';
import type { InputFile } from '../src/core/types.ts';

let made: TestExport;
let result: Imported;
const asInput = ({ name, data }: { name: string; data: Buffer }): InputFile =>
  ({ path: name, file: new File([new Uint8Array(data)], name) });
const messages = (id: string) => result.archive.conversations.find(c => c.id === id)!.messages;

beforeAll(async () => {
  made = makeExport();
  // Expres in de verkeerde volgorde: de JSON zit in het deel dat als laatste komt.
  result = await importFiles(made.zips.toReversed().map(asInput));
});

describe('verzonnen export van 3 zips', () => {
  it('telt alles, en meldt precies wat er overgeslagen is', () => {
    const { conversations, files, memories, report } = result.archive;
    const all = conversations.flatMap(c => c.messages);
    expect(all.filter(m => m.kind.startsWith('snap-'))).toHaveLength(made.counts.snap);
    expect(all).toHaveLength(made.counts.chat + made.counts.snap);
    expect(conversations).toHaveLength(made.counts.conversations);
    expect(files.filter(f => f.kind === 'chat' || f.kind === 'memory')).toHaveLength(made.counts.media);
    expect(memories).toHaveLength(made.counts.memories);
    expect(report).toEqual({
      timeChecks: report.timeChecks, problems: [], skipped: { 'chat_history.json': made.counts.skippedChat },
      undated: made.counts.undated, timeConflicts: 0, duplicates: made.counts.duplicates,
    });
  });

  it('kent de bijzondere gesprekken', () => {
    const find = (id: string) => result.archive.conversations.find(c => c.id === id);
    expect(result.archive.self?.username).toBe(SELF);
    expect(messages(BIG).length).toBeGreaterThanOrEqual(BIG_COUNT);
    expect(find(GROUP)).toMatchObject({ isGroup: true, title: 'Kampgroep' });
    expect(find(DELETED)).toMatchObject({ isGroup: false, title: null });
    expect(find(EMPTY)).toMatchObject({ title: 'Jules', messages: [] });
    expect(messages('milan.test').some(m => m.text === XSS)).toBe(true);
  });

  it('zet elk gesprek op volgorde', () => {
    for (const { id } of result.archive.conversations) {
      const times = messages(id).map(m => m.time).filter(t => t !== null);
      expect(times).toEqual(times.toSorted((a, b) => a - b));
    }
  });

  it('houdt de twee berichten rond de tijdwissel een uur uit elkaar', () => {
    const [before, after] = messages('sara.test').filter(m => m.text.endsWith('de wissel'));
    expect(before!.text).toBe('voor de wissel');
    expect(after!.time! - before!.time!).toBe(3_600_000);
  });

  it('vindt elk bestand met een media-ID terug in een bericht', () => {
    const ids = new Set(result.archive.conversations.flatMap(c => c.messages).flatMap(m => m.mediaIds));
    const byName = new Map(result.archive.files.map(f => [f.name, f]));
    for (const { file } of made.expected.filter(e => e.method === 'id')) expect(ids.has(byName.get(file)!.mediaId!)).toBe(true);
  });

  it('pakt elk bestand ongeschonden uit', async () => {
    const originals = new Map(made.entries.map(e => [e.name, e.data]));
    for (const { id, path } of result.archive.files) {
      const bytes = Buffer.from(await (await result.readFile(id)).arrayBuffer());
      expect(bytes.equals(originals.get(path)!), path).toBe(true);
    }
  });

  it('bewaart nergens een downloadlink', () => {
    expect(JSON.stringify(result.archive)).not.toContain('voorbeeld.invalid');
  });
});

describe('koppelingen in de verzonnen export', () => {
  const linkFor = (name: string) => {
    const { id } = result.archive.files.find(f => f.name === name)!;
    return result.archive.links.find(l => l.file === id)!;
  };

  it('geeft elk bestand precies de bekende uitkomst', () => {
    const certainties = { id: 'certain', time: 'almost', day: 'probable', none: null };
    const actual = made.expected.map(({ file }) => {
      const { method, certainty, targets } = linkFor(file);
      return { file, method: method ?? 'none', certainty, conversations: targets.map(t => t.conversation).sort() };
    });
    expect(actual).toEqual(made.expected.map(({ file, method, conversations }) =>
      ({ file, method, certainty: certainties[method], conversations: conversations.toSorted() })));
  });

  it('wijst voor elk gekoppeld bestand een mediabericht van dezelfde dag aan', () => {
    for (const { targets, day } of result.archive.links) {
      for (const { conversation, message } of targets) {
        const found = messages(conversation)[message!]!;
        expect(['media', 'voice', 'snap-image', 'snap-video']).toContain(found.kind);
        expect(new Date(found.time!).toISOString().slice(0, 10)).toBe(day);
      }
    }
  });

  it('meet per soort tijd hoe goed stap 2 is', () => {
    const { timeChecks } = result.archive.report;
    expect(timeChecks.map(c => [c.source, c.reliable]).sort()).toEqual([['zip-dos', true], ['zip-utc', true]]);
    expect(timeChecks.reduce((n, c) => n + c.total, 0)).toBe(made.expected.filter(e => e.method === 'id').length);
  });

  it('geeft bij twijfel de juiste suggesties', () => {
    const doubtful = made.expected.filter(e => e.method === 'none' && !e.file.startsWith('2017'));
    expect(doubtful).toHaveLength(2);
    for (const { file } of doubtful) expect(linkFor(file).suggestions.slice(0, 2).sort()).toEqual(['milan.test', 'sara.test']);
  });

  it('laat niets verdwijnen: alle aantallen samen kloppen', () => {
    const summary = summarize(result.archive);
    expect(Object.values(summary.places).reduce((a, b) => a + b, 0)).toBe(made.counts.media);
    const none = made.expected.filter(e => e.method === 'none').length;
    expect(summary.places).toMatchObject({ layers: made.layers, helpers: made.helpers, memories: 7, unlinked: none + 1 });
    expect(summary).toMatchObject({ people: 9, groups: 1, media: made.counts.media });
  });

  it('geeft Memories hun tijdstip, en alleen een echte plaats', () => {
    const memories = result.archive.links.filter(l => l.place === 'memory');
    expect(memories.every(l => l.time !== null)).toBe(true);
    expect(memories.filter(l => l.location)).toHaveLength(4);
  });

  it('is onafhankelijk van de volgorde van de zips', async () => {
    const other = await importFiles(made.zips.map(asInput));
    const plain = ({ archive }: Imported) => {
      const keys = new Map(archive.files.map(f => [f.id, f.key]));
      return archive.links.map(l => ({ ...l, file: keys.get(l.file)!, layer: l.layer && keys.get(l.layer.file) }))
        .sort((a, b) => a.file < b.file ? -1 : 1);
    };
    expect(plain(other)).toEqual(plain(result));
  });
});

it('geeft voor een uitgepakte map hetzelfde archief', async () => {
  const folder = await importFiles(made.entries.map(({ name, data, mtime }) =>
    ({ path: `mydata/${name}`, file: new File([new Uint8Array(data)], name.split('/').at(-1)!, { lastModified: mtime }) })));
  expect(folder.archive.conversations).toEqual(result.archive.conversations);
  expect(folder.archive.files.map(f => f.key).sort()).toEqual(result.archive.files.map(f => f.key).sort());
});

describe('problemen', () => {
  const loose = (path: string, text: string): InputFile => ({ path, file: new File([text], path.split('/').at(-1)!) });
  const codes = async (inputs: InputFile[]) => (await importFiles(inputs)).archive.report.problems.map(p => p.code);

  it.each<[string, InputFile[], string[]]>([
    ['geen JSON', [loose('chat_media/a.jpg', 'a')], ['no-json']],
    ['alleen HTML', [loose('html/chat_history.html', '')], ['html-only']],
    ['kapotte JSON', [loose('json/chat_history.json', '{"a": [')], ['json-unreadable']],
    ['vreemde vorm', [loose('json/chat_history.json', '[]'), loose('json/friends.json', '3')], ['json-shape', 'json-shape']],
  ])('%s', async (_name, inputs, expected) => expect(await codes(inputs)).toEqual(expected));

  it('meldt een ontbrekend deel', async () => {
    const { problems } = (await importFiles([made.zips[0]!, made.zips[2]!].map(asInput))).archive.report;
    expect(problems).toEqual([{ code: 'parts-missing', detail: 'mydata~1700000000000: 2' }]);
  });

  it('stopt meteen bij annuleren', async () => {
    const stop = new AbortController();
    const running = importFiles(made.zips.map(asInput), { signal: stop.signal, onProgress: p => { if (p.step === 'parse') stop.abort(); } });
    await expect(running).rejects.toThrow(/abort/i);
  });
});

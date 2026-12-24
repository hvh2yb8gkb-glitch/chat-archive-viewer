import { describe, expect, it } from 'vitest';
import { matchMedia, type MatchInput } from '../src/core/match.ts';
import { classify } from '../src/core/names.ts';
import type { Conversation, FileRecord, MediaType, MemoryItem, Message, MessageKind, TimeSource } from '../src/core/types.ts';

const SECOND = 1000;
const HOUR = 3_600_000;
const T = Date.UTC(2021, 6, 9, 12, 0, 0);
const DAY = '2021-07-09';

type Draft = { time?: number | null; kind?: MessageKind; me?: boolean; ids?: string[] };
const message = ({ time = T, kind = 'media', me = false, ids = [] }: Draft): Message =>
  ({ from: '', me, kind, rawType: '', time, text: '', mediaIds: ids, saved: false });
const talk = (id: string, ...drafts: Draft[]): Conversation => ({ id, isGroup: false, title: null, messages: drafts.map(message) });

let next = 0;
const file = (name: string, mtime: number | null = null, mtimeSource: TimeSource = 'zip-utc'): FileRecord => {
  const path = name.includes('/') ? name : `chat_media/${name}`;
  return { id: next++, key: name, name: path.split('/').at(-1)!, path, size: 1, ...classify(path), mtime, mtimeSource };
};

/** Genoeg zeker gekoppelde bestanden om de tijden te controleren, ver weg van de test zelf. */
function calibration(count: number, { source = 'zip-utc' as TimeSource, error = (_i: number): number => 0, start = Date.UTC(2020, 0, 5, 9), step = 24 * HOUR } = {}) {
  const drafts: Draft[] = [];
  const files: FileRecord[] = [];
  for (let i = 0; i < count; i++) {
    const time = start + i * step;
    drafts.push({ time, ids: [`b~ijk${i}`] });
    files.push(file(`2020-01-01_b~ijk${i}.jpg`, time + error(i), source));
  }
  return { talk: talk('ijkgesprek', ...drafts), files };
}

async function match(files: FileRecord[], conversations: Conversation[], more: Partial<MatchInput> = {}) {
  const result = await matchMedia({
    files, conversations, memories: [], probe: async () => null, exifDay: async () => null, ...more,
  });
  return { ...result, link: (f: FileRecord) => result.links.find(l => l.file === f.id)! };
}

/** Koppelt met betrouwbaar gebleken tijden. */
async function matchTrusted(files: FileRecord[], conversations: Conversation[], more: Partial<MatchInput> = {}) {
  const base = calibration(30);
  return match([...base.files, ...files], [base.talk, ...conversations], more);
}
const short = ({ method, certainty, targets }: { method: unknown; certainty: unknown; targets: { conversation: string; message: number | null }[] }) =>
  [method, certainty, ...targets.map(t => `${t.conversation}:${t.message}`)];

describe('stap 1: media-ID', () => {
  it('koppelt zeker, ook met meerdere ID’s en meerdere gesprekken', async () => {
    const [a, b] = [file(`${DAY}_b~een.jpg`), file(`${DAY}_b~twee.mp4`)];
    const { link } = await match([a, b], [talk('an', {}, { ids: ['b~een', 'b~twee'] }), talk('bo', { ids: ['b~een'] })]);
    expect(short(link(a))).toEqual(['id', 'certain', 'an:1', 'bo:0']);
    expect(short(link(b))).toEqual(['id', 'certain', 'an:1']);
  });

  it('vergelijkt pas losser als exact niets oplevert, en alleen bij één kandidaat', async () => {
    const id = 'EiQSFlong/enough+identifier==';
    const safe = file(`${DAY}_b~EiQSFlong_enough-identifier.jpg`);
    expect(short((await match([safe], [talk('an', { ids: [`b~${id}`] })])).link(safe))).toEqual(['id', 'certain', 'an:0']);
    const twice = await match([safe], [talk('an', { ids: [`b~${id}`] }), talk('bo', { ids: ['b~EiQSFlong:enough-identifier'] })]);
    expect(twice.link(safe).method).toBeNull();
    const other = file(`${DAY}_b~eiqsflong_enough-identifier.jpg`);
    expect((await match([other], [talk('an', { ids: [`b~${id}`] })])).link(other).method).toBeNull();
  });

  it('ziet een mp4 bij een NOTE als spraakbericht', async () => {
    const voice = file(`${DAY}_b~stem.mp4`);
    await match([voice], [talk('an', { kind: 'voice', ids: ['b~stem'] })]);
    expect(voice.type).toBe('audio');
  });
});

describe('stap 2: tijdstip', () => {
  it.each([[-2, null], [-1, 'time'], [0, 'time'], [3, 'time'], [4, null]])('%i seconden verschil geeft %s', async (seconds, method) => {
    // Een andere dag in de naam, zodat stap 3 niets kan redden.
    const photo = file('2021-01-01_media~x.jpg', T + seconds * SECOND);
    const { link } = await matchTrusted([photo], [talk('an', {})]);
    expect(link(photo).method).toBe(method);
  });

  it('houdt rekening met milliseconden in het bericht en afronding in de zip', async () => {
    const photo = file('2021-01-01_media~x.jpg', T, 'zip-dos');
    const base = calibration(30, { source: 'zip-dos' });
    const { link } = await match([...base.files, photo], [base.talk, talk('an', { time: T + 1900 })]);
    expect(short(link(photo))).toEqual(['time', 'almost', 'an:0']);
  });

  it('let op het type', async () => {
    const video = file(`${DAY}_media~x.mp4`, T);
    const { link } = await matchTrusted([video], [talk('an', { kind: 'snap-image' }), talk('bo', { kind: 'snap-video' })]);
    expect(short(link(video))).toEqual(['time', 'almost', 'bo:0']);
    const voice = file(`${DAY}_media~y.mp4`, T);
    const heard = await matchTrusted([voice], [talk('an', {}), talk('bo', { kind: 'voice' })], { probe: async () => 'audio' as MediaType });
    expect(short(heard.link(voice))).toEqual(['time', 'almost', 'bo:0']);
  });

  it('koppelt een snap naar drie personen aan alle drie', async () => {
    const photo = file(`${DAY}_media~x.jpg`, T);
    const sent: Draft = { kind: 'snap-image', me: true };
    const { link } = await matchTrusted([photo], [talk('an', sent), talk('bo', { ...sent, time: T + 400 }), talk('cy', sent)]);
    expect(short(link(photo))).toEqual(['time', 'almost', 'an:0', 'cy:0', 'bo:0']);
  });

  it('kiest niet tussen twee ontvangen snaps op hetzelfde moment', async () => {
    const photo = file(`${DAY}_media~x.jpg`, T);
    const { link } = await matchTrusted([photo], [talk('an', { kind: 'snap-image' }), talk('bo', { kind: 'snap-image' })]);
    expect(short(link(photo))).toEqual([null, null]);
    expect(link(photo).suggestions).toEqual(['an', 'bo']);
  });

  it('noemt het "waarschijnlijk" als een ander gesprek ook in het venster ligt', async () => {
    const photo = file(`${DAY}_media~x.jpg`, T);
    const { link } = await matchTrusted([photo], [talk('an', {}), talk('bo', { time: T - 2 * SECOND })]);
    expect(short(link(photo))).toEqual(['time', 'probable', 'an:0']);
  });

  it('geeft elke lege plek maar één keer weg', async () => {
    const [a, b, c] = [T, T + SECOND, T + SECOND].map((t, i) => file(`2021-01-01_media~${i}.jpg`, t));
    const { link } = await matchTrusted([a!, b!, c!], [talk('an', {}, { time: T + SECOND })]);
    expect([a, b, c].map(f => short(link(f!)))).toEqual([['time', 'almost', 'an:0'], ['time', 'almost', 'an:1'], [null, null]]);
  });

  it('slaat berichten over die hun bestand al hebben', async () => {
    const [found, photo] = [file(`${DAY}_b~een.jpg`, T), file('2021-01-01_media~x.jpg', T)];
    const { link } = await matchTrusted([found, photo], [talk('an', { ids: ['b~een'] })]);
    expect(link(photo).method).toBeNull();
  });
});

describe('controle van stap 2', () => {
  const photo = () => file(`${DAY}_media~x.jpg`, T);
  it.each([
    ['te weinig bestanden', 19, () => 0, 'probable'],
    ['genoeg en goed', 20, () => 0, 'almost'],
    ['95% goed', 20, (i: number) => i < 1 ? 60 * SECOND : 0, 'almost'],
    ['90% goed', 20, (i: number) => i < 2 ? 60 * SECOND : 0, 'probable'],
  ])('%s', async (_name, count, error, certainty) => {
    const base = calibration(count, { error });
    const target = photo();
    const { link } = await match([...base.files, target], [base.talk, talk('an', {})]);
    expect(link(target)).toMatchObject({ method: 'time', certainty });
  });

  it('beoordeelt elke soort tijd apart', async () => {
    const good = calibration(20);
    const target = file(`${DAY}_media~x.jpg`, T, 'zip-dos');
    const { link, checks } = await match([...good.files, target], [good.talk, talk('an', {})]);
    expect(checks).toEqual([{ source: 'zip-utc', same: 20, total: 20, reliable: true }]);
    expect(link(target).certainty).toBe('probable');
  });
});

describe('uitgepakte map', () => {
  // Brussel in 2021: zomertijd van 28 maart 01:00 tot 31 oktober 01:00 UTC.
  const brussels = (t: number) => t >= Date.UTC(2021, 2, 28, 1) && t < Date.UTC(2021, 9, 31, 1) ? 2 * HOUR : HOUR;
  /** De zip-tijd is bij het uitpakken als lokale tijd gelezen. */
  const unpacked = (utc: number) => utc - brussels(utc - HOUR);
  const run = async (mtime: (utc: number, i: number) => number, start: number, zoneOffset = brussels) => {
    const base = calibration(40, { source: 'folder', start, error: i => mtime(start + i * 24 * HOUR, i) - (start + i * 24 * HOUR) });
    const times = [Date.UTC(2021, 0, 20, 12), T];
    const targets = times.map((t, i) => file(`2019-01-01_media~${i}.jpg`, mtime(t, 100 + i), 'folder'));
    const { link, problems } = await match([...base.files, ...targets], [base.talk, talk('an', ...times.map(time => ({ time })))], { zoneOffset });
    return { found: targets.map(t => link(t).certainty), problems: problems.map(p => p.code) };
  };

  it('herstelt de verschuiving in zomer en winter, ook met voorbeelden uit één seizoen', async () => {
    expect(await run(unpacked, Date.UTC(2021, 0, 1, 9))).toEqual({ found: ['almost', 'almost'], problems: [] });
    expect(await run(unpacked, Date.UTC(2021, 2, 10, 9))).toEqual({ found: ['almost', 'almost'], problems: [] });
  });
  it('werkt als de tijden bij het uitpakken goed gebleven zijn', async () => {
    expect(await run(t => t, Date.UTC(2021, 0, 1, 9))).toEqual({ found: ['almost', 'almost'], problems: [] });
  });
  it('gokt niet over de zomer als een vaste verschuiving alleen in de winter gezien is', async () => {
    expect(await run(t => t - 5 * HOUR, Date.UTC(2021, 0, 1, 9))).toEqual({ found: ['almost', null], problems: ['folder-times'] });
  });
  it('slaat de stap over en waarschuwt als alles het moment van uitpakken heeft', async () => {
    expect(await run((_t, i) => Date.UTC(2023, 5, 1) + i * 40, Date.UTC(2021, 0, 1, 9))).toEqual({ found: [null, null], problems: ['folder-times'] });
  });
});

describe('stap 3: dag', () => {
  it('koppelt als precies één gesprek die dag dit type mist', async () => {
    const photo = file(`${DAY}_media~x.jpg`);
    const { link } = await match([photo], [talk('an', {}), talk('bo', { kind: 'voice' }), talk('cy', { kind: 'text' })]);
    expect(short(link(photo))).toEqual(['day', 'probable', 'an:0']);
    expect(link(photo).time).toBe(T);
  });
  it('gebruikt de dag in UTC', async () => {
    const photo = file(`${DAY}_media~x.jpg`);
    const late = Date.UTC(2021, 6, 9, 23, 59, 59);
    expect((await match([photo], [talk('an', { time: late }), talk('bo', { time: late + SECOND })])).link(photo).targets[0]!.conversation).toBe('an');
  });
  it('koppelt niet bij twee mogelijke gesprekken', async () => {
    const photo = file(`${DAY}_media~x.jpg`);
    const { link } = await match([photo], [talk('cy', { kind: 'text' }), talk('an', {}), talk('bo', { kind: 'snap-image' })]);
    expect(link(photo)).toMatchObject({ place: 'unlinked', method: null, suggestions: ['an', 'bo', 'cy'] });
  });
  it('kiest wel het gesprek maar geen bericht als er meer plekken zijn', async () => {
    const photo = file(`${DAY}_media~x.jpg`);
    const { link } = await match([photo], [talk('an', {}, { time: T + HOUR })]);
    expect(short(link(photo))).toEqual(['day', 'probable', 'an:null']);
    expect(link(photo)).toMatchObject({ time: null, day: DAY });
  });
  it('koppelt niet aan een bericht dat om een ander media-ID vraagt', async () => {
    const [other, unnamed] = [file(`${DAY}_b~iets.jpg`), file(`${DAY}_media~x.jpg`)];
    const wants = [talk('an', { ids: ['b~anders'] })];
    expect((await match([other], wants)).link(other)).toMatchObject({ method: null, suggestions: ['an'] });
    expect((await match([unnamed], wants)).link(unnamed).method).toBe('day');
  });
  it('koppelt niets als er meer bestanden dan lege plekken zijn', async () => {
    const files = [file(`${DAY}_media~x.jpg`), file(`${DAY}_media~y.mp4`)];
    const { links } = await match(files, [talk('an', {})]);
    expect(links.map(l => l.method)).toEqual([null, null]);
  });
});

describe('lagen', () => {
  it('hoort bij het bestand met dezelfde uuid', async () => {
    const [main, layer] = [file(`${DAY}_media~abc.jpg`), file(`${DAY}_overlay~abc.png`)];
    const { link } = await match([layer, main], [talk('an', {})]);
    expect(link(main).layer).toEqual({ file: layer.id, certainty: 'certain' });
    expect(link(layer)).toMatchObject({ place: 'layer', time: T });
  });
  it('blijft apart bij twijfel', async () => {
    const files = [file(`${DAY}_media~abc.jpg`), file(`${DAY}_media~abc.mp4`), file(`${DAY}_overlay~abc.png`)];
    const { link } = await match(files, []);
    expect(link(files[2]!).place).toBe('unlinked');
  });
  it('hoort bij het enige bestand met dezelfde tijd, ook als de klok verschoven is', async () => {
    const make = (time: number) => [file(`${DAY}_media~a.mp4`, time, 'folder'), file(`${DAY}_overlay~b.webp`, time, 'folder')];
    for (const time of [T, T - 2 * HOUR]) {
      const pair = make(time);
      expect((await match(pair, [])).link(pair[0]!).layer).toEqual({ file: pair[1]!.id, certainty: 'almost' });
    }
    const crowd = [...make(T), file(`${DAY}_media~c.jpg`, T, 'folder')];
    expect((await match(crowd, [])).link(crowd[1]!).place).toBe('unlinked');
    const unpacked = make(T + 900 * 24 * HOUR);
    expect((await match(unpacked, [])).link(unpacked[1]!).place).toBe('unlinked');
  });
});

describe('datum', () => {
  it('kiest JSON, dan betrouwbare zip-tijd, dan bestandsnaam, dan EXIF', async () => {
    const files = [
      file(`${DAY}_b~een.jpg`, T + 5 * HOUR), file(`${DAY}_media~a.jpg`, T + 5 * HOUR),
      file('2021-07-08_media~b.jpg', T + 5 * HOUR), file('zonder.jpg'), file('niets.jpg'),
    ];
    const { link } = await matchTrusted(files, [talk('an', { ids: ['b~een'] })], { exifDay: async f => f.name === 'zonder.jpg' ? '2018-02-03' : null });
    expect(files.map(f => [link(f).time, link(f).day])).toEqual([
      [T, DAY], [T + 5 * HOUR, DAY], [null, '2021-07-08'], [null, '2018-02-03'], [null, null],
    ]);
  });
  it('toont geen tijdstip als de zip-tijd niet gecontroleerd kon worden', async () => {
    const photo = file(`${DAY}_media~a.jpg`, T);
    expect((await match([photo], [])).link(photo)).toMatchObject({ time: null, day: DAY });
  });
});

describe('Memories', () => {
  const item = (time: number, lat: number): MemoryItem => ({ time, type: 'image', location: { lat, lon: 4 } });
  const memory = (id: string, mtime: number | null = null) => file(`memories/${DAY}_${id}-main.jpg`, mtime);
  it('krijgt tijd en plaats uit de JSON bij één mogelijkheid', async () => {
    const [a, b] = [memory('a', T), memory('b')];
    const { link } = await match([a, b], [], { memories: [item(T, 50), item(T + HOUR, 51)] });
    expect([link(a), link(b)].map(l => [l.time, l.location?.lat])).toEqual([[T, 50], [T + HOUR, 51]]);
  });
  it('houdt alleen de dag bij twijfel', async () => {
    const files = [memory('a'), memory('b')];
    const { links } = await match(files, [], { memories: [item(T, 50), item(T + HOUR, 51)] });
    expect(links.map(l => [l.time, l.day, l.location])).toEqual([[null, DAY, null], [null, DAY, null]]);
  });
});

it('geeft elk mediabestand precies één plaats, wat de invoer ook is', async () => {
  let seed = 7;
  const random = (n: number) => (seed = seed * 48271 % 2147483647) % n;
  const kinds: MessageKind[] = ['media', 'voice', 'snap-image', 'snap-video', 'text', 'sticker'];
  for (let round = 0; round < 200; round++) {
    const at = () => T + random(12) * SECOND + random(2) * 24 * HOUR;
    const conversations = ['an', 'bo', 'cy'].map(id => talk(id, ...Array.from({ length: random(8) }, () =>
      ({ time: random(9) ? at() : null, kind: kinds[random(6)]!, me: random(2) === 0, ids: random(3) ? [] : [`b~${random(6)}`] }))));
    const files = Array.from({ length: random(14) }, () => file(
      `2021-07-${random(2) ? '09' : '10'}_${['b', 'media', 'overlay', 'thumbnail'][random(4)]}~${random(6)}.${['jpg', 'mp4', 'bin'][random(3)]}`,
      random(5) ? at() : null, random(2) ? 'zip-utc' : 'zip-dos'));
    const { links } = await match(files, conversations);
    expect(links.map(l => l.file).sort((a, b) => a - b)).toEqual(files.map(f => f.id));

    const filled = new Map<string, number>();
    for (const link of links) {
      expect(link.place === 'chat').toBe(link.targets.length > 0 && link.certainty !== null);
      if (link.method === 'id') continue;
      for (const { conversation, message } of link.targets) {
        if (message !== null) filled.set(`${conversation}:${message}`, (filled.get(`${conversation}:${message}`) ?? 0) + 1);
      }
    }
    // Buiten de media-ID krijgt een bericht nooit meer bestanden dan er ontbraken.
    for (const count of filled.values()) expect(count).toBe(1);
  }
});

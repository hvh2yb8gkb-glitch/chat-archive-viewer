// Verzonnen export. Alle namen, berichten en media zijn gemaakt door dit script.
import { readFileSync } from 'node:fs';
import { crc32 } from 'node:zlib';
import { makeZip, type ZipEntry } from './zip-schrijver.ts';

const DAY = 86_400_000;
const SECOND = 1000;
export const SELF = 'ik.testpersoon';
export const BIG = 'lotte.test';
export const DELETED = 'oude_vriend99';
export const GROUP = '7c1d3a52-90b4-4e0f-8a6e-2f51c7d0b9e4';
export const EMPTY = 'jules.test';
export const BIG_COUNT = 20_000;
export const XSS = '<img src=x onerror=alert(1)>';

const FRIENDS: [string, string][] = [
  [BIG, 'Lotte'], ['milan.test', 'Milan'], ['sara.test', 'Sara'], ['wout.test', 'Wout'],
  ['emma.test', 'Emma'], ['noah.test', 'Noah'], ['fien.test', 'Fien'], [EMPTY, 'Jules'],
];

export type Method = 'id' | 'time' | 'day' | 'none';

/** De bekende uitkomst per mediabestand, om de koppelingen tegen te toetsen. */
export interface Expected { file: string; method: Method; conversations: string[] }

export interface TestExport {
  zips: { name: string; data: Buffer }[];
  /** De losse bestanden, om ook een uitgepakte map na te doen. */
  entries: ZipEntry[];
  expected: Expected[];
  counts: { chat: number; snap: number; skippedChat: number; undated: number; conversations: number; media: number; memories: number; duplicates: number };
  /** Lagen die bij een foto of video horen, en hulpbestanden. */
  layers: number;
  helpers: number;
}

const fixture = (name: string) => readFileSync(new URL(`../tests/fixtures/${name}`, import.meta.url));

export function makeExport(): TestExport {
  let seed = 20260101;
  const random = () => {
    seed = seed + 0x6d2b79f5 | 0;
    let x = Math.imul(seed ^ seed >>> 15, 1 | seed);
    x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x;
    return ((x ^ x >>> 14) >>> 0) / 2 ** 32;
  };
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  const hex = (n: number) => Array.from({ length: n }, () => pick([...'0123456789abcdef'])).join('');
  const uuid = () => [8, 4, 4, 4, 12].map(hex).join('-');
  const mediaId = () => 'b~EiQS' + Array.from({ length: 44 }, () => pick([...'ABCDEFGHijklmnopqrstuvwxyz0123456789_-'])).join('');

  // Elk bestand krijgt een uniek merkje, zodat geen twee bestanden identiek zijn.
  const photos = [1, 2, 3, 4].map(i => fixture(`foto-${i}.jpg`));
  let mark = 0;
  const jpg = () => {
    const base = pick(photos);
    const note = Buffer.from(`test ${++mark}`);
    const comment = Buffer.concat([Buffer.from([0xff, 0xfe, 0, note.length + 2]), note]);
    return Buffer.concat([base.subarray(0, 2), comment, base.subarray(2)]);
  };
  const boxed = (base: Buffer) => {
    const note = Buffer.from(`test ${++mark}`);
    const head = Buffer.alloc(8, 'free', 'latin1');
    head.writeUInt32BE(note.length + 8, 0);
    head.write('free', 4, 'latin1');
    return Buffer.concat([base, head, note]);
  };
  const [videoBase, voiceBase, layer] = [fixture('video.mp4'), fixture('spraak.mp4'), fixture('laag.png')];
  const mp4 = () => boxed(videoBase);
  const voice = () => boxed(voiceBase);

  const stamp = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
  const date = (ms: number) => new Date(ms).toISOString().slice(0, 10);

  type Row = Record<string, unknown>;
  const chat: Record<string, unknown[]> = {};
  const snap: Record<string, unknown[]> = {};
  const times = new WeakMap<object, number>();
  const row = (conv: string, time: number, type: string, content: string | null, me: boolean): Row => {
    const from = me ? SELF : conv === GROUP ? pick(['sara.test', 'wout.test', 'emma.test']) : conv;
    const item: Row = {
      From: from, 'Media Type': type, Created: stamp(time), Content: content,
      'Conversation Title': conv === GROUP ? 'Kampgroep' : null,
      IsSender: me, IsSaved: random() < 0.3, 'Created(microseconds)': time,
    };
    times.set(item, time);
    return item;
  };
  const say = (conv: string, time: number, type: string, content: string, ids: string[] = [], me = random() < 0.5) => {
    (chat[conv] ??= []).push({ ...row(conv, time, type, content, me), 'Media IDs': ids.join(' | ') });
    times.set(chat[conv].at(-1) as object, time);
  };
  const flash = (conv: string, time: number, type: 'IMAGE' | 'VIDEO', me: boolean) =>
    (snap[conv] ??= []).push(row(conv, time, type, null, me));

  // --- Gewone gesprekken ---
  const phrases = [
    'We zijn er bijna!', 'haha ja echt', 'Tot morgen dan!', 'Heb jij de tent mee?', 'ok 👍', 'Hoe laat spreken we af?',
    'Ik sta al aan het station', 'Dat was echt een topdag, moeten we snel nog eens doen', 'nee joh 😂', 'Ben onderweg',
    'Kan je mij straks even bellen?', 'Goed idee', 'Slaap lekker', 'Wie rijdt er mee?', 'Eerst koffie ☕',
  ];
  let clock = Date.UTC(2019, 0, 3, 8);
  for (let i = 0; i < BIG_COUNT; i++) {
    clock += Math.floor(20_000 + random() * 11_500_000);
    say(BIG, clock, 'TEXT', pick(phrases));
  }
  const others = ['milan.test', 'sara.test', 'wout.test', 'emma.test', 'noah.test', 'fien.test', DELETED, GROUP];
  for (const conv of others) {
    let at = Date.UTC(2018, 2 + others.indexOf(conv), 1, 9);
    for (let i = 0; i < 150; i++) say(conv, at += Math.floor(60_000 + random() * 9 * DAY), 'TEXT', pick(phrases));
    // Snaps zonder bestand, in een jaar waarin verder geen media zitten.
    at = Date.UTC(2018, 0, 2);
    for (let i = 0; i < 25; i++) flash(conv, at += Math.floor(random() * 10 * DAY), random() < 0.8 ? 'IMAGE' : 'VIDEO', random() < 0.5);
  }
  say('milan.test', Date.UTC(2020, 5, 1, 12), 'TEXT', XSS, [], false);
  say('noah.test', Date.UTC(2020, 5, 2, 12), 'STICKER', '');
  say('noah.test', Date.UTC(2020, 5, 2, 13), 'SHARE', '');
  say('noah.test', Date.UTC(2020, 5, 2, 14), 'STATUSERASEDMESSAGE', '');
  // Rond de wissel naar wintertijd: in Brussel is het twee keer 02:30.
  say('sara.test', Date.UTC(2022, 9, 30, 0, 30), 'TEXT', 'voor de wissel');
  say('sara.test', Date.UTC(2022, 9, 30, 1, 30), 'TEXT', 'na de wissel');
  chat[EMPTY] = [];

  // --- Media, elk geval op een eigen dag ---
  const entries: ZipEntry[] = [];
  const expected: Expected[] = [];
  let day = Date.UTC(2021, 0, 4);
  const nextDay = () => (day += DAY) + 9 * 3_600_000 + Math.floor(random() * 8 * 3_600_000) + Math.floor(random() * 1000);
  const media = (name: string, data: Buffer, mtime: number, method: Method | null, conversations: string[] = []) => {
    entries.push({ name: `chat_media/${name}`, data, mtime, exactTime: entries.length % 3 === 0 });
    if (method) expected.push({ file: name, method, conversations });
  };

  const withMedia = [BIG, 'milan.test', 'sara.test', 'wout.test', GROUP, DELETED];
  for (let i = 0; i < 60; i++) {
    const conv = withMedia[i % withMedia.length]!;
    const time = nextDay();
    const [type, make, ext] = i % 10 === 7 ? ['MEDIA', mp4, 'mp4'] as const
      : i % 10 === 9 ? ['NOTE', voice, 'mp4'] as const : ['MEDIA', jpg, 'jpg'] as const;
    const ids = Array.from({ length: i % 12 === 0 ? 2 : 1 }, mediaId);
    say(conv, time, type, '', ids);
    for (const id of ids) media(`${date(time)}_${id}.${ext}`, make(), time, 'id', [conv]);
  }
  for (let i = 0; i < 12; i++) {
    const conv = withMedia[i % 5]!;
    const time = nextDay();
    const id = uuid();
    const video = i % 4 === 3;
    say(conv, time, 'MEDIA', '');
    media(`${date(time)}_media~${id}.${video ? 'mp4' : 'jpg'}`, video ? mp4() : jpg(), time + SECOND, 'time', [conv]);
    if (i < 3) media(`${date(time)}_overlay~${id}.png`, boxedPng(layer, ++mark), time + SECOND, null);
    if (i === 4) {
      media(`${date(time)}_thumbnail~${id}.jpg`, jpg(), time + SECOND, null);
      media(`${date(time)}_metadata~${id}.json`, Buffer.from('{}'), time + SECOND, null);
    }
  }
  for (const conv of ['emma.test', 'noah.test', 'fien.test', DELETED]) {
    const time = nextDay();
    flash(conv, time, 'IMAGE', false);
    media(`${date(time)}_media~${uuid()}.jpg`, jpg(), time, 'time', [conv]);
  }
  {
    const time = nextDay();
    const three = ['emma.test', 'milan.test', 'fien.test'];
    for (const conv of three) flash(conv, time, 'IMAGE', true);
    media(`${date(time)}_media~${uuid()}.jpg`, jpg(), time, 'time', three);
  }
  {
    // Een spraakbericht zonder ID, op dezelfde dag als een ontbrekende foto: alleen de inhoud van de mp4 verraadt het.
    const time = nextDay();
    say('wout.test', time, 'NOTE', '');
    say('sara.test', time, 'MEDIA', '');
    media(`${date(time)}_media~${uuid()}.mp4`, voice(), time + SECOND, 'time', ['wout.test']);
  }
  for (const [prefix, conv] of [['', 'milan.test'], ['zip-', 'sara.test']] as const) {
    // Zoals in echte exports: een laag met een andere uuid dan het filmpje, maar met precies dezelfde tijd.
    const time = nextDay();
    say(conv, time, 'MEDIA', '');
    media(`${date(time)}_media~${prefix}${uuid().toUpperCase()}.mp4`, mp4(), time, 'time', [conv]);
    media(`${date(time)}_overlay~${prefix}${uuid().toUpperCase()}.png`, boxedPng(layer, ++mark), time, null);
    entries.at(-1)!.exactTime = entries.at(-2)!.exactTime;
  }
  for (let i = 0; i < 6; i++) {
    const conv = withMedia[i % 5]!;
    const time = nextDay();
    say(conv, time, 'MEDIA', '');
    media(`${date(time)}_media~${uuid()}.jpg`, jpg(), time - 3 * 3_600_000, 'day', [conv]);
  }
  for (let i = 0; i < 2; i++) {
    const time = nextDay();
    say('milan.test', time, 'MEDIA', '');
    say('sara.test', time + 600_000, 'MEDIA', '');
    media(`${date(time)}_media~${uuid()}.jpg`, jpg(), time - 3 * 3_600_000, 'none');
  }
  for (let i = 0; i < 4; i++) {
    const time = Date.UTC(2017, 4, 3 + i, 12);
    media(`${date(time)}_media~${uuid()}.${i ? 'jpg' : 'mp4'}`, i ? jpg() : mp4(), time, 'none');
  }
  media(`2017-05-09_overlay~${uuid()}.png`, boxedPng(layer, ++mark), Date.UTC(2017, 4, 9), null);

  const saved: Row[] = [];
  const memoryEntries: ZipEntry[] = [];
  for (let i = 0; i < 7; i++) {
    const time = Date.UTC(2022, 5, 20 + i, 15, 20, 11);
    const id = uuid().toUpperCase();
    const video = i > 4;
    memoryEntries.push({ name: `memories/${date(time)}_${id}-main.${video ? 'mp4' : 'jpg'}`, data: video ? mp4() : jpg(), mtime: time });
    if (i < 2) memoryEntries.push({ name: `memories/${date(time)}_${id}-overlay.png`, data: boxedPng(layer, ++mark), mtime: time });
    saved.push({
      Date: stamp(time), 'Media Type': video ? 'Video' : 'Image',
      Location: i % 2 ? 'Latitude, Longitude: 0.0, 0.0' : 'Latitude, Longitude: 50.85, 4.35',
      'Download Link': 'https://voorbeeld.invalid/niet-volgen',
    });
  }

  const count = (all: Record<string, unknown[]>) => Object.values(all).reduce((n, list) => n + list.length, 0);
  const chatCount = count(chat);
  const snapCount = count(snap);
  const conversations = new Set([...Object.keys(chat), ...Object.keys(snap)]).size;

  // De echte export staat van nieuw naar oud.
  for (const list of [...Object.values(chat), ...Object.values(snap)]) {
    list.reverse();
    list.sort((a, b) => times.get(b as object)! - times.get(a as object)!);
  }
  // --- Kapotte items: vijf onleesbaar, één gesprek met een foute vorm, twee zonder bruikbare datum ---
  chat['wout.test']!.splice(20, 0, null, 'kapot', 42, {}, ['x']);
  chat['wout.test']!.splice(40, 0,
    { From: 'wout.test', 'Media Type': 'TEXT', Created: 'geen datum', Content: 'zonder datum', IsSender: false },
    { From: 'wout.test', 'Media Type': 'TEXT', Created: '2021-02-31 25:00:00 UTC', Content: 'onmogelijke datum', IsSender: false });
  (chat as Record<string, unknown>)['kapot.gesprek'] = 'geen lijst';

  const json = (name: string, data: unknown): ZipEntry =>
    ({ name: `json/${name}`, data: Buffer.from(JSON.stringify(data, null, 1)), mtime: Date.UTC(2023, 0, 2), compress: true });
  const person = ([Username, name]: [string, string]) =>
    ({ Username, 'Display Name': name, 'Creation Timestamp': '2018-01-01 10:00:00 UTC', Source: 'Added by Username' });
  const documents: ZipEntry[] = [
    { name: 'index.html', data: Buffer.from('<!doctype html><title>test</title>'), mtime: Date.UTC(2023, 0, 2), compress: true },
    { name: 'html/chat_history.html', data: Buffer.from('<!doctype html><title>test</title>'), mtime: Date.UTC(2023, 0, 2), compress: true },
    json('chat_history.json', chat), json('snap_history.json', snap),
    json('friends.json', { Friends: FRIENDS.map(person), 'Deleted Friends': [person([DELETED, ''])], 'Blocked Users': [] }),
    json('account.json', { 'Basic Information': { Username: SELF, Name: 'Testpersoon' } }),
    json('memories_history.json', { 'Saved Media': saved }),
  ];

  const half = Math.ceil(entries.length / 2);
  const repeated = entries.slice(0, 2);
  const id = '1700000000000';
  return {
    zips: [
      { name: `mydata~${id}.zip`, data: makeZip(documents) },
      { name: `mydata~${id}-2.zip`, data: makeZip(entries.slice(0, half)) },
      { name: `mydata~${id}-3.zip`, data: makeZip([...repeated, ...entries.slice(half), ...memoryEntries]) },
    ],
    entries: [...documents, ...entries, ...memoryEntries],
    expected,
    layers: 3 + 2 + 2,
    helpers: 2,
    counts: {
      chat: chatCount + 2, snap: snapCount, skippedChat: 6, undated: 2, conversations,
      media: entries.length + memoryEntries.length, memories: saved.length, duplicates: repeated.length,
    },
  };
}

/** Voegt een tekstblok toe vóór het laatste blok van een PNG, zodat elk bestand uniek is. */
function boxedPng(base: Buffer, mark: number): Buffer {
  const note = makePngText(`test\0${mark}`);
  return Buffer.concat([base.subarray(0, -12), note, base.subarray(-12)]);
}

function makePngText(value: string): Buffer {
  const body = Buffer.concat([Buffer.from('tEXt'), Buffer.from(value, 'latin1')]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(body.length - 4, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

import { describe, expect, it } from 'vitest';
import { parseAccount, parseHistory, parseMemories, parsePeople, ShapeError, type Counters, type HistoryFile } from '../src/core/parse.ts';
import type { Person } from '../src/core/types.ts';

const counters = (): Counters => ({ skipped: {}, undated: 0, timeConflicts: 0 });
const at = (minute: number, more: object = {}) =>
  ({ From: 'an', 'Media Type': 'TEXT', Created: `2022-07-09 19:${String(minute).padStart(2, '0')}:00 UTC`, Content: `m${minute}`, IsSender: false, ...more });
const chat = (data: unknown): HistoryFile => ({ source: 'chat_history.json', data });
const run = (files: HistoryFile[], count = counters(), people = new Map<string, Person>()) =>
  parseHistory(files, people, 'ik', count, async () => {});

describe('parseHistory', () => {
  it('leest het voorbeeld uit de opdracht', async () => {
    const [conversation] = await run([chat({ vriend123: [{
      From: 'vriend123', 'Media Type': 'TEXT', Created: '2022-07-09 19:47:12 UTC', Content: 'We zijn er bijna!',
      'Conversation Title': null, IsSender: false, IsSaved: true, 'Created(microseconds)': 1657396032000, 'Media IDs': '',
    }] })]);
    expect(conversation).toEqual({ id: 'vriend123', isGroup: false, title: null, messages: [{
      from: 'vriend123', me: false, kind: 'text', rawType: 'TEXT', time: 1657396032000,
      text: 'We zijn er bijna!', mediaIds: [], saved: true,
    }] });
  });

  it('sorteert van oud naar nieuw en houdt bij gelijke tijd de echte volgorde aan', async () => {
    const [c] = await run([chat({ an: [at(3), at(2, { Content: 'tweede' }), at(2, { Content: 'eerste' }), at(1)] })]);
    expect(c!.messages.map(m => m.text)).toEqual(['m1', 'eerste', 'tweede', 'm3']);
  });

  it('houdt een bericht zonder datum naast zijn buur', async () => {
    const count = counters();
    const [c] = await run([chat({ an: [at(3), at(2, { Created: '?', Content: 'zonder' }), at(1)] })], count);
    expect(c!.messages.map(m => [m.text, m.time === null])).toEqual([['m1', false], ['zonder', true], ['m3', false]]);
    expect(count.undated).toBe(1);
  });

  it('slaat kapotte items over en telt ze', async () => {
    const count = counters();
    const result = await run([chat({ an: [null, 'x', 5, [], {}, at(1)], stuk: 'geen lijst', leeg: [] })], count);
    expect(result.map(c => [c.id, c.messages.length])).toEqual([['an', 1], ['leeg', 0]]);
    expect(count.skipped).toEqual({ 'chat_history.json': 6 });
  });

  it('splitst media-ID’s en houdt onbekende types', async () => {
    const [c] = await run([chat({ an: [
      at(1, { 'Media Type': 'MEDIA', 'Media IDs': 'b~een | b~twee' }),
      at(2, { 'Media Type': 'NOTE' }), at(3, { 'Media Type': 'constructor' }),
    ] })]);
    expect(c!.messages.map(m => m.kind)).toEqual(['media', 'voice', 'other']);
    expect(c!.messages[0]!.mediaIds).toEqual(['b~een', 'b~twee']);
    expect(c!.messages[2]!.rawType).toBe('constructor');
  });

  it('voegt snaps in het gesprek en leidt de afzender af', async () => {
    const [c] = await run([
      chat({ an: [at(1), at(3)] }),
      { source: 'snap_history.json', data: { an: [at(2, { From: 'ik', 'Media Type': 'IMAGE', Content: null, IsSender: undefined })] } },
    ]);
    expect(c!.messages.map(m => [m.kind, m.me])).toEqual([['text', false], ['snap-image', true], ['text', false]]);
  });

  it('herkent groepen en gebruikt de laatste titel', async () => {
    const people = new Map([['bo', { username: 'bo', displayName: 'Bo', deleted: false }]]);
    const result = await run([chat({
      g1: [at(1, { 'Conversation Title': 'Oud' }), at(2, { 'Conversation Title': 'Nieuw' })],
      g2: [at(1), at(2, { From: 'bo' })],
      '7c1d3a52-90b4-4e0f-8a6e-2f51c7d0b9e4': [],
      bo: [at(1, { From: 'bo' })],
    })], counters(), people);
    expect(result.map(c => [c.isGroup, c.title])).toEqual([[true, 'Nieuw'], [true, null], [true, null], [false, 'Bo']]);
  });

  it('telt berichten uit twee versies van hetzelfde bestand één keer, maar echte herhalingen niet', async () => {
    const [c] = await run([chat({ an: [at(1), at(1), at(2)] }), chat({ an: [at(1), at(1), at(2), at(3)] })]);
    expect(c!.messages.map(m => m.text)).toEqual(['m1', 'm1', 'm2', 'm3']);
  });

  it('kan een gesprek van 300.000 berichten aan', async () => {
    const list = Array.from({ length: 300_000 }, (_, i) => at(i % 60));
    const [c] = await run([chat({ an: list })]);
    expect(c!.messages).toHaveLength(300_000);
  });

  it('kan tegen vreemde gespreksnamen', async () => {
    const data = JSON.parse(`{"__proto__": [${JSON.stringify(at(1))}], "constructor": []}`);
    expect((await run([chat(data)])).map(c => c.id)).toEqual(['__proto__', 'constructor']);
  });
});

it('parsePeople laat actieve vrienden voorgaan en vult namen aan uit andere lijsten', () => {
  const people = new Map<string, Person>();
  const count = counters();
  parsePeople({
    'Deleted Friends': [{ Username: 'weg', 'Display Name': '' }, { Username: 'an', 'Display Name': 'Oude An' }],
    'Blocked Users': [{ Username: 'weg', 'Display Name': 'Wegge' }, null],
    Friends: [{ Username: 'an', 'Display Name': 'An' }],
    'Iets nieuws': 'tekst',
  }, people, count);
  expect([...people.values()]).toEqual([
    { username: 'an', displayName: 'An', deleted: false },
    { username: 'weg', displayName: 'Wegge', deleted: true },
  ]);
  expect(count.skipped).toEqual({ 'friends.json': 1 });
});

it('parseAccount vindt de eigen gebruikersnaam', () => {
  expect(parseAccount({ 'Basic Information': { Username: 'ik', Name: 'Ik' } })).toEqual({ username: 'ik', displayName: 'Ik', deleted: false });
  expect(parseAccount({})).toBeNull();
});

it('parseMemories leest datum en plaats, en bewaart de downloadlink niet', () => {
  const result = parseMemories({ 'Saved Media': [
    { Date: '2022-06-25 10:00:00 UTC', 'Media Type': 'Image', Location: 'Latitude, Longitude: 50.85, -4.35', 'Download Link': 'https://voorbeeld.invalid/geheim' },
    { Date: '?', 'Media Type': 'Video', Location: 'Latitude, Longitude: 0.0, 0.0' },
  ] }, counters());
  expect(result).toEqual([
    { time: Date.UTC(2022, 5, 25, 10), type: 'image', location: { lat: 50.85, lon: -4.35 } },
    { time: null, type: 'video', location: null },
  ]);
  expect(() => parseMemories([], counters())).toThrow(ShapeError);
});

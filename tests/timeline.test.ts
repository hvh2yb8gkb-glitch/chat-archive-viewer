import { describe, expect, it } from 'vitest';
import { groupColors } from '../src/core/people.ts';
import { buildTimeline, chunk, indexMedia, localDay, visualMedia, type Media } from '../src/core/timeline.ts';
import type { Conversation, FileLink, FileRecord, Message, MessageKind } from '../src/core/types.ts';

// Lokale tijd, zodat de tests in elke tijdzone hetzelfde betekenen.
const at = (day: number, hour = 12, minute = 0) => new Date(2021, 6, day, hour, minute).getTime();
const say = (time: number | null, from = 'an', kind: MessageKind = 'text'): Message =>
  ({ from, me: from === 'ik', kind, rawType: '', time, text: '', mediaIds: [], saved: false });
const talk = (...messages: Message[]): Conversation => ({ id: 'an', isGroup: false, title: null, messages });
const media = (id: number, day: string | null = null, type = 'image', time: number | null = null) =>
  ({ file: { id, type } as FileRecord, link: { file: id, day, time } as FileLink });
const outline = (...args: Parameters<typeof buildTimeline>) => buildTimeline(...args).map(b =>
  b.type === 'day' ? b.day : `${b.from}:${b.entries.map(e => e.message ?? `(${e.media.map(m => m.file.id)})`)}`);

describe('buildTimeline', () => {
  it('zet opeenvolgende berichten van dezelfde persoon samen, per lokale dag', () => {
    expect(outline(talk(say(at(9, 0, 5)), say(at(9)), say(at(9), 'ik'), say(at(9, 23, 59)), say(at(10, 0, 1))), undefined))
      .toEqual(['2021-07-09', 'an:0,1', 'ik:2', 'an:3', '2021-07-10', 'an:4']);
  });
  it('houdt een bericht zonder datum bij zijn buur', () => {
    expect(outline(talk(say(null), say(at(9)), say(null)), undefined)).toEqual(['an:0', '2021-07-09', 'an:1,2']);
  });
  it('verbergt alleen snaps zonder bestand', () => {
    const c = talk(say(at(9)), say(at(9), 'ik', 'snap-image'), say(at(9), 'ik', 'snap-video'), say(at(10), 'an', 'snap-image'));
    const items = new Map<number | null, Media[]>([[2, [media(7)]]]);
    expect(outline(c, items, true)).toEqual(['2021-07-09', 'an:0', 'ik:2']);
    expect(outline(c, items, false)).toEqual(['2021-07-09', 'an:0', 'ik:1,2', '2021-07-10', 'an:3']);
  });
  it('zet media met alleen een dag aan het eind van die dag, ook op een dag zonder berichten', () => {
    const items = new Map<number | null, Media[]>([[null, [media(1, '2021-07-09'), media(2, '2021-07-10'), media(3, '2021-07-12'), media(4, '2021-07-01')]]]);
    expect(outline(talk(say(at(9)), say(at(11))), items)).toEqual([
      '2021-07-01', 'null:(4)', '2021-07-09', 'an:0', 'null:(1)', '2021-07-10', 'null:(2)', '2021-07-11', 'an:1', '2021-07-12', 'null:(3)',
    ]);
  });
  it('zet media zonder bericht maar met een tijdstip op hun plaats, en zonder datum vooraan', () => {
    const items = new Map<number | null, Media[]>([[null, [
      media(1, '2021-07-09', 'image', at(9, 13)), media(2, null), media(3, '2021-07-09'), media(4, '2021-07-10', 'image', at(10, 8)), media(5, '2021-07-10', 'image', at(10, 9)),
    ]]]);
    expect(outline(talk(say(at(9)), say(at(9, 14)), say(at(10))), items)).toEqual([
      'null:(2)', '2021-07-09', 'an:0', 'null:(1)', 'an:1', 'null:(3)', '2021-07-10', 'null:(4),(5)', 'an:2',
    ]);
    expect(outline(talk(), items)).toEqual(['null:(2)', '2021-07-09', 'null:(1),(3)', '2021-07-10', 'null:(4),(5)']);
  });
  it('splitst en verdeelt een lang gesprek zonder iets te verliezen', () => {
    const c = talk(...Array.from({ length: 1000 }, (_, i) => say(at(1 + Math.floor(i / 300)))));
    const chunks = chunk(buildTimeline(c, undefined), 50);
    expect(chunks.length).toBeGreaterThan(9);
    const all = chunks.flat().flatMap(b => b.type === 'group' ? b.entries.map(e => e.message) : []);
    expect(all).toEqual(c.messages.map((_, i) => i));
  });
});

it('indexMedia geeft media aan elk gesprek waar ze thuishoren', () => {
  const files = [{ id: 1, type: 'image' }, { id: 2, type: 'audio' }] as FileRecord[];
  const links = [
    { file: 1, targets: [{ conversation: 'an', message: 3 }, { conversation: 'bo', message: null }] }, { file: 2, targets: [] },
  ] as unknown as FileLink[];
  const index = indexMedia({ files, links });
  expect(index.get('an')!.get(3)!.map(m => m.file.id)).toEqual([1]);
  expect(index.get('bo')!.get(null)!.map(m => m.file.id)).toEqual([1]);
});

it('visualMedia laat spraak weg en houdt de volgorde aan', () => {
  const items = new Map<number | null, Media[]>([[1, [media(5), media(6, null, 'audio')]], [0, [media(9, null, 'video')]]]);
  expect(visualMedia(buildTimeline(talk(say(at(9)), say(at(9))), items)).map(v => v.media.file.id)).toEqual([9, 5]);
});

it('geeft vaste groepskleuren', () => {
  const colors = groupColors(talk(say(1, 'cy'), say(2, 'ik'), say(3, 'an')), 8);
  expect([...colors]).toEqual([['an', 0], ['cy', 1]]);
  expect(localDay(at(9, 0, 0))).toBe('2021-07-09');
});

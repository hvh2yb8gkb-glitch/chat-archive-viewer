import { describe, expect, it } from 'vitest';
import { fold, searchMessages, searchWords, snippet } from '../src/core/search.ts';
import { daysIn, groupByDate, type Block, type Media } from '../src/core/timeline.ts';
import type { Conversation, FileLink, FileRecord } from '../src/core/types.ts';

const talk = (id: string, ...rows: [string, number | null][]): Conversation => ({
  id, isGroup: false, title: null,
  messages: rows.map(([text, time]) => ({ from: id, me: false, kind: 'text', rawType: '', time, text, mediaIds: [], saved: false })),
});
const find = async (query: string, ...list: Conversation[]) =>
  (await searchMessages(list, searchWords(query))).map(h => `${h.conversation.id}${h.message}`);

describe('zoeken', () => {
  it('let niet op hoofdletters en accenten', async () => {
    expect(fold('Café ÉÉN Straße')).toBe('cafe een straße');
    const c = talk('a', ['Naar het café', 1], ['CAFE', 2], ['cafe\u0301 dan', 3], ['thee', 4]);
    expect(await find('cafe', c)).toEqual(['a2', 'a1', 'a0']);
    expect(await find('Café', c)).toEqual(['a2', 'a1', 'a0']);
  });
  it('vraagt alle woorden, in elke volgorde', async () => {
    const c = talk('a', ['de tent is mee', 1], ['de tent', 2], ['mee met de tent', 3]);
    expect(await find(' mee  tent ', c)).toEqual(['a2', 'a0']);
  });
  it('zet het nieuwste bericht eerst, over gesprekken heen, en onbekende datums achteraan', async () => {
    expect(await find('x', talk('a', ['x', null], ['x', 5], ['x', 9]), talk('b', ['x', 7]))).toEqual(['a2', 'b0', 'a1', 'a0']);
  });
  it('vindt niets bij een lege vraag en leest tekens als gewone tekst', async () => {
    const c = talk('a', ['wat? (.*) [x', 1], ['😀 ok', 2]);
    expect(await find('   ', c)).toEqual([]);
    expect(await find('(.*) [', c)).toEqual(['a0']);
    expect(await find('😀', c)).toEqual(['a1']);
  });
  it('stopt als er iets anders getypt is', async () => {
    const big = talk('a', ['een café om de hoek', 1]);
    big.messages = Array.from({ length: 300_000 }, () => big.messages[0]!);
    const stop = new AbortController();
    const running = searchMessages([big], ['cafe'], stop.signal);
    stop.abort();
    await expect(running).rejects.toThrow();
  });
});

describe('snippet', () => {
  const show = (text: string, query: string) => snippet(text, searchWords(query)).map(p => p.hit ? `[${p.text}]` : p.text).join('');
  it('markeert in de oorspronkelijke tekst', () => {
    expect(show('Eén Café 😀 cafe', 'cafe een')).toBe('[Eén] [Café] 😀 [cafe]');
    expect(show('cafe\u0301!', 'cafe')).toMatch(/^\[cafe\]/);
    expect(show('haha', 'ha')).toBe('[haha]');
  });
  it('knipt een lang bericht rond de vondst, zonder een teken te breken', () => {
    const text = show(`${'😀 woord '.repeat(40)}schat ${'einde '.repeat(60)}`, 'schat');
    expect(text).toMatch(/^…/);
    expect(text).toMatch(/…$/);
    expect(text).toContain('[schat]');
    expect(text.length).toBeLessThan(200);
    expect(text.isWellFormed()).toBe(true);
  });
});

it('groupByDate zet nieuwste eerst, dubbele één keer en zonder datum achteraan', () => {
  const at = (month: number, day: number) => new Date(2021, month - 1, day, 12).getTime();
  const item = (id: number, time: number | null, day: string | null = null) => ({ file: { id } as FileRecord, link: { time, day } as FileLink }) as Media;
  const twice = item(3, at(6, 2));
  expect(groupByDate([item(1, null), item(2, at(5, 9)), twice, item(4, null, '2021-06-30'), twice, item(5, at(6, 2) + 1000), item(6, null, '2021-05-09')], 'month')
    .map(m => `${m.date}: ${m.items.map(i => i.file.id)}`)).toEqual(['2021-06: 4,5,3', '2021-05: 2,6', 'null: 1']);
});

it('daysIn telt de regels per dag', () => {
  const group = (n: number): Block => ({ type: 'group', from: 'a', me: false, entries: Array.from({ length: n }, () => ({ message: 0, content: null, media: [] })) });
  expect([...daysIn([group(1), { type: 'day', day: '2021-01-01' }, group(2), group(3), { type: 'day', day: '2021-01-05' }, group(1)])])
    .toEqual([['2021-01-01', 5], ['2021-01-05', 1]]);
});

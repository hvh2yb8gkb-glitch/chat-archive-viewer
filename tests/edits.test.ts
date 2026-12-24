import { describe, expect, it } from 'vitest';
import { editsFromJson, editsToJson, noEdits, Workspace } from '../src/core/edits.ts';
import { summarize } from '../src/core/summary.ts';
import type { Archive, Conversation, FileLink, FileRecord, Message } from '../src/core/types.ts';

const T = Date.UTC(2021, 6, 9, 12);
const say = (from: string): Message => ({ from, me: from === 'ik', kind: 'media', rawType: '', time: T, text: '', mediaIds: [], saved: false });
const talk = (id: string, title: string | null, ...from: string[]): Conversation => ({ id, isGroup: id === 'groep', title, messages: from.map(say) });
const link = (file: number, more: Partial<FileLink>): FileLink => ({
  file, place: 'unlinked', method: null, certainty: null, targets: [], suggestions: [], layer: null, time: null, day: '2021-07-09', location: null, ...more,
});
const to = (conversation: string, message: number | null = 0) => ({ conversation, message });

function archive(): Archive {
  const links = [
    link(0, { suggestions: ['an', 'bo'] }),
    link(1, { place: 'chat', method: 'day', certainty: 'probable', targets: [to('an')], time: T }),
    link(2, { place: 'chat', method: 'time', certainty: 'almost', targets: [to('an'), to('bo'), to('cy')], time: T }),
    link(3, { place: 'memory' }),
    link(4, { suggestions: ['bo'] }),
  ];
  return {
    self: { username: 'ik', displayName: 'Ik Zelf', deleted: false },
    people: [
      { username: 'an', displayName: 'An', deleted: false }, { username: 'cy', displayName: null, deleted: true },
      { username: 'dirk', displayName: 'Dirk', deleted: false }, { username: 'ik', displayName: 'Ik Zelf', deleted: false },
    ],
    conversations: [talk('an', 'An', 'an', 'ik'), talk('bo', null, 'bo'), talk('cy', null, 'cy'), talk('groep', null, 'an', 'zed', 'ik')],
    memories: [], links,
    files: links.map(l => ({ id: l.file, key: `f${l.file}|10`, type: 'image', role: 'main' }) as FileRecord),
    report: { problems: [], skipped: {}, undated: 0, timeConflicts: 0, duplicates: 0, timeChecks: [] },
  };
}
const targets = (work: Workspace, file: number) => work.links[file]!.targets.map(t => `${t.conversation}:${t.message}`);

describe('Workspace', () => {
  it('koppelt zelf, telt mee en maakt stap voor stap ongedaan', () => {
    const source = archive();
    const before = structuredClone(source);
    const work = new Workspace(source);
    const places = () => { const { places, media } = summarize({ ...source, links: work.links }); expect(Object.values(places).reduce((a, b) => a + b)).toBe(media); return places; };
    work.link([0, 4], 'bo');
    expect(work.links[0]).toMatchObject({ place: 'chat', method: 'manual', certainty: 'certain', targets: [to('bo', null)], day: '2021-07-09' });
    expect(places()).toMatchObject({ manual: 2, unlinked: 0 });
    work.link([0], 'an');
    expect(targets(work, 0)).toEqual(['an:null']);
    work.undo();
    expect(targets(work, 0)).toEqual(['bo:null']);
    work.undo();
    expect(places()).toMatchObject({ manual: 0, unlinked: 2 });
    expect(work.edits).toEqual(noEdits());
    expect(work.canUndo).toBe(false);
    expect(source).toEqual(before);
  });
  it('haalt een foute koppeling weg, en zet haar bevestigd terug op het bericht', () => {
    const work = new Workspace(archive());
    work.unlink([1], 'an');
    // De tijd kwam van het verkeerde bericht en vervalt.
    expect(work.links[1]).toMatchObject({ place: 'unlinked', certainty: null, time: null, day: '2021-07-09' });
    expect(work.suggest([1]).map(c => c.id)).toEqual(['an', 'bo', 'cy', 'groep']);
    work.link([1], 'an');
    expect(work.links[1]).toMatchObject({ method: 'manual', certainty: 'certain', targets: [to('an')], time: T });
  });
  it('laat een snap naar drie personen bij de andere twee staan', () => {
    const work = new Workspace(archive());
    work.unlink([2], 'bo');
    expect(work.links[2]).toMatchObject({ method: 'time', certainty: 'almost', targets: [to('an'), to('cy')] });
    work.unlink([2], 'an');
    work.unlink([2], 'cy');
    expect(work.links[2]!.place).toBe('unlinked');
  });
  it('vergeet een eigen koppeling die weer los is, in plaats van ze te bewaren', () => {
    const work = new Workspace(archive());
    work.link([0], 'an');
    work.unlink([0], 'an');
    expect(work.edits.links.size).toBe(0);
  });
  it('biedt ook vrienden zonder gesprek aan, maar niet jezelf', () => {
    const work = new Workspace(archive());
    expect(work.choices.map(c => c.id)).toEqual(['an', 'bo', 'cy', 'groep', 'dirk']);
    expect(work.conversations).toHaveLength(4);
    work.link([0], 'dirk');
    expect(work.conversations.at(-1)).toMatchObject({ id: 'dirk', title: 'Dirk', messages: [] });
    work.undo();
    expect(work.conversations).toHaveLength(4);
  });
  it('zet het gesprek dat bij de meeste bestanden past bovenaan', () => {
    expect(new Workspace(archive()).suggest([0, 4]).map(c => c.id)).toEqual(['bo', 'an']);
  });
  it('negeert koppelingen naar onbekende bestanden en gesprekken, en raakt Memories niet aan', () => {
    const edits = noEdits();
    edits.links.set('weg|1', ['an']).set('f0|10', ['bestaat-niet']).set('f3|10', ['an']).set('f4|10', ['bestaat-niet', 'an']);
    const work = new Workspace(archive(), edits);
    expect(work.links.map(l => l.place)).toEqual(['unlinked', 'chat', 'chat', 'memory', 'chat']);
    expect(targets(work, 4)).toEqual(['an:null']);
    // Ze blijven bewaard voor als het andere deel van de export er wel bij is.
    expect(work.edits.links.size).toBe(4);
  });
  it('geeft alleen personen zonder bekende naam een eigen naam', () => {
    const work = new Workspace(archive());
    const [an, bo, , group] = work.conversations;
    expect(work.nameless(an!)).toEqual([]);
    expect(work.nameless(bo!)).toEqual(['bo']);
    expect(work.nameless(group!)).toEqual(['groep', 'zed']);
    work.rename([['bo', '  Bo   de  Wit '], ['zed', '']]);
    expect([work.title(bo!), work.person('zed'), work.title(an!)]).toEqual(['Bo de Wit', 'zed', 'An']);
    work.rename([['bo', 'Bo de Wit']]);
    work.undo();
    expect(work.title(bo!)).toBe('bo');
  });
});

describe('koppelingen als bestand', () => {
  it('komt er hetzelfde weer uit, ook met vreemde sleutels', () => {
    const edits = noEdits();
    edits.links.set('f0|10', ['an']).set('f1|10', []).set('__proto__', ['bo']);
    edits.names.set('constructor', 'Bo "x" 😀');
    expect(editsFromJson(editsToJson(edits))).toEqual(edits);
  });
  it('weigert een ander bestand en laat kapotte regels weg', () => {
    for (const text of ['', 'null', '[]', '{}', '{"format":"iets"}', 'kapot']) expect(editsFromJson(text)).toBeNull();
    const text = JSON.stringify({ format: 'chatarchief-koppelingen', links: { a: ['x', 'x'], b: 'x', c: [1] }, names: { p: 'P', q: 5, r: ' ' } });
    expect(editsFromJson(text)).toEqual({ links: new Map([['a', ['x']]]), names: new Map([['p', 'P']]) });
    expect(editsFromJson('{"format":"chatarchief-koppelingen","links":[1],"names":null}')).toEqual(noEdits());
  });
  it('voegt samen, meldt wat niet past en is terug te draaien', () => {
    const work = new Workspace(archive());
    work.link([0], 'an');
    const loaded = noEdits();
    loaded.links.set('f0|10', ['bo']).set('elders|1', ['an']);
    loaded.names.set('bo', 'Bo');
    expect(work.merge(loaded)).toEqual({ links: 1, names: 1, unused: 1 });
    expect(targets(work, 0)).toEqual(['bo:null']);
    work.undo();
    expect(targets(work, 0)).toEqual(['an:null']);
    expect(work.edits.names.size).toBe(0);
  });
});

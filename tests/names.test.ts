import { describe, expect, it } from 'vitest';
import { classify, isJunk, missingParts, parsePart } from '../src/core/names.ts';

const ID = '3f1c9a52-90b4-4e0f-8a6e-2f51c7d0b9e4';

describe('classify', () => {
  it.each([
    ['chat_media/2021-03-15_b~EiQSFx_y-z.jpg', 'chat', 'main', 'image', 'b~EiQSFx_y-z', '2021-03-15'],
    [`x/chat_media/2021-04-20_media~${ID}.mp4`, 'chat', 'main', 'video', `media~${ID}`, '2021-04-20'],
    [`2021-04-20_overlay~${ID}.png`, 'chat', 'overlay', 'image', `overlay~${ID}`, '2021-04-20'],
    [`chat_media/2021-04-20_thumbnail~${ID}.jpg`, 'chat', 'thumbnail', 'image', `thumbnail~${ID}`, '2021-04-20'],
    [`chat_media/2021-04-20_metadata~${ID}`, 'chat', 'metadata', 'unknown', `metadata~${ID}`, '2021-04-20'],
    [`memories/2022-06-25_${ID}-main.jpg`, 'memory', 'main', 'image', ID, '2022-06-25'],
    [`2022-06-25_${ID}-overlay.png`, 'memory', 'overlay', 'image', ID, '2022-06-25'],
    ['chat_media/zonder-datum.jpg', 'chat', 'main', 'image', 'zonder-datum', null],
  ])('%s', (path, kind, role, type, mediaId, day) => {
    expect(classify(path)).toEqual({ kind, role, type, mediaId, day });
  });
  it('vindt JSON op naam en laat plaatjes van de webpagina weg', () => {
    expect(classify('ergens/anders/Chat_History.json').kind).toBe('json');
    expect(classify('html/ghost.png').kind).toBe('other');
    expect(classify('index.html').kind).toBe('other');
  });
});

it('herkent systeemresten', () => {
  expect(isJunk('__MACOSX/chat_media/._2021.jpg')).toBe(true);
  expect(isJunk('chat_media/.DS_Store')).toBe(true);
  expect(isJunk('chat_media/2021-03-15_b~x.jpg')).toBe(false);
});

it('leest deelnummers', () => {
  expect(parsePart('mydata~1700000000000.zip')).toEqual({ exportId: '1700000000000', part: 1 });
  expect(parsePart('mydata~1700000000000-12.zip')).toEqual({ exportId: '1700000000000', part: 12 });
  expect(parsePart('mydata~1700000000000-2 (1).zip')).toEqual({ exportId: '1700000000000', part: 2 });
  expect(parsePart(`mydata~${ID}.zip`)).toEqual({ exportId: ID, part: 1 });
  expect(parsePart('mydata~1700000000000-3')).toEqual({ exportId: '1700000000000', part: 3 });
  expect(parsePart('vakantie.zip')).toBeNull();
  expect(missingParts([1, 4, 2])).toEqual([3]);
  expect(missingParts([2])).toEqual([1]);
  expect(missingParts([])).toEqual([]);
});

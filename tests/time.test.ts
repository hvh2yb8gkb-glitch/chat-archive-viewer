import { describe, expect, it } from 'vitest';
import { dosTimeToUtc, epochToMs, messageTime, parseCreated } from '../src/core/time.ts';

const T = Date.UTC(2022, 6, 9, 19, 47, 12);

describe('parseCreated', () => {
  it('leest de UTC-notatie, ongeacht de tijdzone van de computer', () => {
    expect(parseCreated('2022-07-09 19:47:12 UTC')).toBe(T);
    expect(parseCreated('2022-07-09T19:47:12.250Z')).toBe(T + 250);
  });
  it.each(['', 'geen datum', '2021-02-31 10:00:00 UTC', '2021-13-01 10:00:00 UTC', '2021-01-01 25:00:00 UTC', null, 5])(
    'weigert %s', value => expect(parseCreated(value)).toBeNull());
});

describe('epochToMs', () => {
  it('herkent de eenheid aan de grootte', () => {
    expect(epochToMs(T / 1000)).toBe(T);
    expect(epochToMs(T + 7)).toBe(T + 7);
    expect(epochToMs((T + 7) * 1000)).toBe(T + 7);
    expect(epochToMs(String(T))).toBe(T);
  });
  it.each([0, -5, NaN, '', 'x', null, undefined])('weigert %s', value => expect(epochToMs(value)).toBeNull());
});

describe('messageTime', () => {
  it('gebruikt het getal als het bij Created past', () => {
    expect(messageTime('2022-07-09 19:47:12 UTC', T + 640)).toEqual({ time: T + 640, conflict: false });
  });
  it('kiest Created en meldt het verschil als ze elkaar tegenspreken', () => {
    expect(messageTime('2022-07-09 19:47:12 UTC', T + 3_600_000)).toEqual({ time: T, conflict: true });
  });
  it('valt terug op het veld dat wel leesbaar is', () => {
    expect(messageTime('kapot', T).time).toBe(T);
    expect(messageTime('2022-07-09 19:47:12 UTC', undefined).time).toBe(T);
    expect(messageTime(undefined, undefined).time).toBeNull();
  });
});

it('dosTimeToUtc leest de zip-tijd als UTC', () => {
  const raw = ((2022 - 1980) << 9 | 7 << 5 | 9) * 65536 + (19 << 11 | 47 << 5 | 6);
  expect(dosTimeToUtc(raw)).toBe(T);
  expect(dosTimeToUtc(0)).toBeNull();
});

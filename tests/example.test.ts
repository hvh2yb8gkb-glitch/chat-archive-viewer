import { expect, it, vi } from 'vitest';

it.each(['nl', 'en'])('het voorbeeld heeft in het %s precies genoeg teksten', async language => {
  vi.resetModules();
  vi.stubGlobal('localStorage', { getItem: () => language });
  const { t } = await import('../src/i18n.ts');
  const { SCRIPT } = await import('../src/example/example.ts');
  expect(t.example.notice).toContain(language === 'nl' ? 'Voorbeeld' : 'Example');
  const wanted = Object.entries(SCRIPT).map(([id, lines]) => [id, lines.filter(line => line.split(' ').length === 3).length]);
  expect(Object.entries(t.example.talk).map(([id, texts]) => [id, texts.length])).toEqual(wanted);
  vi.unstubAllGlobals();
});

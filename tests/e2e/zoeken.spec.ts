import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { XSS } from '../../scripts/testdata.ts';
import { makeZip, type ZipEntry } from '../../scripts/zip-schrijver.ts';
import { chat, made, openChats, test } from './basis.ts';

const DAY = 86_400_000;
const allSearch = (page: Page) => page.getByRole('searchbox', { name: 'Zoek een naam of bericht' });
const gallery = (page: Page) => page.locator('.gallery');
const fixture = (name: string) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url));
const zip = (entries: ZipEntry[]) => [{ name: 'a.zip', mimeType: 'application/zip', buffer: makeZip(entries) }];

test('zoekt in alle berichten en springt naar het resultaat', async ({ app }) => {
  await openChats(app);
  await allSearch(app).fill('ONMOGELIJKE');
  await expect(app.locator('.hit')).toHaveCount(1);
  await expect(app.locator('.hit')).toContainText('Datum onbekend');
  await expect(app.locator('.sidebar .none')).toHaveText('1 bericht gevonden');

  // Een bericht met HTML blijft tekst, ook met markering.
  await allSearch(app).fill('onerror=alert(1)>');
  await expect(app.locator('.hit .text')).toHaveText(XSS);
  await expect(app.locator('.hit mark')).toHaveText('onerror=alert(1)>');
  await app.locator('.hit').click();
  await expect(app.locator('h2').filter({ hasText: 'Milan' })).toBeVisible();
  await expect(app.locator('.row.found')).toHaveText(new RegExp(`^${XSS.replace(/[()]/g, '\\$&')}`));
  await expect(app.locator('.row.found')).toBeInViewport();
  await expect(app.locator('.row.found')).toBeFocused();
  await expect(chat(app, 'Milan')).toHaveAttribute('aria-current', 'true');
});

test('toont namen en berichten naast elkaar, in stappen, en blijft vlot', async ({ app }) => {
  await openChats(app);
  await allSearch(app).fill('wout');
  await expect(app.locator('.chat:visible')).toHaveCount(1);
  await allSearch(app).fill('straks bellen');
  await expect(app.locator('.hit')).toHaveCount(50);
  await expect(app.locator('.chat:visible')).toHaveCount(0);
  await app.getByRole('button', { name: 'Toon meer berichten' }).click();
  await expect(app.locator('.hit')).toHaveCount(100);
  await expect(app.locator('.hit').nth(50)).toBeFocused();
  // Een resultaat midden in het gesprek van 20.000 berichten.
  await app.locator('.hit', { hasText: 'Lotte' }).last().click();
  await expect(app.locator('.row.found')).toBeInViewport();
  await expect(app.locator('.row.found')).toContainText('Kan je mij straks even bellen?');

  const slowest = await app.evaluate(async () => {
    let worst = 0;
    const watch = new PerformanceObserver(list => { for (const e of list.getEntries()) worst = Math.max(worst, e.duration); });
    watch.observe({ type: 'longtask' });
    const input = document.querySelector<HTMLInputElement>('.sidebar input')!;
    for (const text of ['e', 'ee', 'een', 'een dag', '']) {
      input.value = text;
      input.dispatchEvent(new Event('input'));
      await new Promise(ok => setTimeout(ok, 300));
    }
    return worst;
  });
  test.info().annotations.push({ type: 'zoeken', description: `langste taak ${slowest} ms` });
  expect(slowest).toBeLessThan(200);
  await expect(app.locator('.hit')).toHaveCount(0);
  await expect(app.locator('.chat:visible')).toHaveCount(10);
});

test('zoekt in één gesprek met Enter en de knoppen', async ({ app }) => {
  await openChats(app);
  await chat(app, 'Lotte').click();
  await app.getByRole('button', { name: 'Zoek in dit gesprek' }).click();
  const input = app.getByRole('searchbox', { name: 'Zoek in dit gesprek' });
  await expect(input).toBeFocused();
  await input.fill('koffie');
  const count = app.locator('.find .count');
  await expect(count).toHaveText(/^1 van [\d.]+$/);
  const found = app.locator('.row.found');
  const number = () => found.getAttribute('data-message').then(Number);
  const first = await number();
  await input.press('Enter');
  await expect(count).toHaveText(/^2 van/);
  expect(await number()).toBeLessThan(first);
  await expect(found).toBeInViewport();
  await expect(input).toBeFocused();
  await input.press('Shift+Enter');
  await expect(count).toHaveText(/^1 van/);
  expect(await number()).toBe(first);
  await input.fill('bestaat niet');
  await expect(count).toHaveText('Niets gevonden.');
  await input.press('Escape');
  await expect(app.locator('.find')).toHaveCount(0);
  await expect(app.getByRole('button', { name: 'Zoek in dit gesprek' })).toBeFocused();
});

test('gaat naar een datum, met alleen dagen waarop iets staat', async ({ app }) => {
  await openChats(app);
  await chat(app, 'Lotte').click();
  await app.getByRole('button', { name: 'Ga naar datum' }).click();
  const dialog = app.getByRole('dialog', { name: 'Ga naar datum' });
  await dialog.getByRole('combobox').selectOption({ label: 'Juni 2020' });
  // 1 juni 2020 was een maandag, dus zonder lege vakjes ervoor.
  await expect(dialog.locator('.days').last().locator('> *').first()).toHaveText('1');
  const day = dialog.locator('button[title]').nth(10);
  const label = (await day.getAttribute('aria-label'))!;
  await day.focus();
  await app.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  const title = app.locator('.day:focus');
  expect(label.startsWith(await title.innerText())).toBe(true);
  const [top, viewTop] = await Promise.all([title.boundingBox(), app.locator('.messages').boundingBox()]);
  expect(Math.abs(top!.y - viewTop!.y - 12)).toBeLessThan(2);

  // De kalender opent bij de dag die in beeld staat; Escape verandert niets.
  await app.getByRole('button', { name: 'Ga naar datum' }).click();
  await expect(dialog.locator('[aria-current=date]')).toHaveAttribute('aria-label', label);
  await app.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // Terug naar de allereerste dag.
  await app.getByRole('button', { name: 'Ga naar datum' }).click();
  await dialog.getByRole('combobox').selectOption({ index: 0 });
  await expect(dialog.getByRole('button', { name: 'Vorige maand' })).toHaveAttribute('aria-disabled', 'true');
  await dialog.locator('button[title]').first().click();
  await expect(app.locator('[data-message="0"]')).toBeInViewport();
});

test('toont het fotoraster van een gesprek en gaat van daaruit terug', async ({ app }) => {
  await openChats(app);
  await chat(app, 'Milan').click();
  const before = await app.locator('.messages').evaluate(node => node.scrollTop -= 700);
  await app.getByRole('button', { name: 'Foto\'s' }).click();
  const total = await app.locator('.title span').innerText()
    .then(text => /(\d+) foto's, (\d+) video's/.exec(text)!.slice(1).reduce((n, x) => n + Number(x), 0));
  await expect(gallery(app).locator('.tile')).toHaveCount(total);
  await expect(gallery(app).locator('h3').first()).toHaveText(/^Maart 2021\d+$/);
  // Elke video krijgt een stilstaand beeld, zonder open speler.
  const videos = gallery(app).locator('.tile[aria-label^=Video]');
  await expect(videos.locator('canvas')).toHaveCount(await videos.count());
  await expect(gallery(app).locator('video')).toHaveCount(0);
  await expect(gallery(app).locator('.layer').first()).toBeVisible();

  // Nog eens klikken sluit het raster; het gesprek staat waar het stond.
  await app.getByRole('button', { name: 'Foto\'s' }).click();
  await expect(gallery(app)).toHaveCount(0);
  expect(await app.locator('.messages').evaluate(node => node.scrollTop)).toBeCloseTo(before, 0);

  await app.getByRole('button', { name: 'Foto\'s' }).click();
  await gallery(app).locator('.tile').last().click();
  await expect(app.locator('.viewer .caption')).toContainText(`${total} van ${total}`);
  await app.getByRole('button', { name: 'Toon in gesprek' }).click();
  await expect(gallery(app)).toHaveCount(0);
  await expect(app.locator('.row.found .tile')).toBeInViewport();
});

test('toont Memories met laag, datum en plaats', async ({ app }) => {
  await openChats(app);
  const button = app.getByRole('button', { name: /^Memories/ });
  await expect(button).toHaveText(`Memories${made.counts.memories}`);
  await button.click();
  await expect(app.locator('.title')).toHaveText('Memories5 foto\'s, 2 video\'s');
  await expect(gallery(app).locator('.tile')).toHaveCount(7);
  await expect(gallery(app).locator('.layer')).toHaveCount(2);
  await expect(button).toHaveAttribute('aria-current', 'true');
  // Nieuwste eerst, dus de oudste staat achteraan.
  await gallery(app).locator('.tile').last().click();
  const viewer = app.locator('.viewer');
  await expect(viewer.locator('.caption')).toContainText('Maandag 20 juni 2022, 17:20');
  await expect(viewer.locator('.caption')).toContainText('Locatie: 50.8500, 4.3500');
  await expect(viewer.getByRole('button', { name: 'Toon in gesprek' })).toHaveCount(0);
  await app.keyboard.press('ArrowLeft');
  await expect(viewer.locator('.caption')).toContainText('21 juni 2022');
  await expect(viewer.locator('.caption')).not.toContainText('Locatie');
});

test('zegt het als Memories niet in de export zitten, en toont een losse laag apart', async ({ app }) => {
  const mtime = Date.UTC(2022, 5, 1);
  const saved = [1, 2, 3].map(d => ({ Date: `2022-06-0${d} 10:00:00 UTC`, 'Media Type': 'Image' }));
  await openChats(app, zip([
    { name: 'json/memories_history.json', data: Buffer.from(JSON.stringify({ 'Saved Media': saved })), mtime },
    { name: 'json/chat_history.json', data: Buffer.from('{"an":[{"From":"an","Media Type":"TEXT","Created":"2021-07-09 10:00:00 UTC","Content":"hoi"}]}'), mtime },
    { name: 'memories/2022-06-01_AAAAAAAA-1111-4111-8111-111111111111-main.jpg', data: fixture('foto-1.jpg'), mtime },
    { name: 'memories/2022-06-05_BBBBBBBB-1111-4111-8111-111111111111-overlay.png', data: fixture('laag.png'), mtime },
  ]));
  await app.getByRole('button', { name: /^Memories/ }).click();
  await expect(app.locator('.about')).toHaveText('De export noemt 3 Memories, maar bevat er 1 als bestand.');
  await expect(app.getByRole('button', { name: 'Losse laag' })).toBeVisible();
});

test('scrolt vlot door 6.000 Memories met honderden video\'s', async ({ app }) => {
  const [photo, video] = [fixture('foto-1.jpg'), fixture('video.mp4')];
  const entries = Array.from({ length: 6000 }, (_, i): ZipEntry => {
    const mtime = Date.UTC(2018, 0, 1) + Math.floor(i / 4) * DAY + i * 1000;
    const id = `${String(i).padStart(8, '0')}-1111-4111-8111-111111111111`;
    // De nieuwste 300 zijn allemaal video: meer dan er spelers tegelijk open mogen.
    const isVideo = i >= 5700;
    const data = Buffer.concat([isVideo ? video : photo, Buffer.from(isVideo ? '\0\0\0\x0cfree' : '    '), Buffer.from(String(i).padStart(4, '0'))]);
    return { name: `memories/${new Date(mtime).toISOString().slice(0, 10)}_${id}-main.${isVideo ? 'mp4' : 'jpg'}`, data, mtime };
  });
  entries.push({ name: 'json/chat_history.json', data: Buffer.from('{"an":[]}'), mtime: Date.UTC(2023, 0, 2) });
  await app.setViewportSize({ width: 1900, height: 1000 });
  await openChats(app, zip(entries));
  await app.getByRole('button', { name: /^Memories/ }).click();
  // 2022 telt maar een paar weken. In een laag venster maakt het plaats voor 2021.
  await expect(app.locator('.year')).toHaveText(['2022', '2021', '2020', '2019', '2018']);
  await app.setViewportSize({ width: 1900, height: 700 });
  await expect(app.locator('.year')).toHaveText(['2021', '2020', '2019', '2018']);
  await app.setViewportSize({ width: 1900, height: 1000 });
  // Alle video's in beeld krijgen een beeld, geen enkele valt uit.
  const visible = () => app.evaluate(() => {
    const view = document.querySelector('.gallery')!.getBoundingClientRect();
    const tiles = [...document.querySelectorAll('.gallery .tile')].filter(n => { const r = n.getBoundingClientRect(); return r.bottom > view.top && r.top < view.bottom; });
    return { tiles: tiles.length, ready: tiles.filter(n => n.querySelector('canvas') || n.querySelector('img')?.naturalWidth).length, broken: document.querySelectorAll('.broken').length };
  });
  await expect.poll(async () => { const v = await visible(); return v.tiles > 30 && v.ready === v.tiles; }, { timeout: 20_000 }).toBe(true);
  expect((await visible()).broken).toBe(0);

  const result = await app.evaluate(async () => {
    const box = document.querySelector('.gallery')!;
    const gaps: number[] = [];
    let most = 0, last = performance.now();
    const height = box.scrollHeight;
    for (let i = 0; i <= 250; i++) {
      box.scrollTop = height * i / 250;
      await new Promise(requestAnimationFrame);
      gaps.push(performance.now() - last);
      most = Math.max(most, box.querySelectorAll('.tile').length);
      last = performance.now();
    }
    gaps.sort((a, b) => a - b);
    return { most, p95: gaps[237]!, slowest: gaps.at(-1)!, grown: Math.abs(box.scrollHeight - height) };
  });
  test.info().annotations.push({ type: 'raster', description: JSON.stringify(result) });
  expect(result.grown).toBeLessThan(2);
  expect(result.most).toBeLessThan(1500);
  expect(result.p95).toBeLessThan(60);
  await expect.poll(async () => { const v = await visible(); return v.tiles > 0 && v.ready === v.tiles; }).toBe(true);
});

test('past op een smal scherm en brengt je terug bij het zoekresultaat', async ({ app }) => {
  await app.setViewportSize({ width: 390, height: 780 });
  await openChats(app);
  await allSearch(app).fill('wissel');
  await app.locator('.hit').first().click();
  await expect(app.locator('.row.found')).toBeInViewport();
  await app.getByRole('button', { name: 'Zoek in dit gesprek' }).click();
  const width = () => app.evaluate(() => document.documentElement.scrollWidth);
  expect(await width()).toBe(390);
  await app.getByRole('button', { name: 'Foto\'s' }).click();
  await expect(gallery(app).locator('.tile').first()).toBeVisible();
  expect(await width()).toBe(390);
  await app.getByRole('button', { name: 'Terug naar de lijst' }).click();
  await expect(app.locator('.hit').first()).toBeFocused();
});

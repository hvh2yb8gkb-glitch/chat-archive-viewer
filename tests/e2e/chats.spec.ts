import { readFile } from 'node:fs/promises';
import { expect, type Locator, type Page } from '@playwright/test';
import { BIG, XSS } from '../../scripts/testdata.ts';
import { makeZip } from '../../scripts/zip-schrijver.ts';
import { chat, made, openChats, test } from './basis.ts';

const messages = (page: Page) => page.locator('.messages');
const loaded = (image: Locator) => expect.poll(() => image.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);

/** Scrolt omhoog tot dit element er staat, en geeft het eerste terug. */
async function scrollUpTo(page: Page, target: Locator, step = 3000, wait = 30): Promise<Locator> {
  await expect.poll(async () => {
    if (await target.count()) return true;
    await messages(page).evaluate((node, by) => { node.scrollTop -= by; }, step);
    return false;
  }, { timeout: 30_000, intervals: [wait] }).toBe(true);
  // Bij het scrollen komen er elementen bij, dus zet er één vast.
  const id = await target.first().evaluate(node => node.id ||= `vast-${Math.random()}`);
  const pinned = page.locator(`[id="${id}"]`);
  await pinned.scrollIntoViewIfNeeded();
  return pinned;
}

test('toont de lijst op volgorde en opent een gesprek bij het laatste bericht', async ({ app }) => {
  await openChats(app);
  await expect(app.locator('.chat .name')).toHaveText(['Sara', 'Lotte', 'Milan', 'Kampgroep', 'Wout', 'Emma', 'Fien', 'oude_vriend99', 'Noah', 'Jules']);
  await chat(app, 'Sara').click();
  await expect(app.locator('.title h2')).toHaveText('Sara');
  await expect(app.locator('.row').last()).toBeInViewport();
  await expect(app.locator('.row').last()).toContainText('na de wissel');
  // Beide berichten zijn om 02:30, één keer in zomertijd en één keer in wintertijd.
  await expect(app.locator('.row .time').last()).toHaveText('02:30');
  await expect(app.locator('.day').last()).toHaveText('Zondag 30 oktober 2022');
  await expect(chat(app, 'Sara')).toHaveAttribute('aria-current', 'true');
  await chat(app, 'Jules').click();
  await expect(messages(app)).toHaveText('In dit gesprek staan geen berichten.');
});

test('scrolt vlot en zonder sprongen door 20.000 berichten', async ({ app }) => {
  await openChats(app);
  await chat(app, 'Lotte').click();
  const result = await app.evaluate(async () => {
    const box = document.querySelector('.messages')!;
    const frame = () => new Promise<number>(ok => requestAnimationFrame(ok));
    const seen = new Set<string>();
    const gaps: number[] = [];
    let worstJump = 0, mostRows = 0, last = await frame();
    while (!seen.has('0')) {
      const view = box.getBoundingClientRect();
      const rows = [...box.querySelectorAll<HTMLElement>('[data-message]')];
      mostRows = Math.max(mostRows, rows.length);
      for (const row of rows) seen.add(row.dataset['message']!);
      // Volg een bericht in beeld: het mag alleen verschuiven door ons eigen scrollen.
      const row = rows.find(r => r.getBoundingClientRect().top > view.top)!;
      const top = row.getBoundingClientRect().top;
      const step = Math.min(1400, box.scrollTop);
      box.scrollTop -= step;
      const now = await frame();
      await new Promise(ok => setTimeout(ok));
      if (row.isConnected) worstJump = Math.max(worstJump, Math.abs(row.getBoundingClientRect().top - top - step));
      gaps.push(now - last);
      last = now;
    }
    gaps.sort((a, b) => a - b);
    return { seen: seen.size, worstJump, mostRows, frames: gaps.length, p95: gaps[Math.floor(gaps.length * 0.95)]!, slowest: gaps.at(-1)! };
  });
  test.info().annotations.push({ type: 'scrollen', description: JSON.stringify(result) });
  const lotte = made.zips.length && JSON.parse(made.entries.find(e => e.name === 'json/chat_history.json')!.data.toString())[BIG].length;
  expect(result.seen).toBe(lotte);
  expect(result.worstJump).toBeLessThan(2);
  expect(result.mostRows).toBeLessThan(1500);
  expect(result.p95).toBeLessThan(50);
});

test('toont HTML in een bericht als gewone tekst', async ({ app }) => {
  await openChats(app);
  await chat(app, 'Milan').click();
  await scrollUpTo(app, app.getByText(XSS, { exact: true }));
  await expect(app.locator('.row img[src="x"]')).toHaveCount(0);
});

test('bladert op volledig scherm, met laag, opslaan en terug naar het gesprek', async ({ app }) => {
  await openChats(app);
  await chat(app, 'Milan').click();
  // Een laag verschijnt pas als haar video geladen is, dus scrol hier rustig.
  const withLayer = await scrollUpTo(app, app.locator('.tile[aria-label^="Video"]:has(.layer)'), 900, 200);
  await loaded(withLayer.locator('.layer'));
  await expect(withLayer).toHaveAccessibleName('Video, Bijna zeker');
  await withLayer.click();

  const viewer = app.locator('.viewer');
  const layer = viewer.locator('.layer');
  await expect(viewer.locator('.caption')).toContainText('Bijna zeker. Gekoppeld via het tijdstip.');
  await loaded(layer);
  await viewer.getByRole('button', { name: 'Toon laag' }).click();
  await expect(layer).toBeHidden();
  // Pijltjes werken ook als de speler de focus heeft.
  await expect.poll(() => viewer.locator('video').evaluate((v: HTMLVideoElement) => v.videoWidth)).toBe(270);
  await viewer.locator('video').focus();
  const position = viewer.locator('.caption');
  // Spraakberichten horen niet bij het bladeren.
  const total = await app.locator('.title span').innerText()
    .then(text => [.../(\d+) foto's, (\d+) video's/.exec(text)!].slice(1).reduce((n, x) => n + Number(x), 0));
  expect(total).toBeGreaterThan(10);
  for (let i = 0; i < total; i++) await app.keyboard.press('ArrowRight');
  await expect(position).toContainText(`${total} van ${total}`);
  await app.keyboard.press('ArrowRight');
  await expect(position).toContainText(`${total} van ${total}`);
  await loaded(viewer.locator('.full img').first());

  const download = app.waitForEvent('download');
  await viewer.getByRole('link', { name: 'Opslaan' }).click();
  const saved = await download;
  const original = made.entries.find(e => e.name === `chat_media/${saved.suggestedFilename()}`)!;
  expect((await readFile(await saved.path())).equals(original.data)).toBe(true);

  for (let i = 1; i < total; i++) await app.keyboard.press('ArrowLeft');
  await expect(position).toContainText(`1 van ${total}`);
  await viewer.getByRole('button', { name: 'Toon in gesprek' }).click();
  await expect(viewer).toHaveCount(0);
  await expect(app.locator('.row.found .tile')).toBeInViewport();

  await app.locator('.row.found .tile').click();
  await app.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await expect(app.locator('.row.found .tile')).toBeFocused();
});

test('speelt spraakberichten af in het gesprek', async ({ app }) => {
  await openChats(app);
  await chat(app, 'Wout').click();
  const audio = (await scrollUpTo(app, app.locator('.voice'))).locator('audio');
  await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.readyState)).toBeGreaterThan(0);
  // Wie luistert, kan doorscrollen zonder dat het geluid stopt. Daarna wordt het bestand losgelaten.
  await audio.evaluate((a: HTMLAudioElement) => { a.muted = a.loop = true; return a.play(); });
  await messages(app).evaluate(node => { node.scrollTop += 2500; });
  await app.waitForTimeout(300);
  expect(await audio.evaluate((a: HTMLAudioElement) => a.paused)).toBe(false);
  await audio.evaluate((a: HTMLAudioElement) => a.pause());
  await expect(audio).not.toHaveAttribute('src');
});

test('zet een snap naar drie personen in alle drie de gesprekken', async ({ app }) => {
  const { file } = made.expected.find(e => e.conversations.length === 3)!;
  await openChats(app);
  const names = [];
  for (const name of ['Emma', 'Milan', 'Fien']) {
    await chat(app, name).click();
    await app.locator('.tile').last().click();
    // Zoek de snap op in de kijker via de naam waaronder hij opgeslagen wordt.
    for (let i = 0; i < 20; i++) {
      await expect(app.locator('.viewer a.button')).toHaveAttribute('href', /^blob:/);
      if (await app.locator('.viewer a.button').getAttribute('download') === file) { names.push(name); break; }
      await app.keyboard.press('ArrowLeft');
    }
    await app.keyboard.press('Escape');
  }
  expect(names).toEqual(['Emma', 'Milan', 'Fien']);
});

test('verbergt snaps en filtert op naam', async ({ app }) => {
  await openChats(app);
  await chat(app, 'Noah').click();
  const snap = app.getByText(/^Snap (ontvangen|verstuurd)$/);
  await scrollUpTo(app, snap);
  await app.getByRole('button', { name: 'Verberg snaps' }).click();
  await messages(app).evaluate(async node => {
    for (let i = 0; i < 60; i++) { node.scrollTop = 0; await new Promise(requestAnimationFrame); }
  });
  await expect(snap).toHaveCount(0);

  await app.getByRole('searchbox').fill('LOT');
  await expect(app.locator('.chat:visible')).toHaveCount(1);
  await app.getByRole('searchbox').fill('niemand');
  await expect(app.getByText('Niets gevonden.')).toBeVisible();
});

test('werkt op een smal scherm en met alleen het toetsenbord', async ({ app }) => {
  await app.setViewportSize({ width: 390, height: 780 });
  await openChats(app);
  await expect(app.locator('.app > main')).toBeHidden();
  await app.getByRole('searchbox').focus();
  await app.keyboard.press('Tab');
  await expect(chat(app, 'Sara')).toBeFocused();
  await app.keyboard.press('Enter');
  await expect(app.locator('.sidebar')).toBeHidden();
  await expect(app.locator('.row').last()).toBeInViewport();
  expect(await app.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await app.getByRole('button', { name: 'Terug naar de lijst' }).click();
  await expect(chat(app, 'Sara')).toBeFocused();
});

test('meldt een video die niet afspeelt en biedt opslaan aan', async ({ app }) => {
  const mtime = Date.UTC(2021, 6, 9);
  const history = { an: [{ From: 'an', 'Media Type': 'MEDIA', Created: '2021-07-09 10:00:00 UTC', 'Media IDs': 'b~stuk' }] };
  await openChats(app, [{ name: 'a.zip', mimeType: 'application/zip', buffer: makeZip([
    { name: 'chat_media/2021-07-09_b~stuk.mp4', data: Buffer.from('dit is geen video'), mtime },
    { name: 'json/chat_history.json', data: Buffer.from(JSON.stringify(history)), mtime },
  ]) }]);
  await app.locator('.chat').click();
  await expect(app.locator('.tile')).toHaveText('Kan niet getoond worden');
  await app.locator('.tile').click();
  await expect(app.getByRole('alert')).toContainText('Sla het op');
  await expect(app.getByRole('link', { name: 'Opslaan' })).toHaveAttribute('href', /^blob:/);
});

test('ruimt object-URL’s weer op', async ({ app }) => {
  await app.addInitScript(() => {
    const open = (window as any).openUrls = new Set<string>();
    const { createObjectURL, revokeObjectURL } = URL;
    URL.createObjectURL = blob => { const url = createObjectURL.call(URL, blob); open.add(url); return url; };
    URL.revokeObjectURL = url => { open.delete(url); revokeObjectURL.call(URL, url); };
  });
  await openChats(app);
  const open = () => app.evaluate(() => (window as any).openUrls.size as number);
  let most = 0;
  for (const name of ['Milan', 'Sara', 'Wout', 'Kampgroep', 'oude_vriend99', 'Lotte']) {
    await chat(app, name).click();
    for (let i = 0; i < 12; i++) {
      await messages(app).evaluate(node => { node.scrollTop -= 900; });
      await app.waitForTimeout(25);
      most = Math.max(most, await open());
    }
  }
  expect(most).toBeGreaterThan(5);
  await chat(app, 'Jules').click();
  await expect.poll(open).toBeLessThanOrEqual(25);
});

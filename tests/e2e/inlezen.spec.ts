import { execFileSync } from 'node:child_process';
import { mkdir, open, rm, writeFile } from 'node:fs/promises';
import { createServer, type AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { expect, test as base, type Page } from '@playwright/test';
import { layoutZip } from '../../scripts/zip-schrijver.ts';
import { APP, made, test, zips } from './basis.ts';

const count = (page: Page, key: string) => page.locator(`[data-count=${key}]`);
const nl = (n: number) => n.toLocaleString('nl');

async function expectSummary(page: Page) {
  await expect(count(page, 'messages')).toHaveText(nl(made.counts.chat + made.counts.snap), { timeout: 30_000 });
  await expect(count(page, 'people')).toHaveText('9');
  await expect(count(page, 'groups')).toHaveText('1');
  await expect(page.locator('.where')).toContainText(nl(made.counts.media));
  await expect(page.locator('#notes')).toContainText(`${made.counts.skippedChat} kapotte items overgeslagen`);
}

const methods = (method: string) => made.expected.filter(e => e.method === method).length;

async function expectFull(page: Page) {
  await expectSummary(page);
  await expect(page.locator('#problems li')).toHaveCount(0);
  await expect(page.locator('#notes')).toContainText(`Tijdstippen kloppen: ${methods('id')} van ${methods('id')}`);
  const expected = {
    certain: methods('id'), almost: methods('time'), probable: methods('day'), unlinked: methods('none') + 1,
    memories: made.counts.memories, layers: made.layers, helpers: made.helpers,
  };
  for (const [key, n] of Object.entries(expected)) await expect(count(page, key)).toHaveText(nl(n));
}

test('leest 3 zips in een worker zonder de pagina te bevriezen', async ({ app }) => {
  await app.addInitScript(() => {
    const tasks: number[] = (window as any).longTasks = [];
    new PerformanceObserver(list => tasks.push(...list.getEntries().map(e => e.duration))).observe({ entryTypes: ['longtask'] });
  });
  await app.goto(APP);
  await app.locator('#zips').setInputFiles(zips);
  await expectFull(app);
  await expect(app.locator('#result')).toHaveAttribute('data-mode', 'worker');
  const longest = await app.evaluate(() => Math.max(0, ...(window as any).longTasks));
  test.info().annotations.push({ type: 'langste taak (ms)', description: String(longest) });
  expect(longest).toBeLessThan(250);
});

test('werkt ook als de browser geen worker toelaat', async ({ app }) => {
  await app.addInitScript(() => { (window as any).Worker = class { constructor() { throw new Error('geblokkeerd'); } }; });
  await app.goto(APP);
  await app.locator('#zips').setInputFiles(zips);
  await expectFull(app);
  await expect(app.locator('#result')).toHaveAttribute('data-mode', 'main');
});

test('leest een uitgepakte map, en waarschuwt als de tijden verloren zijn', async ({ app }, info) => {
  const root = info.outputPath('mydata');
  for (const { name, data } of made.entries) {
    await mkdir(dirname(join(root, name)), { recursive: true });
    await writeFile(join(root, name), data);
  }
  await app.goto(APP);
  await app.locator('#folder').setInputFiles(root);
  // De bestanden zijn net geschreven, dus hun tijd is die van het uitpakken.
  await expectSummary(app);
  await expect(count(app, 'certain')).toHaveText(nl(methods('id')));
  await expect(count(app, 'almost')).toHaveText('0');
  await expect(app.locator('#problems li')).toHaveText([/Kies de zips zelf/]);
});

test('leest zips die op de pagina gesleept worden', async ({ app }) => {
  await app.goto(APP);
  const data = await app.evaluateHandle(files => {
    const transfer = new DataTransfer();
    for (const { name, text } of files) {
      transfer.items.add(new File([Uint8Array.from(atob(text), c => c.charCodeAt(0))], name));
    }
    return transfer;
  }, made.zips.map(({ name, data }) => ({ name, text: data.toString('base64') })));
  await app.dispatchEvent('body', 'drop', { dataTransfer: data });
  await expectFull(app);
});

test('annuleren stopt, en daarna werkt opnieuw inlezen', async ({ app }) => {
  await app.goto(APP);
  await app.evaluate(() => {
    const status = document.querySelector('#status')!;
    const watch = new MutationObserver(() => {
      watch.disconnect();
      document.querySelector<HTMLElement>('.cancel')!.click();
    });
    watch.observe(status, { childList: true });
  });
  await app.locator('#zips').setInputFiles(zips);
  await expect(app.locator('#status')).toHaveText('Inlezen geannuleerd.');
  await expect(app.locator('[data-count]')).toHaveCount(0);
  await app.locator('#zips').setInputFiles([]);
  await app.locator('#zips').setInputFiles(zips);
  await expectFull(app);
});

test('meldt een ontbrekend deel', async ({ app }) => {
  await app.goto(APP);
  await app.locator('#zips').setInputFiles([zips[0]!, zips[2]!]);
  await expect(app.locator('#problems li')).toHaveText(['Er ontbreken delen: mydata~1700000000000: 2']);
});

base('de CSP blokkeert elke verbinding en vreemd script', async ({ page, context }) => {
  await context.setOffline(false);
  // Een echte server telt wat er aankomt. Playwright meldt ook pogingen die de browser zelf al tegenhield.
  let connections = 0;
  const server = createServer(socket => { connections++; socket.destroy(); });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  const failures: string[] = [];
  page.on('requestfailed', r => failures.push(`${r.resourceType()} ${r.failure()?.errorText}`));

  const attempt = async (host: string) => {
    const seen = new Set<string>();
    addEventListener('securitypolicyviolation', e => seen.add(e.effectiveDirective));
    const url = `http://${host}/`;
    await fetch(url).catch(() => {});
    try { new WebSocket(`ws://${host}/`); } catch { /* geblokkeerd */ }
    navigator.sendBeacon(url);
    new Image().src = url;
    const script = document.createElement('script');
    script.textContent = 'window.gehackt = true';
    document.body.append(script);
    await new Promise(ok => setTimeout(ok, 500));
    return { seen: [...seen].sort(), hacked: 'gehackt' in window };
  };
  try {
    await page.goto(APP);
    expect(await page.evaluate(attempt, host))
      .toEqual({ seen: ['connect-src', 'img-src', 'script-src-elem'], hacked: false });
    base.info().annotations.push({ type: 'pogingen', description: failures.join('; ') });
    expect(connections).toBe(0);

    // Controle: zonder CSP komen dezelfde pogingen wél aan, dus de meting werkt.
    await page.goto('about:blank');
    expect((await page.evaluate(attempt, host)).hacked).toBe(true);
    expect(connections).toBeGreaterThan(0);
  } finally {
    server.close();
  }
});

test('opent een zip van meer dan 4 GB van schijf', async ({ app }, info) => {
  const path = info.outputPath('mydata~5.zip');
  const mtime = Date.UTC(2021, 6, 9);
  const photo = made.entries.find(e => e.name.endsWith('.jpg'))!.data;
  const { segments, size } = layoutZip([
    { name: 'chat_media/2021-07-09_b~groot.mp4', data: Buffer.alloc(0), zeros: 5 * 2 ** 30, mtime },
    { name: 'chat_media/2021-07-09_b~na.jpg', data: photo, mtime },
    { name: 'json/chat_history.json', data: Buffer.from('{"an":[{"From":"an","Media Type":"MEDIA","Created":"2021-07-09 10:00:00 UTC","Media IDs":"b~na"}]}'), mtime, compress: true },
  ]);
  await writeFile(path, '');
  // Een ijl bestand: 5 GB groot, maar het neemt bijna geen ruimte in.
  if (process.platform === 'win32') execFileSync('fsutil', ['sparse', 'setflag', path]);
  const file = await open(path, 'r+');
  await file.truncate(size);
  for (const { offset, bytes } of segments) await file.write(bytes, 0, bytes.length, offset);
  await file.close();
  try {
    await app.goto(APP);
    const start = Date.now();
    await app.locator('#zips').setInputFiles(path);
    await expect(count(app, 'messages')).toHaveText('1');
    test.info().annotations.push({ type: 'inlezen (ms)', description: String(Date.now() - start) });
    // De foto staat voorbij de grens van 4 GB.
    await app.getByRole('button', { name: 'Bekijk chats' }).click();
    await app.locator('.chat').click();
    await expect.poll(() => app.locator('.tile img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(270);
  } finally {
    await rm(path);
  }
});

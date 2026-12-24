import { readFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';
import { DELETED } from '../../scripts/testdata.ts';
import { makeZip } from '../../scripts/zip-schrijver.ts';
import { chat, made, openChats, test } from './basis.ts';

const UNLINKED = made.expected.filter(e => e.method === 'none').length + 1;
const side = (page: Page) => page.getByRole('button', { name: /^Niet gekoppeld/ });
const picks = (page: Page) => page.locator('.gallery [data-pick]');
const toast = (page: Page) => page.locator('.toast');
const stored = (page: Page) => page.evaluate(() => new Promise<Record<string, unknown>>((ok, fail) => {
  const request = indexedDB.open('chatarchief');
  request.onerror = () => fail(request.error);
  request.onsuccess = () => {
    const result: Record<string, unknown> = {};
    const transaction = request.result.transaction(['links', 'names']);
    for (const name of ['links', 'names']) transaction.objectStore(name).openCursor().onsuccess = event => {
      const cursor = (event.target as IDBRequest<IDBCursorWithValue | null>).result;
      if (cursor) { result[String(cursor.key)] = cursor.value; cursor.continue(); }
    };
    transaction.oncomplete = () => { request.result.close(); ok(result); };
  };
}));

test('koppelt meerdere bestanden, maakt ongedaan en onthoudt het na herladen', async ({ app }) => {
  await openChats(app);
  await expect(side(app)).toHaveText(`Niet gekoppeld${UNLINKED}`);
  await side(app).click();
  await expect(picks(app)).toHaveCount(UNLINKED);
  // Twee gesprekken misten op deze dag een foto; die staan bovenaan.
  await picks(app).first().click();
  await expect(app.locator('.selectbar')).toContainText('1 geselecteerd');
  await app.getByRole('button', { name: 'Kies gesprek' }).click();
  const dialog = app.getByRole('dialog', { name: 'Waar hoort dit bestand?' });
  const names = await dialog.locator('section').first().locator('.name').allInnerTexts();
  expect(names.slice(0, 2).sort()).toEqual(['Milan', 'Sara']);
  await app.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // Met Shift een reeks, en daarna een persoon zoeken.
  await picks(app).nth(3).click({ modifiers: ['Shift'] });
  await expect(app.locator('.selectbar')).toContainText('4 geselecteerd');
  await app.getByRole('button', { name: 'Kies gesprek' }).click();
  await app.getByRole('searchbox', { name: 'Zoek een naam', exact: true }).fill('noa');
  await expect(app.locator('.choose .chat:visible')).toHaveCount(1);
  await app.locator('.choose .chat:visible').click();
  await expect(toast(app)).toContainText('4 bestanden gekoppeld aan Noah.');
  await expect(side(app)).toHaveText(`Niet gekoppeld${UNLINKED - 4}`);
  await expect(picks(app)).toHaveCount(UNLINKED - 4);
  await expect(app.locator('.selectbar')).toBeHidden();

  await toast(app).getByRole('button', { name: 'Ongedaan maken' }).click();
  await expect(toast(app)).toContainText('Ongedaan gemaakt.');
  await expect(picks(app)).toHaveCount(UNLINKED);
  await expect.poll(() => stored(app)).toEqual({});

  // Eén bestand vanuit het volledige scherm, daarna herladen.
  await app.locator('.gallery .tile').first().click();
  await app.locator('.viewer').getByRole('button', { name: 'Kies gesprek' }).click();
  await app.locator('.choose .chat', { hasText: 'Noah' }).click();
  await expect(side(app)).toHaveText(`Niet gekoppeld${UNLINKED - 1}`);
  await expect.poll(async () => Object.values(await stored(app))).toEqual([['noah.test']]);

  await openChats(app);
  await expect(side(app)).toHaveText(`Niet gekoppeld${UNLINKED - 1}`);
  await chat(app, 'Noah').click();
  await app.getByRole('button', { name: 'Foto\'s' }).click();
  await app.locator('.gallery .tile').first().click();
  await expect(app.locator('.viewer .caption')).toContainText('Zelf gekoppeld');
  await app.getByRole('button', { name: 'Toon in gesprek' }).click();
  await expect(app.locator('.row.found .tile')).toBeInViewport();
  await expect(app.locator('.group:has(.found) h4')).toHaveText(/^(Tijdstip en afzender|Afzender) onbekend$/i);
  // De samenvatting telt mee.
  await app.getByRole('button', { name: 'Samenvatting' }).click();
  await expect(app.locator('[data-count=manual]')).toHaveText('1');
  await expect(app.locator('[data-count=unlinked]')).toHaveText(String(UNLINKED - 1));
});

test('selecteert een hele dag en wist de selectie', async ({ app }) => {
  await openChats(app);
  await side(app).click();
  const day = app.locator('.gallery section').first();
  await day.getByRole('button', { name: /^Selecteer alles/ }).click();
  await expect(day.locator(':checked')).toHaveCount(await day.locator('[data-pick]').count());
  await expect(day.getByRole('button', { name: /^Selecteer niets/ })).toBeVisible();
  await app.getByRole('button', { name: 'Selectie wissen' }).click();
  await expect(app.locator('.gallery :checked')).toHaveCount(0);
  await expect(app.locator('.selectbar')).toBeHidden();
});

test('haalt een onzekere koppeling uit een gesprek, maar een zekere niet', async ({ app }) => {
  await openChats(app);
  await chat(app, 'Milan').click();
  await app.getByRole('button', { name: 'Foto\'s' }).click();
  const tiles = app.locator('.gallery .tile');
  await expect(tiles.first()).toBeAttached();
  const total = await tiles.count();
  // De oudste foto is via het media-ID gekoppeld.
  await tiles.last().click();
  await expect(app.locator('.viewer').getByRole('button', { name: 'Toon in gesprek' })).toBeVisible();
  await expect(app.locator('.viewer').getByRole('button', { name: 'Hoort hier niet' })).toBeHidden();
  await app.keyboard.press('Escape');

  await app.locator('.gallery .tile[aria-label*=Waarschijnlijk]').first().click();
  await app.locator('.viewer').getByRole('button', { name: 'Hoort hier niet' }).click();
  await expect(toast(app)).toContainText('1 bestand losgekoppeld van Milan.');
  await expect(tiles).toHaveCount(total - 1);
  await expect(side(app)).toHaveText(`Niet gekoppeld${UNLINKED + 1}`);
  await toast(app).getByRole('button', { name: 'Ongedaan maken' }).click();
  await expect(tiles).toHaveCount(total);
  await expect(side(app)).toHaveText(`Niet gekoppeld${UNLINKED}`);
});

test('houdt het gesprek op zijn plaats als er iets losgekoppeld wordt', async ({ app }) => {
  await openChats(app);
  await chat(app, 'Milan').click();
  const box = app.locator('.messages');
  await box.evaluate(async node => { for (let i = 0; i < 12; i++) { node.scrollTop -= 500; await new Promise(ok => setTimeout(ok, 40)); } });
  const seen = () => box.evaluate(node => {
    const top = node.getBoundingClientRect().top;
    const row = [...node.querySelectorAll<HTMLElement>('[data-message]')].find(r => r.getBoundingClientRect().bottom > top)!;
    return [row.dataset['message'], Math.round(row.getBoundingClientRect().top - top)];
  });
  const before = await seen();
  // Een bestand dat ver onder het beeld staat.
  await app.getByRole('button', { name: 'Foto\'s' }).click();
  await app.locator('.gallery .tile[aria-label*=Waarschijnlijk]').first().click();
  await app.locator('.viewer').getByRole('button', { name: 'Hoort hier niet' }).click();
  await app.getByRole('button', { name: 'Foto\'s' }).click();
  expect(await seen()).toEqual(before);
});

test('geeft een gebruikersnaam zonder naam een eigen naam', async ({ app }) => {
  await openChats(app);
  await chat(app, 'Sara').click();
  await expect(app.getByRole('button', { name: 'Naam aanpassen' })).toBeHidden();
  await chat(app, DELETED).click();
  await app.getByRole('button', { name: 'Naam aanpassen' }).click();
  await app.getByRole('textbox', { name: DELETED }).fill('<b>Oma</b>');
  await app.keyboard.press('Enter');
  await expect(app.locator('.title h2')).toHaveText('<b>Oma</b>');
  await expect(chat(app, '<b>Oma</b>')).toHaveAttribute('aria-current', 'true');
  await expect(app.locator('.group h4', { hasText: '<b>Oma</b>' }).first()).toBeAttached();
  // Beide namen zijn te vinden.
  for (const query of ['oma', 'oude_vriend']) {
    await app.getByRole('searchbox', { name: 'Zoek een naam of bericht' }).fill(query);
    await expect(app.locator('.sidebar .chat:visible')).toHaveCount(1);
  }
  await expect.poll(() => stored(app)).toEqual({ [DELETED]: '<b>Oma</b>' });
  await openChats(app);
  await expect(chat(app, '<b>Oma</b>')).toBeVisible();
});

test('slaat koppelingen op en laadt ze in een andere browser', async ({ app, browser }) => {
  await openChats(app);
  await side(app).click();
  await picks(app).first().click();
  await app.getByRole('button', { name: 'Kies gesprek' }).click();
  await app.locator('.choose .chat', { hasText: 'Noah' }).click();
  await app.getByRole('button', { name: 'Koppelingen en namen' }).click();
  await expect(app.getByRole('dialog')).toContainText('Zelf aangepast: 1 koppeling en 0 namen.');
  await expect(app.getByRole('dialog')).toContainText('bewaard in deze browser');
  const [download] = await Promise.all([app.waitForEvent('download'), app.getByRole('link', { name: 'Koppelingen opslaan' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^chatarchief-koppelingen-\d{4}-\d\d-\d\d\.json$/);
  const text = await readFile(await download.path(), 'utf8');
  const saved = JSON.parse(text) as { links: Record<string, string[]> };
  expect(Object.values(saved.links)).toEqual([['noah.test']]);
  // Geen berichten in het bestand.
  expect(text.length).toBeLessThan(300);

  const context = await browser.newContext({ locale: 'nl-BE', offline: true });
  const other = await context.newPage();
  await openChats(other);
  await expect(side(other)).toHaveText(`Niet gekoppeld${UNLINKED}`);
  await other.getByRole('button', { name: 'Koppelingen en namen' }).click();
  const input = other.locator('.backup input[type=file]');
  await input.setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"iets":"anders"}') });
  await expect(other.getByRole('alert')).toHaveText('Dit is geen bestand met koppelingen van deze app.');
  saved.links['elders.jpg|1'] = ['noah.test'];
  await input.setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(saved)) });
  await expect(toast(other)).toContainText('1 koppeling en 0 namen geladen. 1 koppeling hoort bij bestanden die niet in deze export zitten.');
  await expect(side(other)).toHaveText(`Niet gekoppeld${UNLINKED - 1}`);
  await context.close();
});

test('werkt ook als de browser niets kan bewaren, en zegt dat', async ({ app }) => {
  await app.addInitScript(() => { Object.defineProperty(window, 'indexedDB', { get() { throw new DOMException('geblokkeerd', 'SecurityError'); } }); });
  await openChats(app);
  await side(app).click();
  await picks(app).first().click();
  await app.getByRole('button', { name: 'Kies gesprek' }).click();
  await app.locator('.choose .chat', { hasText: 'Noah' }).click();
  await expect(side(app)).toHaveText(`Niet gekoppeld${UNLINKED - 1}`);
  await app.getByRole('button', { name: 'Koppelingen en namen' }).click();
  await expect(app.getByRole('dialog')).toContainText('Deze browser bewaart ze niet.');
});

test('toont media ook zonder JSON, en legt uit waarom er niemand te kiezen is', async ({ app }) => {
  const entries = made.entries.filter(e => e.name.startsWith('chat_media/')).slice(0, 30);
  await openChats(app, [{ name: 'a.zip', mimeType: 'application/zip', buffer: makeZip(entries) }]);
  await side(app).click();
  await expect(app.locator('.gallery .voice').first()).toBeAttached();
  await picks(app).first().click();
  await app.getByRole('button', { name: 'Kies gesprek' }).click();
  await expect(app.getByRole('dialog')).toContainText('Er zijn geen gesprekken in deze export.');
});

test('past op een smal scherm', async ({ app }) => {
  await app.setViewportSize({ width: 390, height: 780 });
  await openChats(app);
  await side(app).click();
  await picks(app).first().click();
  const width = () => app.evaluate(() => document.documentElement.scrollWidth);
  expect(await width()).toBe(390);
  await app.getByRole('button', { name: 'Kies gesprek' }).click();
  await app.locator('.choose .chat').first().click();
  await expect(toast(app)).toBeInViewport();
  expect(await width()).toBe(390);
  await app.getByRole('button', { name: 'Terug naar de lijst' }).click();
  await expect(side(app)).toBeFocused();
});

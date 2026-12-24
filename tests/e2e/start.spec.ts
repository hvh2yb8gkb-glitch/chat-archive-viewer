import { expect, type Page } from '@playwright/test';
import { APP, chat, openChats, test, zips } from './basis.ts';

const example = async (page: Page, name = 'Bekijk voorbeeld') => {
  await page.goto(APP);
  await page.getByRole('button', { name }).click();
  await expect(page.locator('.sidebar')).toBeVisible();
};

/** Geeft alle zichtbare tekst met te weinig contrast. Tekst op een foto telt niet mee. */
const lowContrast = (page: Page) => page.evaluate(() => {
  const parse = (color: string) => {
    const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    c.fillStyle = color;
    c.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = c.getImageData(0, 0, 1, 1).data;
    return [r!, g!, b!, a! / 255] as const;
  };
  const light = ([r, g, b]: readonly number[]) => [r!, g!, b!].map(v => v / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);
  const wrong: string[] = [];
  const top = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body;
  for (const node of top.querySelectorAll<HTMLElement>('*')) {
    const own = [...node.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim());
    if (!own && !(node instanceof HTMLInputElement && node.type === 'search')) continue;
    const box = node.getBoundingClientRect();
    if (!box.width || !node.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }) || node.closest('.none[aria-hidden]')) continue;
    // Van buiten naar binnen de achtergronden over elkaar leggen.
    const layers: (readonly [number, number, number, number])[] = [];
    for (let n: HTMLElement | null = node; n; n = n.parentElement) layers.unshift(parse(getComputedStyle(n).backgroundColor));
    let back = [...parse(getComputedStyle(document.documentElement).backgroundColor)].slice(0, 3);
    for (const [r, g, b, a] of layers) back = [r, g, b].map((v, i) => v * a + back[i]! * (1 - a));
    const colors = [getComputedStyle(node).color];
    if (node instanceof HTMLInputElement) colors.push(getComputedStyle(node, '::placeholder').color);
    for (const color of colors) {
      const [a, b] = [light(parse(color)), light(back)].sort((x, y) => y - x) as [number, number];
      const ratio = (a + 0.05) / (b + 0.05);
      if (ratio < 4.5) wrong.push(`${node.className || node.tagName} "${node.textContent!.slice(0, 30)}" ${ratio.toFixed(2)}`);
    }
  }
  return [...new Set(wrong)];
});

test('legt uit wat de app doet en hoe je je export aanvraagt', async ({ app }) => {
  await app.goto(APP);
  await expect(app).toHaveTitle('Chatarchief');
  await expect(app.locator('h1')).toHaveText('Chatarchief');
  await expect(app.locator('.how li li')).toHaveText(['Export JSON Files', 'Chat History', 'Export Chat Media', 'User Information', 'Export your Memories']);
  await expect(app.locator('.privacy')).toContainText('Alles blijft op deze computer');
  await app.getByRole('button', { name: 'Over' }).click();
  const about = app.getByRole('dialog', { name: 'Over Chatarchief' });
  await expect(about).toContainText('Niet verbonden aan of goedgekeurd door Snap Inc.');
  await about.getByText('zip.js', { exact: true }).click();
  await expect(about.locator('pre').last()).toContainText('BSD 3-Clause License');
});

test('toont het voorbeeld met alles wat de app kan', async ({ app }) => {
  await example(app);
  await expect(app.locator('.notice')).toContainText('Voorbeeld met verzonnen data');
  await expect(app.locator('.chat')).toHaveCount(8);
  await expect(app.locator('.side').first()).toHaveText('Memories6');
  await expect(app.locator('.side').nth(1)).toHaveText('Niet gekoppeld2');
  await app.locator('.chat', { hasText: 'Lotte' }).click();
  await expect(app.locator('.title')).toContainText('24 berichten, 4 foto\'s, 1 video');
  await expect(app.locator('.row').last()).toContainText('Volgend jaar weer');
  await expect(app.locator('.tile canvas')).toHaveCount(1);
  await expect(app.getByText('Leeg bericht')).toHaveCount(0);
  await chat(app, 'Milan').click();
  await expect(app.locator('.tile[aria-label="Foto, Waarschijnlijk"] .layer')).toHaveCount(1);
  await expect(app.locator('.broken')).toHaveCount(0);
});

test('bewaart niets uit het voorbeeld en gaat terug naar het begin', async ({ app }) => {
  await example(app);
  await app.locator('.side').nth(1).click();
  await app.locator('[data-pick]').first().click();
  await app.getByRole('button', { name: 'Kies gesprek' }).click();
  await app.locator('.choose .chat').first().click();
  await expect(app.locator('.side').nth(1)).toHaveText('Niet gekoppeld1');
  await app.getByRole('button', { name: 'Koppelingen en namen' }).click();
  await expect(app.getByRole('dialog')).toContainText('In het voorbeeld wordt niets bewaard.');
  await app.keyboard.press('Escape');
  await app.getByRole('button', { name: 'Open je eigen export' }).click();
  await expect(app.locator('.dropzone')).toBeVisible();
  await app.getByRole('button', { name: 'Bekijk voorbeeld' }).click();
  await expect(app.locator('.side').nth(1)).toHaveText('Niet gekoppeld2');
  // Daarna werkt een echte export gewoon.
  await app.getByRole('button', { name: 'Open je eigen export' }).click();
  await app.locator('#zips').setInputFiles(zips);
  await app.getByRole('button', { name: 'Bekijk chats' }).click();
  await expect(app.locator('.notice')).toHaveCount(0);
  await expect(app.locator('.chat')).toHaveCount(10);
});

test('wisselt van taal en onthoudt dat', async ({ app }) => {
  await app.goto(APP);
  await app.getByRole('button', { name: 'English' }).click();
  await expect(app.locator('.how h2')).toHaveText('How to request your export');
  await expect(app.locator('html')).toHaveAttribute('lang', 'en');
  await example(app, 'View example');
  await app.locator('.chat', { hasText: 'Camp crew' }).click();
  await expect(app.locator('.row').last()).toContainText('Noted');
  await app.goto(APP);
  await app.getByRole('button', { name: 'Nederlands' }).click();
  await expect(app.locator('.how h2')).toHaveText('Zo vraag je je export aan');
});

test('kiest de taal en de datumnotatie van de browser', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'en-GB', timezoneId: 'Europe/London', offline: true });
  const page = await context.newPage();
  await example(page, 'View example');
  await page.locator('.chat', { hasText: 'Lotte' }).click();
  await expect(page.locator('.day').last()).toHaveText('Sunday, 10 July 2022');
  await expect(page.locator('.row time').last()).toHaveText('21:03');
  // Geen Nederlandse resten.
  const text = await page.locator('body').innerText();
  expect(text).not.toMatch(/\b(gesprek|berichten|foto's|niet|gekoppeld|Zoek)\b/);
  await context.close();
});

test('markeert het sleepvlak, en slepen in een gesprek doet niets', async ({ app }) => {
  await app.goto(APP);
  await app.dispatchEvent('.dropzone', 'dragover');
  await expect(app.locator('.dropzone')).toHaveClass(/dragging/);
  await app.dispatchEvent('body', 'dragleave');
  await expect(app.locator('.dropzone')).not.toHaveClass(/dragging/);
  await openChats(app);
  const data = await app.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['{}'], 'los.json'));
    return transfer;
  });
  await app.dispatchEvent('body', 'drop', { dataTransfer: data });
  await app.waitForTimeout(200);
  await expect(app.locator('.chat')).toHaveCount(10);
});

test('past op een smal scherm en werkt met alleen het toetsenbord', async ({ app }) => {
  await app.setViewportSize({ width: 320, height: 640 });
  await app.goto(APP);
  const fits = () => app.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  expect(await fits()).toBe(true);
  const focused = () => app.evaluate(() => (document.activeElement as HTMLElement).id || document.activeElement!.textContent);
  const order: (string | null)[] = [];
  for (let i = 0; i < 6; i++) {
    await app.keyboard.press('Tab');
    order.push(await focused());
  }
  expect(order).toEqual(['zips', 'folder', 'Bekijk voorbeeld', 'accounts.snapchat.com', 'Over', 'English']);
  // De knop om zips te kiezen laat zien dat hij de focus heeft.
  await app.locator('#zips').focus();
  expect(await app.locator('.file').first().evaluate(n => getComputedStyle(n).outlineStyle)).toBe('solid');
  await app.getByRole('button', { name: 'Bekijk voorbeeld' }).focus();
  await app.keyboard.press('Enter');
  await expect(app.locator('.notice')).toBeVisible();
  expect(await fits()).toBe(true);
  await app.getByRole('button', { name: 'Samenvatting' }).click();
  await expect(app.locator('.places')).toBeVisible();
  await expect(app.locator('h1')).toBeFocused();
  expect(await fits()).toBe(true);
});

test('toont bij het inlezen elke stap met echte voortgang', async ({ app }) => {
  await app.goto(APP);
  await app.evaluate(() => {
    const seen: Record<string, number[]> = (window as any).seen = {};
    new MutationObserver(() => {
      const now = document.querySelector('.steps [data-state=now]');
      if (now) (seen[now.firstElementChild!.textContent!] ??= []).push(now.querySelector('progress')!.value);
    }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  });
  await app.locator('#zips').setInputFiles(zips);
  await expect(app.locator('.places')).toBeVisible();
  const seen: Record<string, number[]> = await app.evaluate(() => (window as any).seen);
  expect(Object.keys(seen)).toHaveLength(4);
  for (const values of Object.values(seen)) {
    expect(values).toEqual([...values].sort((a, b) => a - b));
    expect(values.at(-1)).toBeLessThanOrEqual(1);
  }
  // Geen balk die alleen van leeg naar vol springt.
  expect(Object.values(seen).flat().some(v => v > 0 && v < 1)).toBe(true);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`heeft overal genoeg contrast (${colorScheme})`, async ({ app }) => {
    await app.emulateMedia({ colorScheme });
    await app.goto(APP);
    const background = await app.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
    expect(background).toBe(colorScheme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(20, 22, 27)');
    const wrong: Record<string, string[]> = {};
    const check = async (name: string) => { const found = await lowContrast(app); if (found.length) wrong[name] = found; };
    await check('start');
    await app.getByRole('button', { name: 'Over' }).click();
    await check('over');
    await app.keyboard.press('Escape');
    await app.locator('#zips').setInputFiles([zips[0]!, zips[2]!]);
    await expect(app.locator('.places')).toBeVisible();
    await check('samenvatting');
    await app.getByRole('button', { name: 'Open een andere export' }).click();
    await app.getByRole('button', { name: 'Bekijk voorbeeld' }).click();
    await app.locator('.chat', { hasText: 'Kampgroep' }).click();
    await check('groep');
    // Alle kleuren voor personen, ook die in dit voorbeeld niet voorkomen.
    await app.evaluate(() => { document.querySelectorAll<HTMLElement>('.group').forEach((g, i) => { g.dataset['color'] = i < 8 ? String(i) : i === 8 ? 'me' : 'unknown'; }); });
    await check('kleuren');
    await app.getByRole('searchbox').fill('jaar');
    await expect(app.locator('.hit').first()).toBeVisible();
    await app.locator('.hit').first().click();
    await check('zoeken');
    await app.getByRole('searchbox').fill('');
    await app.locator('.chat', { hasText: 'Lotte' }).click();
    await app.getByRole('button', { name: 'Zoek in dit gesprek' }).click();
    await check('gesprek');
    await app.getByRole('slider').press('PageUp');
    await expect(app.locator('.bubble')).toHaveCSS('opacity', '1');
    await check('schuif');
    await app.getByRole('button', { name: 'Ga naar datum' }).click();
    await check('kalender');
    await app.keyboard.press('Escape');
    await app.getByRole('button', { name: 'Foto\'s' }).click();
    await check('raster');
    await app.locator('.side').nth(1).click();
    await app.locator('[data-pick]').first().click();
    await check('niet gekoppeld');
    await app.getByRole('button', { name: 'Kies gesprek' }).click();
    await check('kiezen');
    await app.locator('.choose .chat').first().click();
    await check('melding');
    await app.locator('.chat', { hasText: 'zomer_2019' }).click();
    await app.getByRole('button', { name: 'Naam aanpassen' }).click();
    await check('naam');
    await app.keyboard.press('Escape');
    await app.locator('.tile').first().click();
    await check('volledig scherm');
    expect(wrong).toEqual({});
  });
}

import { expect, type Page } from '@playwright/test';
import { APP, chat, openChats, test } from './basis.ts';

const thumb = (page: Page) => page.getByRole('slider', { name: 'Blader op datum' });
const bubble = (page: Page) => page.locator('.bubble');
const middle = async (page: Page) => { const b = (await thumb(page).boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
const example = async (page: Page) => {
  await page.goto(APP);
  await page.getByRole('button', { name: 'Bekijk voorbeeld' }).click();
};
/** De dag die hoort bij de rij waar de schuif naar wijst, gelezen uit de pagina zelf. */
const dayInView = (page: Page) => page.evaluate(() => {
  const box = document.querySelector('.messages')!.getBoundingClientRect();
  const at = Number(document.querySelector('.thumb')!.getAttribute('aria-valuenow')) / 100;
  let day = '';
  const days: string[] = [];
  for (const node of document.querySelectorAll<HTMLElement>('.messages .day, .messages .row')) {
    if (node.matches('.day')) day = node.textContent!;
    const { top, bottom } = node.getBoundingClientRect();
    if (day && bottom > box.top + at * box.height - 60 && top < box.top + at * box.height + 60) days.push(day);
  }
  return days;
});

test('sleept door 20.000 berichten van het einde naar het begin', async ({ app }) => {
  await openChats(app);
  await chat(app, 'Lotte').click();
  await expect(thumb(app)).toHaveAttribute('aria-valuenow', '100');
  // Openen is geen scrollen van de gebruiker.
  await expect(bubble(app)).toBeHidden();

  const from = await middle(app);
  const pane = (await app.locator('.pane').boundingBox())!;
  await app.evaluate(() => {
    const gaps: number[] = (window as any).gaps = [];
    let last = performance.now();
    const next = (now: number) => { gaps.push(now - last); last = now; requestAnimationFrame(next); };
    requestAnimationFrame(next);
  });
  await app.mouse.move(from.x, from.y);
  await app.mouse.down();
  await app.mouse.move(from.x, pane.y + pane.height * 0.4, { steps: 60 });
  await expect(bubble(app)).toBeVisible();
  const large = await bubble(app).locator('strong').innerText();
  const small = await bubble(app).locator('span').innerText();
  await expect.poll(() => dayInView(app)).toContain(`${small} ${large}`);
  await expect(thumb(app)).toHaveAttribute('aria-valuetext', `${small} ${large}`);

  await app.mouse.move(from.x, pane.y - 50, { steps: 60 });
  await expect(thumb(app)).toHaveAttribute('aria-valuenow', '0');
  await expect(app.locator('[data-message="0"]')).toBeInViewport();
  const gaps = (await app.evaluate(() => (window as any).gaps as number[])).sort((a, b) => a - b);
  test.info().annotations.push({ type: 'slepen', description: JSON.stringify({ p95: gaps[Math.floor(gaps.length * 0.95)], traagste: gaps.at(-1) }) });
  expect(gaps[Math.floor(gaps.length * 0.95)]).toBeLessThan(60);

  await app.mouse.up();
  await expect(bubble(app)).toBeHidden();
  await expect(thumb(app)).toHaveAttribute('aria-valuenow', '0');

  // Loslaten laat het beeld staan, en klikken op de balk springt ernaartoe.
  await app.mouse.click(from.x, pane.y + pane.height * 0.75);
  await app.waitForTimeout(300);
  const at = Number(await thumb(app).getAttribute('aria-valuenow'));
  expect(at).toBeGreaterThan(74);
  expect(at).toBeLessThan(82);
});

test('toont in Memories de maand groot, met de jaren ernaast', async ({ app }) => {
  await app.setViewportSize({ width: 1100, height: 620 });
  await example(app);
  await app.getByRole('button', { name: /^Memories/ }).click();
  await expect(app.locator('.year')).toHaveText(['2022', '2021']);
  await expect(bubble(app)).toBeHidden();
  const from = await middle(app);
  await app.mouse.move(from.x, from.y);
  await app.mouse.down();
  await expect(bubble(app)).toHaveText('Juli 2022');
  await app.mouse.move(from.x, 700, { steps: 10 });
  await expect(bubble(app)).toHaveText('Mei 2021');
  await expect(app.locator('.gallery h3').last()).toBeInViewport();
  // Bij het streepje van 2021 hoort ook echt 2021.
  const mark = (await app.locator('.year').last().boundingBox())!;
  await app.mouse.move(from.x, mark.y + mark.height / 2 + 1, { steps: 5 });
  await expect(bubble(app)).toHaveText('December 2021');
  await app.mouse.up();
  await expect(bubble(app)).toBeHidden();
});

test('werkt met het toetsenbord en bij gewoon scrollen, maar niet bij springen', async ({ app }) => {
  await example(app);
  await chat(app, 'Lotte').click();
  await expect(app.locator('.year')).toHaveText(['2021', '2022']);
  await thumb(app).focus();
  await app.keyboard.press('Home');
  await expect(app.locator('[data-message="0"]')).toBeInViewport();
  await expect(bubble(app)).toContainText('14 mei 2021');
  await app.keyboard.press('PageDown');
  await expect(thumb(app)).not.toHaveAttribute('aria-valuenow', '0');
  await app.keyboard.press('End');
  await expect(app.locator('.row').last()).toBeInViewport();
  await expect(bubble(app)).toContainText('10 juli 2022');
  await expect(bubble(app)).toBeHidden();

  await app.getByRole('button', { name: 'Ga naar datum' }).click();
  await app.keyboard.press('Escape');
  await app.getByRole('searchbox').fill('steenkoud');
  await app.locator('.hit').first().click();
  await expect(app.locator('.row.found')).toBeInViewport();
  await app.waitForTimeout(200);
  await expect(bubble(app)).toBeHidden();

  await app.locator('.messages').hover();
  await app.mouse.wheel(0, 200);
  await expect(bubble(app)).toBeVisible();
  await expect(bubble(app)).toBeHidden();
});

test('blijft weg als alles al in beeld past, en past op een smal scherm', async ({ app }) => {
  await example(app);
  await chat(app, 'Noah').click();
  await app.setViewportSize({ width: 1200, height: 1400 });
  await expect(app.locator('.scrubber')).toBeHidden();

  await app.setViewportSize({ width: 360, height: 640 });
  await app.getByRole('button', { name: 'Terug' }).click();
  await chat(app, 'Lotte').click();
  await expect(thumb(app)).toBeVisible();
  await expect(app.locator('.year').first()).toBeHidden();
  await thumb(app).focus();
  await app.keyboard.press('PageUp');
  await expect(bubble(app)).toBeVisible();
  const box = (await bubble(app).boundingBox())!;
  expect(box.x).toBeGreaterThan(0);
  expect(await app.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // De schuif ligt niet over de berichten.
  const [edge, rows] = await Promise.all([thumb(app).boundingBox(), app.locator('.row').last().boundingBox()]);
  expect(rows!.x + rows!.width).toBeLessThanOrEqual(edge!.x);
});

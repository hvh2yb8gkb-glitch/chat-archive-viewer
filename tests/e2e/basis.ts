import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test as base, type Page } from '@playwright/test';
import { makeExport } from '../../scripts/testdata.ts';

export const APP = pathToFileURL(join(import.meta.dirname, '../../dist/chatarchief.html')).href;
export const made = makeExport();
export const zips = made.zips.map(({ name, data }) => ({ name, mimeType: 'application/zip', buffer: data }));

/** Elke test bewaakt vanzelf: geen netwerkverzoek, geen CSP-fout, geen scriptfout. */
export const test = base.extend<{ app: Page }>({
  app: async ({ page }, use) => {
    const wrong: string[] = [];
    page.on('request', r => { if (!/^(file|blob|data):/.test(r.url())) wrong.push(`verzoek: ${r.url()}`); });
    page.on('pageerror', e => wrong.push(`fout: ${e}`));
    page.on('console', m => { if (m.type() === 'error') wrong.push(`console: ${m.text()}`); });
    page.on('dialog', d => { wrong.push(`dialoog: ${d.message()}`); void d.dismiss(); });
    await use(page);
    expect(wrong).toEqual([]);
  },
});

export async function openChats(page: Page, files = zips) {
  await page.goto(APP);
  await page.locator('#zips').setInputFiles(files);
  await page.getByRole('button', { name: 'Bekijk chats' }).click();
}
export const chat = (page: Page, name: string) => page.locator('.chat').filter({ has: page.locator('.name', { hasText: new RegExp(`^${name}$`) }) });

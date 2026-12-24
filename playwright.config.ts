import { defineConfig } from '@playwright/test';

// Edge staat op elke Windows-pc, dus er hoeft geen aparte browser gedownload te worden.
export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results',
  fullyParallel: true,
  workers: 4,
  timeout: 60_000,
  use: { channel: 'msedge', offline: true, locale: 'nl-BE', timezoneId: 'Europe/Brussels' },
});

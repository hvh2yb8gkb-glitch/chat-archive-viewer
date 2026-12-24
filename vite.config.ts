import { createHash } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { defineConfig } from 'vitest/config';

/**
 * Zet een CSP in het gebouwde bestand. Alleen ons eigen script mag draaien (via zijn hash),
 * en elke verbinding naar buiten is geblokkeerd.
 */
function lockDown(): Plugin {
  let dir = '';
  return {
    name: 'chatarchief-csp',
    apply: 'build',
    enforce: 'post',
    configResolved(config) { dir = resolve(config.root, config.build.outDir); },
    async writeBundle(_options, bundle) {
      if (!bundle['index.html']) return;
      const from = join(dir, 'index.html');
      const html = await readFile(from, 'utf8');
      const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
      if (!scripts.length || scripts.some(s => /\ssrc=/.test(s[1]!))) throw new Error('Script is niet ingebouwd');
      const hashes = scripts.map(s => `'sha256-${createHash('sha256').update(s[2]!).digest('base64')}'`);
      const csp = [
        "default-src 'none'", `script-src ${hashes.join(' ')}`, "style-src 'unsafe-inline'",
        'img-src blob: data:', 'media-src blob: data:', 'font-src data:', 'worker-src blob:',
        "connect-src 'none'", "form-action 'none'", "base-uri 'none'",
      ].join('; ');
      await writeFile(from, html.replace(/<meta charset="utf-8">/i, tag => `${tag}\n<meta http-equiv="Content-Security-Policy" content="${csp}">`));
      await rename(from, join(dir, 'chatarchief.html'));
    },
  };
}

export default defineConfig({
  plugins: [viteSingleFile({ removeViteModuleLoader: true }), lockDown()],
  build: { target: 'es2023' },
  test: { include: ['tests/*.test.ts'] },
});

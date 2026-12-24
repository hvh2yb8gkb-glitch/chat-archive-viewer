// Schrijft de verzonnen export naar testdata/ (staat in .gitignore).
import { mkdir, writeFile } from 'node:fs/promises';
import { makeExport } from './testdata.ts';

const folder = new URL('../testdata/', import.meta.url);
await mkdir(folder, { recursive: true });
const { zips, expected, counts } = makeExport();
for (const { name, data } of zips) {
  await writeFile(new URL(name, folder), data);
  console.log(`${name}  ${(data.length / 1e6).toFixed(1)} MB`);
}
await writeFile(new URL('verwacht.json', folder), JSON.stringify({ counts, expected }, null, 1));
console.log(counts);

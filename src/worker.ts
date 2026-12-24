import { importFiles, type Imported } from './core/import.ts';
import type { InputFile } from './core/types.ts';
import type { FromWorker, ToWorker } from './importer.ts';

const send = (message: FromWorker) => postMessage(message);
let imported: Imported | null = null;
const inputs: InputFile[] = [];

/** In stukken versturen, zodat de pagina tussendoor kan reageren. */
const CHUNK = 5000;

addEventListener('message', async ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'inputs') {
    inputs.push(...data.inputs);
  } else if (data.type === 'import') {
    try {
      imported = await importFiles(inputs, { onProgress: progress => send({ type: 'progress', progress }) });
      const { archive } = imported;
      send({
        type: 'archive',
        archive: { ...archive, conversations: archive.conversations.map(c => ({ ...c, messages: [] })) },
      });
      for (const [conversation, { messages }] of archive.conversations.entries()) {
        for (let i = 0; i < messages.length; i += CHUNK) {
          send({ type: 'messages', conversation, messages: messages.slice(i, i + CHUNK) });
        }
        // De pagina heeft nu haar eigen kopie; hier zijn alleen de bestanden nog nodig.
        archive.conversations[conversation]!.messages = [];
      }
      send({ type: 'done' });
    } catch (error) {
      send({ type: 'failed', message: String(error) });
    }
  } else {
    try {
      if (!imported) throw new Error('Nog niets ingelezen');
      send({ type: 'file', request: data.request, blob: await imported.readFile(data.id) });
    } catch (error) {
      send({ type: 'file', request: data.request, error: String(error) });
    }
  }
});

send({ type: 'ready' });

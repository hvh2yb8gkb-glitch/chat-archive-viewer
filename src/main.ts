import '@fontsource-variable/figtree/index.css';
import './style.css';
import { noEdits, Workspace } from './core/edits.ts';
import type { InputFile } from './core/types.ts';
import { fromDrop } from './drop.ts';
import { makeExample } from './example/example.ts';
import { language, t } from './i18n.ts';
import { openExport, type Session } from './importer.ts';
import { EditStorage } from './storage.ts';
import { chatScreen } from './ui/chats.ts';
import { startScreen } from './ui/start.ts';

const app = document.querySelector<HTMLElement>('#app')!;
document.documentElement.lang = language;
document.title = t.title;

let session: Session | null = null;
let work: Workspace | null = null;
let chats: ReturnType<typeof chatScreen> | null = null;
let running: AbortController | null = null;
let storage: EditStorage | null = null;

const start = startScreen({ load, example: () => void load(null), cancel: () => running?.abort(), openChats: showChats, reset });
app.append(start.node);

/** In een geopend gesprek doet slepen niets, zodat je archief niet per ongeluk verdwijnt. */
const canDrop = () => start.node.isConnected;
addEventListener('dragover', event => { event.preventDefault(); if (canDrop()) start.dragging(true); });
addEventListener('dragleave', event => { if (!event.relatedTarget) start.dragging(false); });
addEventListener('drop', async event => {
  event.preventDefault();
  start.dragging(false);
  if (event.dataTransfer && canDrop()) void load(await fromDrop(event.dataTransfer));
});

function close() {
  running?.abort();
  chats?.close();
  session?.close();
  chats = session = work = null;
}

function reset() {
  close();
  // Eerst tonen: alleen een zichtbaar scherm kan de focus krijgen.
  app.replaceChildren(start.node);
  start.showIntro();
}

/** Leest deze bestanden, of het verzonnen voorbeeld bij null. */
async function load(inputs: InputFile[] | null) {
  if (inputs && !inputs.length) return;
  close();
  const mine = running = new AbortController();
  start.showProgress();
  try {
    const opened = await openExport(inputs ?? makeExample(), { signal: mine.signal, onProgress: start.progress });
    const edits = inputs ? await loadEdits() : noEdits();
    if (mine.signal.aborted) return opened.close();
    session = opened;
    work = new Workspace(session.archive, edits);
    if (!inputs) return showChats(true);
    start.showSummary(session, work);
  } catch {
    if (running === mine) start.showIntro(mine.signal.aborted ? t.cancelled : t.failed);
  }
}

/** Lukt bewaren in deze browser niet, dan werkt de rest gewoon door. */
async function loadEdits() {
  try {
    storage ??= await EditStorage.open();
    return await storage.load();
  } catch {
    storage = null;
    return noEdits();
  }
}

function showChats(example = false) {
  chats ??= chatScreen({
    work: work!, readFile: session!.readFile,
    // Wat je in het voorbeeld doet, hoort niet tussen je eigen koppelingen.
    save: example ? null : storage && (change => storage!.save(change)),
    leaveExample: example ? reset : undefined,
    showOverview: () => { app.replaceChildren(start.node); start.showSummary(session!, work!); },
  });
  app.replaceChildren(chats.node);
}

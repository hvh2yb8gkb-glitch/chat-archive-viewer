import { indexFiles } from './files.ts';
import { matchMedia } from './match.ts';
import { exifDay, probeMp4 } from './probe.ts';
import {
  parseAccount, parseHistory, parseMemories, parsePeople, ShapeError,
  type Counters, type HistoryFile,
} from './parse.ts';
import type { Archive, FileRecord, InputFile, MemoryItem, Person, Problem, Progress } from './types.ts';

export interface ImportOptions {
  signal?: AbortSignal;
  onProgress?: (progress: Progress) => void;
}

export interface Imported {
  archive: Archive;
  readFile(id: number): Promise<Blob>;
}

/** Een browser kan geen langere tekst dan ongeveer een half miljard tekens aan. */
const MAX_JSON = 2 ** 30;
/** Een gecomprimeerd bestand moet eerst helemaal uitgepakt worden; doe dat niet voor enorme video's. */
const MAX_LOOK = 2 ** 28;

export async function importFiles(inputs: InputFile[], { signal, onProgress }: ImportOptions = {}): Promise<Imported> {
  const index = await indexFiles(inputs, {
    signal, onProgress: (done, total) => onProgress?.({ step: 'index', done, total }),
  });
  const problems: Problem[] = [...index.problems];
  const counters: Counters = { skipped: {}, undated: 0, timeConflicts: 0 };

  const jsonFiles = index.files.filter(f => f.kind === 'json');
  const contents: { file: FileRecord; data: unknown }[] = [];
  for (const [i, file] of jsonFiles.entries()) {
    onProgress?.({ step: 'read', done: i, total: jsonFiles.length });
    signal?.throwIfAborted();
    if (file.size > MAX_JSON) {
      problems.push({ code: 'json-too-big', detail: file.path });
      continue;
    }
    try {
      const bytes = await (await index.read(file.id)).arrayBuffer();
      contents.push({ file, data: JSON.parse(new TextDecoder().decode(bytes)) });
    } catch {
      problems.push({ code: 'json-unreadable', detail: file.path });
    }
  }

  if (!jsonFiles.some(f => /^(chat|snap)_history\.json$/i.test(f.name))) {
    const html = index.files.some(f => /^(chat|snap)_history.*\.html$/i.test(f.name));
    problems.push({ code: html ? 'html-only' : 'no-json', detail: '' });
  }

  /** Voert een parser uit voor elk bestand met deze naam; een vreemde vorm is een melding, geen crash. */
  const each = (name: string, parse: (data: unknown) => void) => {
    for (const { file, data } of contents) {
      if (file.name.toLowerCase() !== name) continue;
      try {
        parse(data);
      } catch (error) {
        if (!(error instanceof ShapeError)) throw error;
        problems.push({ code: 'json-shape', detail: file.path });
      }
    }
  };

  const people = new Map<string, Person>();
  let self: Person | null = null;
  const memories: MemoryItem[] = [];
  const histories: HistoryFile[] = [];
  each('account.json', data => { self ??= parseAccount(data); });
  each('friends.json', data => parsePeople(data, people, counters));
  each('memories_history.json', data => {
    const seen = new Set(memories.map(m => JSON.stringify(m)));
    memories.push(...parseMemories(data, counters).filter(m => !seen.has(JSON.stringify(m))));
  });
  for (const source of ['chat_history.json', 'snap_history.json'] as const) {
    each(source, data => {
      if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new ShapeError(source);
      histories.push({ source, data });
    });
  }

  onProgress?.({ step: 'parse', done: 0, total: 1 });
  let lastPause = performance.now();
  const conversations = await parseHistory(histories, people, (self as Person | null)?.username ?? null, counters, async () => {
    signal?.throwIfAborted();
    if (performance.now() - lastPause < 30) return;
    await new Promise(resolve => setTimeout(resolve));
    lastPause = performance.now();
  });
  onProgress?.({ step: 'parse', done: 1, total: 1 });

  /** Een onleesbaar mediabestand mag het inlezen niet stoppen. */
  const look = async <T>(file: FileRecord, inspect: (blob: Blob) => Promise<T>): Promise<T | null> => {
    signal?.throwIfAborted();
    if (file.size > MAX_LOOK && !index.isStored(file.id)) return null;
    try {
      return await inspect(await index.read(file.id));
    } catch {
      return null;
    }
  };
  const { links, checks, problems: unmatched } = await matchMedia({
    files: index.files, conversations, memories,
    probe: file => /\.(mp4|m4v|mov|3gp)$/i.test(file.name) ? look(file, probeMp4) : Promise.resolve(null),
    exifDay: file => /\.jpe?g$/i.test(file.name) ? look(file, exifDay) : Promise.resolve(null),
    onProgress: (done, total) => onProgress?.({ step: 'match', done, total }),
  });
  signal?.throwIfAborted();
  problems.push(...unmatched);

  return {
    archive: {
      self,
      people: [...people.values()],
      conversations,
      memories,
      files: index.files,
      links,
      report: { problems, timeChecks: checks, duplicates: index.duplicates, ...counters },
    },
    readFile: index.read,
  };
}

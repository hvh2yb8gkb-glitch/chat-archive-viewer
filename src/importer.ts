import { importFiles, type Imported, type ImportOptions } from './core/import.ts';
import type { Archive, InputFile, Message, Progress } from './core/types.ts';
import ImportWorker from './worker.ts?worker&inline';

export type ToWorker =
  | { type: 'inputs'; inputs: InputFile[] }
  | { type: 'import' }
  | { type: 'read'; request: number; id: number };

export type FromWorker =
  | { type: 'ready' }
  | { type: 'progress'; progress: Progress }
  | { type: 'archive'; archive: Archive }
  | { type: 'messages'; conversation: number; messages: Message[] }
  | { type: 'done' }
  | { type: 'failed'; message: string }
  | { type: 'file'; request: number; blob: Blob }
  | { type: 'file'; request: number; error: string };

export interface Session extends Imported {
  mode: 'worker' | 'main';
  close(): void;
}

/** Leest in een worker, of op de hoofdthread als de browser geen worker toelaat. */
export async function openExport(inputs: InputFile[], options: ImportOptions = {}): Promise<Session> {
  const worker = await startWorker();
  options.signal?.throwIfAborted();
  if (worker) return readInWorker(worker, inputs, options);
  return { ...await importFiles(inputs, options), mode: 'main', close() {} };
}

function startWorker(): Promise<Worker | null> {
  return new Promise(resolve => {
    let worker: Worker;
    try {
      worker = new ImportWorker();
    } catch {
      return resolve(null);
    }
    const settle = (result: Worker | null) => {
      clearTimeout(timer);
      worker.onmessage = worker.onerror = null;
      if (!result) worker.terminate();
      resolve(result);
    };
    const timer = setTimeout(() => settle(null), 5000);
    worker.onmessage = () => settle(worker);
    worker.onerror = () => settle(null);
  });
}

function readInWorker(worker: Worker, inputs: InputFile[], { signal, onProgress }: ImportOptions): Promise<Session> {
  return new Promise((resolve, reject) => {
    const post = (message: ToWorker) => worker.postMessage(message);
    const waiting = new Map<number, PromiseWithResolvers<Blob>>();
    let archive: Archive;
    let requests = 0;

    const stop = (reason: unknown) => {
      worker.terminate();
      signal?.removeEventListener('abort', abort);
      for (const { reject } of waiting.values()) reject(reason);
      waiting.clear();
      reject(reason);
    };
    const abort = () => stop(signal!.reason);
    signal?.addEventListener('abort', abort);

    worker.onerror = event => stop(new Error(event.message));
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      switch (data.type) {
        case 'progress': onProgress?.(data.progress); break;
        case 'archive': archive = data.archive; break;
        case 'messages': archive.conversations[data.conversation]!.messages.push(...data.messages); break;
        case 'failed': stop(new Error(data.message)); break;
        case 'done':
          signal?.removeEventListener('abort', abort);
          resolve({
            mode: 'worker',
            archive,
            readFile: id => {
              const request = ++requests;
              const result = Promise.withResolvers<Blob>();
              waiting.set(request, result);
              post({ type: 'read', request, id });
              return result.promise;
            },
            close: () => stop(new Error('Archief gesloten')),
          });
          break;
        case 'file': {
          const result = waiting.get(data.request);
          waiting.delete(data.request);
          if ('blob' in data) result?.resolve(data.blob);
          else result?.reject(new Error(data.error));
        }
      }
    };
    // Duizenden bestanden in één keer doorgeven zet de pagina meer dan een seconde stil.
    void (async () => {
      for (let i = 0; i < inputs.length && !signal?.aborted; i += 400) {
        post({ type: 'inputs', inputs: inputs.slice(i, i + 400) });
        await new Promise(resolve => setTimeout(resolve));
      }
      if (!signal?.aborted) post({ type: 'import' });
    })();
  });
}

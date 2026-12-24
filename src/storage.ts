import type { Change, Edits } from './core/edits.ts';
import { noEdits } from './core/edits.ts';

const STORES = ['links', 'names'] as const;

/** Bewaart eigen koppelingen en namen in deze browser. Gooit een fout als de browser dat niet toelaat. */
export class EditStorage {
  readonly #db: IDBDatabase;
  private constructor(db: IDBDatabase) { this.#db = db; }

  static open(): Promise<EditStorage> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('chatarchief', 1);
      request.onupgradeneeded = () => { for (const name of STORES) request.result.createObjectStore(name); };
      request.onsuccess = () => {
        // Een nieuwere versie in een ander tabblad mag niet op ons hoeven wachten.
        request.result.onversionchange = () => request.result.close();
        resolve(new EditStorage(request.result));
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('Opslag bezet'));
    });
  }

  load(): Promise<Edits> {
    return new Promise((resolve, reject) => {
      const edits = noEdits();
      const transaction = this.#db.transaction(STORES);
      for (const name of STORES) {
        transaction.objectStore(name).openCursor().onsuccess = event => {
          const cursor = (event.target as IDBRequest<IDBCursorWithValue | null>).result;
          if (!cursor) return;
          (edits[name] as Map<string, unknown>).set(String(cursor.key), cursor.value);
          cursor.continue();
        };
      }
      transaction.oncomplete = () => resolve(edits);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  }

  /** Schrijft alleen wat veranderde, zodat twee open tabbladen elkaars werk niet wissen. */
  save(change: Change): Promise<void> {
    return new Promise((resolve, reject) => {
      const transaction = this.#db.transaction(STORES, 'readwrite');
      for (const name of STORES) {
        const store = transaction.objectStore(name);
        for (const [key, value] of change[name]) {
          if (value === null) store.delete(key);
          else store.put(value, key);
        }
      }
      transaction.oncomplete = () => resolve();
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  }
}

/** Hoeveel bestanden we tegelijk uitpakken, en hoeveel ongebruikte we nog even bewaren. */
const PARALLEL = 4;
const KEEP = 24;

interface Item { url: Promise<string>; resolve(url: string): void; reject(error: unknown): void; made: string | null; users: number; started: boolean }

/**
 * Geeft object-URL's uit voor mediabestanden. Een bestand wordt pas uitgepakt als iets het
 * nodig heeft, het laatst gevraagde eerst, en zijn URL wordt opgeruimd als niets het nog toont.
 */
export class MediaStore {
  readonly #read: (id: number) => Promise<Blob>;
  readonly #items = new Map<number, Item>();
  readonly #queue: number[] = [];
  #busy = 0;

  constructor(read: (id: number) => Promise<Blob>) { this.#read = read; }

  get openUrls(): number { return [...this.#items.values()].filter(i => i.made).length; }

  acquire(id: number): Promise<string> {
    let item = this.#items.get(id);
    if (!item) {
      const { promise, resolve, reject } = Promise.withResolvers<string>();
      promise.catch(() => {});
      item = { url: promise, resolve, reject, made: null, users: 0, started: false };
      this.#queue.push(id);
    }
    // Achteraan zetten: de Map onthoudt zo wat het laatst gebruikt is.
    this.#items.delete(id);
    this.#items.set(id, item);
    item.users++;
    this.#next();
    return item.url;
  }

  release(id: number): void {
    const item = this.#items.get(id);
    if (!item) return;
    item.users--;
    // Nog niet begonnen en niemand kijkt meer: dan ook niet uitpakken.
    if (!item.users && !item.started) {
      this.#items.delete(id);
      this.#queue.splice(this.#queue.indexOf(id), 1);
      item.reject(new DOMException('Niet meer nodig', 'AbortError'));
    }
    this.#clean(KEEP);
  }

  close(): void {
    for (const item of this.#items.values()) item.users = 0;
    this.#queue.length = 0;
    this.#clean(0);
    this.#items.clear();
  }

  #next(): void {
    while (this.#busy < PARALLEL && this.#queue.length) {
      const id = this.#queue.pop()!;
      const item = this.#items.get(id)!;
      item.started = true;
      this.#busy++;
      this.#read(id).then(blob => {
        // Tussendoor kan het archief gesloten zijn.
        if (this.#items.get(id) === item) item.resolve(item.made = URL.createObjectURL(blob));
      }, error => {
        if (this.#items.get(id) === item) this.#items.delete(id);
        item.reject(error);
      }).finally(() => { this.#busy--; this.#clean(KEEP); this.#next(); });
    }
  }

  #clean(keep: number): void {
    const idle = [...this.#items].filter(([, item]) => !item.users && item.made);
    for (const [id, item] of idle.slice(0, Math.max(0, idle.length - keep))) {
      URL.revokeObjectURL(item.made!);
      this.#items.delete(id);
    }
  }
}

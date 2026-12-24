import type { Archive, Conversation, FileLink, FileRecord } from './types.ts';

/**
 * Wat de gebruiker zelf aanpaste. De sleutels blijven gelijk als dezelfde export opnieuw geladen wordt:
 * bestanden op naam en grootte, personen op gebruikersnaam.
 */
export interface Edits {
  /** Bij welke gesprekken een bestand hoort. Een lege lijst betekent: bij geen enkel. */
  links: Map<string, string[]>;
  names: Map<string, string>;
}

/** Een wijziging. Null betekent: terug naar wat de app zelf vond. */
export interface Change { links: Map<string, string[] | null>; names: Map<string, string | null> }

export const noEdits = (): Edits => ({ links: new Map(), names: new Map() });

const DAY = 86_400_000;
export const MAX_NAME = 80;
const cleanName = (name: string) => name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);

/** Het archief met de aanpassingen van de gebruiker eroverheen. De bron zelf verandert nooit. */
export class Workspace {
  readonly archive: Archive;
  readonly edits: Edits;
  links: FileLink[] = [];
  conversations: Conversation[] = [];
  /** Wordt bij elke wijziging aangeroepen, ook bij ongedaan maken. */
  onChange: ((change: Change) => void) | null = null;
  readonly #files: Map<number, FileRecord>;
  readonly #found: Map<number, FileLink>;
  /** Personen uit de vriendenlijst zonder gesprek krijgen er pas een als er iets aan gekoppeld is. */
  readonly #extra = new Map<string, Conversation>();
  readonly #undo: Change[] = [];
  readonly #known: Map<string, string>;
  #activity: Map<number, string[]> | null = null;

  constructor(archive: Archive, edits: Edits = noEdits()) {
    this.archive = archive;
    this.edits = edits;
    this.#files = new Map(archive.files.map(f => [f.id, f]));
    this.#found = new Map(archive.links.map(l => [l.file, l]));
    this.#known = new Map(archive.people.filter(p => p.displayName).map(p => [p.username, p.displayName!]));
    const existing = new Set(archive.conversations.map(c => c.id));
    for (const { username, displayName } of archive.people) {
      if (!existing.has(username) && username !== archive.self?.username) {
        this.#extra.set(username, { id: username, isGroup: false, title: displayName, messages: [] });
      }
    }
    this.#build();
  }

  /** Alle gesprekken waaraan iets te koppelen is. */
  get choices(): Conversation[] { return [...this.archive.conversations, ...this.#extra.values()]; }
  get canUndo(): boolean { return this.#undo.length > 0; }

  person(username: string): string { return this.edits.names.get(username) ?? this.#known.get(username) ?? username; }
  title({ id, title }: Conversation): string { return title ?? this.person(id); }

  /** Wie in dit gesprek geen bekende naam heeft. De groep zelf staat vooraan als ook die er geen heeft. */
  nameless(conversation: Conversation): string[] {
    const ids = new Set<string>();
    if (conversation.title === null) ids.add(conversation.id);
    for (const { me, from } of conversation.messages) if (!me && !this.#known.has(from)) ids.add(from);
    return [...ids].filter(id => !this.#known.has(id));
  }

  /** Koppelt bestanden aan één gesprek. */
  link(files: number[], conversation: string): void { this.#place(files, () => [conversation]); }

  /** Haalt bestanden uit een gesprek. Horen ze nergens anders meer, dan komen ze bij de niet gekoppelde. */
  unlink(files: number[], conversation: string): void {
    this.#place(files, link => link.targets.map(t => t.conversation).filter(id => id !== conversation));
  }

  rename(names: Iterable<[string, string]>): void {
    const change: Change = { links: new Map(), names: new Map() };
    for (const [id, value] of names) {
      const name = cleanName(value) || null;
      if (name !== (this.edits.names.get(id) ?? null)) change.names.set(id, name);
    }
    if (change.names.size) this.#change(change);
  }

  /** Voegt geladen aanpassingen toe; bij dezelfde sleutel wint wat geladen wordt. */
  merge(edits: Edits): { links: number; names: number; unused: number } {
    const present = new Set(this.archive.files.map(f => f.key));
    const unused = [...edits.links.keys()].filter(key => !present.has(key)).length;
    this.#change({ links: new Map(edits.links), names: new Map(edits.names) });
    return { links: edits.links.size - unused, names: edits.names.size, unused };
  }

  undo(): void {
    const change = this.#undo.pop();
    if (change) this.#apply(change);
  }

  /** Gesprekken die bij deze bestanden kunnen passen: hoe meer bestanden, hoe hoger. */
  suggest(files: number[]): Conversation[] {
    const score = new Map<string, number>();
    for (const file of files) {
      const link = this.#found.get(file)!;
      // Bij een bestand dat de gebruiker loshaalde, zijn er nog geen suggesties gemaakt.
      const ids = link.suggestions.length ? link.suggestions : [...new Set([...link.targets.map(t => t.conversation), ...this.#activeOn(link.day)])];
      ids.forEach((id, i) => score.set(id, (score.get(id) ?? 0) + 1 + 1 / (i + 2)));
    }
    const byId = new Map(this.choices.map(c => [c.id, c]));
    return [...score].sort((a, b) => b[1] - a[1]).map(([id]) => byId.get(id)!).filter(Boolean);
  }

  #activeOn(day: string | null): string[] {
    if (!day) return [];
    if (!this.#activity) {
      const days = new Map<number, Set<string>>();
      for (const { id, messages } of this.archive.conversations) for (const { time } of messages) {
        if (time === null) continue;
        const key = Math.floor(time / DAY);
        const active = days.get(key);
        if (active) active.add(id);
        else days.set(key, new Set([id]));
      }
      this.#activity = new Map([...days].map(([key, ids]) => [key, [...ids]]));
    }
    return this.#activity.get(Date.parse(day) / DAY) ?? [];
  }

  #place(files: number[], where: (link: FileLink) => string[]): void {
    const change: Change = { links: new Map(), names: new Map() };
    const now = new Map(this.links.map(l => [l.file, l]));
    for (const file of files) {
      const link = now.get(file)!;
      const wanted = where(link);
      // Wat vanzelf al niet gekoppeld was, hoeven we niet te onthouden.
      change.links.set(this.#files.get(file)!.key, !wanted.length && this.#found.get(file)!.place === 'unlinked' ? null : wanted);
    }
    this.#change(change);
  }

  #change(change: Change): void { this.#undo.push(this.#apply(change)); }

  /** Voert een wijziging uit en geeft de omgekeerde terug. */
  #apply(change: Change): Change {
    const swap = <T>(map: Map<string, T>, changes: Map<string, T | null>) => new Map([...changes].map(([key, value]) => {
      const old = map.get(key) ?? null;
      if (value === null) map.delete(key);
      else map.set(key, value);
      return [key, old] as const;
    }));
    const inverse: Change = { links: swap(this.edits.links, change.links), names: swap(this.edits.names, change.names) };
    this.#build();
    this.onChange?.(change);
    return inverse;
  }

  #build(): void {
    const known = new Set(this.choices.map(c => c.id));
    const used = new Set<string>();
    this.links = this.archive.links.map(link => {
      const wanted = this.edits.links.get(this.#files.get(link.file)!.key);
      if (!wanted || (link.place !== 'chat' && link.place !== 'unlinked')) return link;
      const ids = wanted.filter(id => known.has(id));
      // Een gesprek dat niet in deze export zit, laat de koppeling zoals ze was.
      if (wanted.length && !ids.length) return link;
      for (const id of ids) used.add(id);
      return place(link, ids);
    });
    this.conversations = [...this.archive.conversations, ...[...this.#extra.values()].filter(c => used.has(c.id))];
  }
}

function place(link: FileLink, ids: string[]): FileLink {
  // Bij een koppeling op dag kan het tijdstip van het gevonden bericht komen; elders zegt dat niets.
  const time = link.method === 'day' ? null : link.time;
  if (!ids.length) return { ...link, place: 'unlinked', method: null, certainty: null, targets: [], time };
  const found = link.targets.filter(t => ids.includes(t.conversation));
  // Alleen een deel weggehaald: de rest blijft zo zeker als ze was.
  if (found.length === ids.length && found.length < link.targets.length) return { ...link, targets: found };
  const same = found.length === ids.length;
  return {
    ...link, place: 'chat', method: 'manual', certainty: 'certain', time: same ? link.time : time,
    targets: ids.map(id => found.find(t => t.conversation === id) ?? { conversation: id, message: null }),
  };
}

const FORMAT = 'chatarchief-koppelingen';

/** Alleen bestandsnamen, gebruikersnamen en eigen namen: geen berichten of foto's. */
export const editsToJson = ({ links, names }: Edits): string =>
  JSON.stringify({ format: FORMAT, version: 1, links: Object.fromEntries(links), names: Object.fromEntries(names) }, null, 1);

/** Leest een eerder opgeslagen bestand. Geeft null als het iets anders is; kapotte regels vallen weg. */
export function editsFromJson(text: string): Edits | null {
  let data: unknown;
  try { data = JSON.parse(text); } catch { return null; }
  if (typeof data !== 'object' || data === null || (data as { format?: unknown }).format !== FORMAT) return null;
  const { links, names } = data as { links?: unknown; names?: unknown };
  const entries = (value: unknown) => typeof value === 'object' && value !== null && !Array.isArray(value) ? Object.entries(value) : [];
  const edits = noEdits();
  for (const [key, ids] of entries(links)) {
    if (Array.isArray(ids) && ids.every(id => typeof id === 'string')) edits.links.set(key, [...new Set(ids as string[])]);
  }
  for (const [id, name] of entries(names)) {
    if (typeof name === 'string' && cleanName(name)) edits.names.set(id, cleanName(name));
  }
  return edits;
}

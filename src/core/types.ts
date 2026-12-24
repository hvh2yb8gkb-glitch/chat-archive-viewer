/** Een probleem dat de gebruiker moet weten. De tekst zelf staat in i18n.ts. */
export type ProblemCode =
  | 'zip-unreadable'
  | 'zip-encrypted'
  | 'parts-missing'
  | 'several-exports'
  | 'no-json'
  | 'html-only'
  | 'json-unreadable'
  | 'json-too-big'
  | 'json-shape'
  | 'folder-times';

export interface Problem {
  code: ProblemCode;
  /** Bestandsnaam, deelnummers of iets anders dat het probleem aanwijst. */
  detail: string;
}

export type FileKind = 'chat' | 'memory' | 'json' | 'other';
export type FileRole = 'main' | 'overlay' | 'thumbnail' | 'metadata';
export type MediaType = 'image' | 'video' | 'audio' | 'unknown';

/**
 * Waar de wijzigingstijd vandaan komt. Dit bepaalt hoeveel ze waard is:
 * - zip-utc: extra tijdveld in UTC
 * - zip-dos: gewone zip-tijd, gelezen als UTC, op 2 seconden nauwkeurig
 * - folder: tijd van een uitgepakt bestand, mogelijk verschoven
 */
export type TimeSource = 'zip-utc' | 'zip-dos' | 'folder';

export interface FileRecord {
  /** Volgnummer binnen deze sessie. */
  id: number;
  /** Blijft gelijk als dezelfde export opnieuw wordt geladen, ook als map. */
  key: string;
  name: string;
  path: string;
  size: number;
  kind: FileKind;
  role: FileRole;
  type: MediaType;
  /** Bestandsnaam zonder datum en extensie. */
  mediaId: string | null;
  /** Dag uit de bestandsnaam, als JJJJ-MM-DD. */
  day: string | null;
  mtime: number | null;
  mtimeSource: TimeSource;
}

export type MessageKind =
  | 'text' | 'media' | 'voice' | 'sticker' | 'share'
  | 'snap-image' | 'snap-video' | 'other';

export interface Message {
  from: string;
  me: boolean;
  kind: MessageKind;
  rawType: string;
  /** Milliseconden sinds 1970 in UTC, of null als de datum onbekend is. */
  time: number | null;
  text: string;
  mediaIds: string[];
  saved: boolean;
}

export interface Conversation {
  /** Gebruikersnaam of groeps-ID, de sleutel uit de JSON. */
  id: string;
  isGroup: boolean;
  /** Groepsnaam of weergavenaam; null als er geen bekend is. */
  title: string | null;
  /** Oplopend op tijd. */
  messages: Message[];
}

export interface Person {
  username: string;
  displayName: string | null;
  deleted: boolean;
}

export interface MemoryItem {
  time: number | null;
  type: MediaType;
  location: { lat: number; lon: number } | null;
}

/** Manual: door de gebruiker zelf gekoppeld. */
export type Method = 'id' | 'time' | 'day' | 'manual';
export type Certainty = 'certain' | 'almost' | 'probable';

export interface Target {
  conversation: string;
  /** Plaats in `messages`, of null als alleen het gesprek en de dag bekend zijn. */
  message: number | null;
}

/** Waar een mediabestand terechtkomt. Elk mediabestand heeft er precies één. */
export interface FileLink {
  file: number;
  /**
   * - layer: laag die bij een ander bestand hoort
   * - helper: miniatuur of metadata, niet los te tonen
   */
  place: 'chat' | 'memory' | 'unlinked' | 'layer' | 'helper';
  method: Method | null;
  certainty: Certainty | null;
  targets: Target[];
  /** Mogelijke gesprekken als het bestand niet gekoppeld is, beste eerst. */
  suggestions: string[];
  /** Het bestand met de laag die hierbij hoort. */
  layer: { file: number; certainty: Certainty } | null;
  /** Tijdstip in UTC, of null als hooguit de dag bekend is. */
  time: number | null;
  day: string | null;
  location: MemoryItem['location'];
}

/** Hoe vaak het tijdstip hetzelfde gesprek aanwees als de media-ID. */
export interface TimeCheck { source: TimeSource; same: number; total: number; reliable: boolean }

export interface Report {
  problems: Problem[];
  /** Overgeslagen kapotte items per JSON-bestand. */
  skipped: Record<string, number>;
  /** Berichten zonder leesbare datum. */
  undated: number;
  /** Berichten waarvan de twee tijdvelden elkaar tegenspraken. */
  timeConflicts: number;
  /** Bestanden die meer dan één keer voorkwamen. */
  duplicates: number;
  timeChecks: TimeCheck[];
}

export interface Archive {
  self: Person | null;
  people: Person[];
  conversations: Conversation[];
  memories: MemoryItem[];
  files: FileRecord[];
  links: FileLink[];
  report: Report;
}

export type ImportStep = 'index' | 'read' | 'parse' | 'match';

export interface Progress {
  step: ImportStep;
  done: number;
  total: number;
}

export interface InputFile {
  file: File;
  /** Pad binnen de gekozen map, of de bestandsnaam. */
  path: string;
}

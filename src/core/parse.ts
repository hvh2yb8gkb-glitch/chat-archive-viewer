import { messageTime, parseCreated } from './time.ts';
import type { Conversation, MediaType, MemoryItem, Message, MessageKind, Person } from './types.ts';

type Json = Record<string, unknown>;

export class ShapeError extends Error {}

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string => typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
const filled = (v: unknown): string | null => text(v).trim() || null;
const isGroupId = (id: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);

export interface Counters {
  skipped: Record<string, number>;
  undated: number;
  timeConflicts: number;
}

/** Geeft de browser af en toe ruimte. Nodig als er geen worker is. */
export type Pulse = () => Promise<void>;

export interface HistoryFile {
  source: 'chat_history.json' | 'snap_history.json';
  data: unknown;
}

const KINDS: Record<string, MessageKind> = {
  TEXT: 'text', MEDIA: 'media', NOTE: 'voice', STICKER: 'sticker', SHARE: 'share',
};
const SNAP_KINDS: Record<string, MessageKind> = { IMAGE: 'snap-image', VIDEO: 'snap-video' };

function parseMessage(raw: unknown, source: HistoryFile['source'], self: string | null, counters: Counters): Message | null {
  if (!isObject(raw) || !['From', 'Created', 'Content', 'Media Type'].some(k => filled(raw[k]))) return null;
  const { time, conflict } = messageTime(raw['Created'], raw['Created(microseconds)']);
  if (conflict) counters.timeConflicts++;
  if (time === null) counters.undated++;
  const from = text(raw['From']);
  const rawType = text(raw['Media Type']);
  const kinds = source === 'snap_history.json' ? SNAP_KINDS : KINDS;
  const upper = rawType.toUpperCase();
  return {
    from,
    me: typeof raw['IsSender'] === 'boolean' ? raw['IsSender'] : self !== null && from === self,
    kind: Object.hasOwn(kinds, upper) ? kinds[upper]! : 'other',
    rawType,
    time,
    text: text(raw['Content']),
    mediaIds: text(raw['Media IDs']).split('|').map(id => id.trim()).filter(Boolean),
    saved: raw['IsSaved'] === true,
  };
}

interface Draft { messages: Message[]; title: string | null; titleTime: number }

/**
 * Leest alle chat- en snapgeschiedenis en voegt ze per gesprek samen.
 * Komt hetzelfde JSON-bestand in twee versies voor, dan telt elk bericht één keer.
 */
export async function parseHistory(
  histories: HistoryFile[], people: Map<string, Person>, self: string | null, counters: Counters, pulse: Pulse,
): Promise<Conversation[]> {
  const drafts = new Map<string, Draft>();

  for (const source of ['chat_history.json', 'snap_history.json'] as const) {
    const versions = histories.filter(h => h.source === source);
    const seen = new Map<string, number>();
    for (const { data } of versions) {
      if (!isObject(data)) throw new ShapeError(source);
      const here = new Map<string, number>();
      for (const [id, list] of Object.entries(data)) {
        if (!Array.isArray(list)) { skip(counters, source); continue; }
        let draft = drafts.get(id);
        if (!draft) drafts.set(id, draft = { messages: [], title: null, titleTime: -Infinity });
        const parsed: Message[] = [];
        for (let i = 0; i < list.length; i++) {
          if (i % 5000 === 0) await pulse();
          const message = parseMessage(list[i], source, self, counters);
          if (!message) { skip(counters, source); continue; }
          const title = filled(list[i]['Conversation Title']);
          if (title && (message.time ?? -Infinity) >= draft.titleTime) {
            draft.title = title;
            draft.titleTime = message.time ?? -Infinity;
          }
          if (versions.length > 1) {
            const key = JSON.stringify([id, message]);
            const count = (here.get(key) ?? 0) + 1;
            here.set(key, count);
            if (count <= (seen.get(key) ?? 0)) continue;
            seen.set(key, count);
          }
          parsed.push(message);
        }
        draft.messages = draft.messages.concat(ascending(parsed));
      }
    }
  }

  const conversations: Conversation[] = [];
  for (const [id, draft] of drafts) {
    await pulse();
    const others = new Set(draft.messages.filter(m => !m.me && m.from).map(m => m.from));
    const isGroup = draft.title !== null || isGroupId(id) || others.size > 1;
    conversations.push({
      id,
      isGroup,
      title: draft.title ?? people.get(id)?.displayName ?? null,
      messages: ascending(draft.messages),
    });
  }
  return conversations;
}

const skip = (counters: Counters, file: string) => { counters.skipped[file] = (counters.skipped[file] ?? 0) + 1; };

/**
 * Sorteert oplopend op tijd. Een bericht zonder datum blijft naast zijn buur staan.
 * De export staat meestal van nieuw naar oud; bij gelijke tijden telt die volgorde mee.
 */
function ascending(messages: Message[]): Message[] {
  const dated = messages.filter(m => m.time !== null);
  const newestFirst = dated.length > 1 && dated[0]!.time! > dated.at(-1)!.time!;
  const ordered = newestFirst ? messages.toReversed() : messages;
  let last = ordered.find(m => m.time !== null)?.time ?? 0;
  return ordered
    .map(message => ({ message, at: last = message.time ?? last }))
    .sort((a, b) => a.at - b.at)
    .map(({ message }) => message);
}

/** Leest alle lijsten uit friends.json. Actieve vrienden gaan voor op de rest. */
export function parsePeople(data: unknown, people: Map<string, Person>, counters: Counters): void {
  if (!isObject(data)) throw new ShapeError('friends.json');
  const lists = Object.entries(data).sort(([a], [b]) => rank(a) - rank(b));
  for (const [list, items] of lists) {
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      const username = isObject(item) ? filled(item['Username']) : null;
      if (!username) { skip(counters, 'friends.json'); continue; }
      const displayName = filled((item as Json)['Display Name']);
      const known = people.get(username);
      if (known) known.displayName ??= displayName;
      else people.set(username, { username, displayName, deleted: /deleted/i.test(list) });
    }
  }
}

const rank = (list: string) => list === 'Friends' ? 0 : /deleted/i.test(list) ? 1 : 2;

export function parseAccount(data: unknown): Person | null {
  if (!isObject(data)) throw new ShapeError('account.json');
  const basic = isObject(data['Basic Information']) ? data['Basic Information'] : data;
  const username = filled(basic['Username']);
  return username ? { username, displayName: filled(basic['Name']), deleted: false } : null;
}

/** De "Download Link" wordt bewust niet gelezen. */
export function parseMemories(data: unknown, counters: Counters): MemoryItem[] {
  if (!isObject(data)) throw new ShapeError('memories_history.json');
  const list = data['Saved Media'];
  if (list === undefined) return [];
  if (!Array.isArray(list)) throw new ShapeError('memories_history.json');
  const memories: MemoryItem[] = [];
  for (const item of list) {
    if (!isObject(item)) { skip(counters, 'memories_history.json'); continue; }
    const time = parseCreated(item['Date']);
    const raw = text(item['Media Type']).toLowerCase();
    const type: MediaType = raw === 'image' || raw === 'video' ? raw : 'unknown';
    memories.push({ time, type, location: parseLocation(item['Location']) });
  }
  return memories;
}

function parseLocation(value: unknown): MemoryItem['location'] {
  const m = /(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(text(value));
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  // 0,0 betekent in de praktijk "geen locatie".
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat || lon) ? { lat, lon } : null;
}

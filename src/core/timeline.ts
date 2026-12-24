import type { Archive, Conversation, FileLink, FileRecord, Message } from './types.ts';

export interface Media { file: FileRecord; link: FileLink }

/** Eén regel in een gesprek: een bericht, of media waarvan alleen de dag bekend is. */
export interface Entry {
  message: number | null;
  content: Message | null;
  media: Media[];
}

export type Block =
  | { type: 'day'; day: string }
  /** Opeenvolgende berichten van dezelfde persoon. `from` is null als de afzender onbekend is. */
  | { type: 'group'; from: string | null; me: boolean; entries: Entry[] };

/** Media per gesprek, en daarbinnen per bericht. Onder null staat wat alleen een dag heeft. */
export type MediaIndex = Map<string, Map<number | null, Media[]>>;

export function indexMedia({ files, links }: Pick<Archive, 'files' | 'links'>): MediaIndex {
  const byId = new Map(files.map(f => [f.id, f]));
  const index: MediaIndex = new Map();
  for (const link of links) {
    for (const { conversation, message } of link.targets) {
      let messages = index.get(conversation);
      if (!messages) index.set(conversation, messages = new Map());
      const media = { file: byId.get(link.file)!, link };
      const list = messages.get(message);
      if (list) list.push(media);
      else messages.set(message, [media]);
    }
  }
  return index;
}

/** De dag in de tijdzone van de gebruiker, als JJJJ-MM-DD. */
export function localDay(time: number): string {
  const d = new Date(time);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${String(d.getFullYear()).padStart(4, '0')}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

const isSnap = (m: Message) => m.kind === 'snap-image' || m.kind === 'snap-video';

/** Een groep van één persoon wordt na zoveel berichten gesplitst, zodat ze in stukken te tonen is. */
const MAX_GROUP = 40;

export function buildTimeline(
  { messages }: Conversation, media: Map<number | null, Media[]> | undefined, hideSnaps = false,
): Block[] {
  const blocks: Block[] = [];
  // Media zonder bericht: met een tijdstip op hun plaats, met alleen een dag aan het eind van die dag.
  const loose = (media?.get(null) ?? []).map(item => ({ item, day: mediaDay(item), time: item.link.time ?? Infinity }))
    .sort((a, b) => a.day === b.day ? a.time - b.time : (a.day ?? '') < (b.day ?? '') ? -1 : 1);
  let next = 0;
  let day: string | null = null;

  const openDay = (value: string) => { day = value; blocks.push({ type: 'day', day: value }); };
  const flush = (untilDay: string | null, untilTime: number) => {
    for (; next < loose.length; next++) {
      const { item, day: itsDay, time } = loose[next]!;
      if (itsDay !== null && untilDay !== null && (itsDay > untilDay || itsDay === untilDay && time >= untilTime)) return;
      // Zonder datum komt het helemaal vooraan, boven de eerste dag.
      if (itsDay !== null && itsDay !== day) openDay(itsDay);
      const last = blocks.at(-1);
      if (last?.type !== 'group' || last.from !== null || last.entries.length >= MAX_GROUP) blocks.push({ type: 'group', from: null, me: false, entries: [{ message: null, content: null, media: [item] }] });
      else if (time === Infinity && last.entries.at(-1)!.media[0]!.link.time === null && last.entries.at(-1)!.media.length < MAX_GROUP) last.entries.at(-1)!.media.push(item);
      else last.entries.push({ message: null, content: null, media: [item] });
    }
  };
  flush('', 0);

  for (const [index, message] of messages.entries()) {
    const items = media?.get(index) ?? [];
    if (hideSnaps && isSnap(message) && !items.length) continue;
    // Een bericht zonder datum blijft bij de dag van zijn buur.
    const itsDay: string | null = message.time === null ? day : localDay(message.time);
    if (itsDay !== null) {
      if (message.time !== null) flush(itsDay, message.time);
      if (itsDay !== day) openDay(itsDay);
    }
    const last = blocks.at(-1);
    const entry: Entry = { message: index, content: message, media: items };
    if (last?.type === 'group' && last.from === message.from && last.me === message.me && last.entries.length < MAX_GROUP) last.entries.push(entry);
    else blocks.push({ type: 'group', from: message.from, me: message.me, entries: [entry] });
  }
  flush(null, Infinity);
  return blocks;
}

/** Verdeelt de tijdlijn in stukken van ongeveer `size` regels. */
export function chunk(blocks: Block[], size: number): Block[][] {
  const chunks: Block[][] = [];
  let count = Infinity;
  for (const block of blocks) {
    if (count >= size) { chunks.push([]); count = 0; }
    chunks.at(-1)!.push(block);
    count += block.type === 'group' ? block.entries.length : 1;
  }
  return chunks;
}

/** Foto's en video's in de volgorde van het gesprek, om door te bladeren. */
export function visualMedia(blocks: Block[]): { media: Media; entry: Entry }[] {
  return blocks.flatMap(b => b.type === 'group' ? b.entries : [])
    .flatMap(entry => entry.media.filter(m => m.file.type !== 'audio').map(media => ({ media, entry })));
}

export const lastTime = ({ messages }: Conversation): number =>
  messages.findLast(m => m.time !== null)?.time ?? -Infinity;

/** Welke dagen er in de tijdlijn staan, met het aantal regels per dag. */
export function daysIn(blocks: Block[]): Map<string, number> {
  const days = new Map<string, number>();
  let day: string | null = null;
  for (const block of blocks) {
    if (block.type === 'day') days.set(day = block.day, 0);
    else if (day) days.set(day, days.get(day)! + block.entries.length);
  }
  return days;
}

/** De dag waarop media in een raster hoort, of null als die onbekend is. */
export const mediaDay = ({ link }: Media): string | null => link.time === null ? link.day : localDay(link.time);

/** Verdeelt media per maand of dag, nieuwste eerst. Zonder datum staat achteraan, onder null. */
export function groupByDate(media: Media[], by: 'month' | 'day'): { date: string | null; items: Media[] }[] {
  const dated = [...new Map(media.map(m => [m.file.id, { media: m, day: mediaDay(m) ?? '', time: m.link.time ?? -Infinity }])).values()]
    .sort((a, b) => a.day === b.day ? b.time - a.time || b.media.file.id - a.media.file.id : a.day < b.day ? 1 : -1);
  const groups: { date: string | null; items: Media[] }[] = [];
  for (const { media: item, day } of dated) {
    const date = day.slice(0, by === 'month' ? 7 : 10) || null;
    if (!groups.length || groups.at(-1)!.date !== date) groups.push({ date, items: [] });
    groups.at(-1)!.items.push(item);
  }
  return groups;
}

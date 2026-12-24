import type {
  Certainty, Conversation, FileLink, FileRecord, MediaType, MemoryItem, MessageKind, Problem, Target, TimeCheck, TimeSource,
} from './types.ts';

const SECOND = 1000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Een bestand mag 1 seconde vóór tot 3 seconden na het bericht gemaakt zijn. */
const BEFORE = SECOND;
const AFTER = 3 * SECOND;
/** Stap 2 heet pas "bijna zeker" als ze het bij genoeg bekende bestanden goed had. */
const MIN_CHECKS = 20;
const MIN_AGREEMENT = 0.95;

const wholeSecond = (time: number) => Math.floor(time / SECOND) * SECOND;
const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10);
const validDay = (day: string | null) => {
  const time = day ? Date.parse(`${day}T00:00:00Z`) : NaN;
  return Number.isNaN(time) || dayOf(time) !== day ? null : day;
};

/** Een plek in een gesprek waar media hoort te staan. */
interface Slot {
  conversation: string;
  message: number;
  kind: MessageKind;
  me: boolean;
  time: number | null;
  mediaIds: string[];
  /** Hoeveel bestanden hier nog ontbreken. */
  free: number;
}

const ACCEPTS: Partial<Record<MessageKind, readonly MediaType[]>> = {
  media: ['image', 'video'], voice: ['audio'], 'snap-image': ['image'], 'snap-video': ['video'],
};
const accepts = (slot: Slot, type: MediaType) => ACCEPTS[slot.kind]!.includes(type);

/** Het bericht vraagt om een ID van dezelfde soort als dat van het bestand, maar een ander. */
const contradicts = (slot: Slot, file: FileRecord) => {
  const prefix = /^[a-z]+~/i.exec(file.mediaId ?? '')?.[0];
  return prefix !== undefined && slot.mediaIds.some(id => id.startsWith(prefix));
};

export interface MatchInput {
  files: FileRecord[];
  conversations: Conversation[];
  memories: MemoryItem[];
  /** Zegt of een mp4 beeld heeft of alleen geluid. */
  probe(file: FileRecord): Promise<MediaType | null>;
  exifDay(file: FileRecord): Promise<string | null>;
  /** Verschil tussen lokale tijd en UTC. Los mee te geven voor tests. */
  zoneOffset?: (time: number) => number;
  onProgress?: (done: number, total: number) => void;
}

export interface MatchResult { links: FileLink[]; checks: TimeCheck[]; problems: Problem[] }

export async function matchMedia(input: MatchInput): Promise<MatchResult> {
  const { conversations, zoneOffset = t => -new Date(t).getTimezoneOffset() * 60_000 } = input;
  const files = input.files.filter(f => f.kind === 'chat' || f.kind === 'memory');
  const byId = new Map(files.map(f => [f.id, f]));
  const links = new Map(files.map(f => [f.id, emptyLink(f)]));
  const linkOf = (file: FileRecord) => links.get(file.id)!;
  const chat = files.filter(f => f.kind === 'chat' && linkOf(f).place !== 'helper');
  const problems: Problem[] = [];

  const slots = findSlots(conversations);
  const slotAt = new Map(slots.map(s => [`${s.message}|${s.conversation}`, s]));
  const slotFor = (target: Target) => slotAt.get(`${target.message}|${target.conversation}`);

  // Stap 1: media-ID.
  const viaId = linkById(files.filter(f => f.kind === 'chat'), conversations);
  for (const file of chat) {
    const targets = viaId.get(file.id);
    if (!targets) continue;
    if (file.role === 'main') Object.assign(linkOf(file), { place: 'chat', method: 'id', certainty: 'certain', targets });
    if (file.type === 'video' && targets.every(t => slotFor(t)?.kind === 'voice')) file.type = 'audio';
  }
  const mains = chat.filter(f => f.role === 'main');
  const known = mains.filter(f => linkOf(f).method === 'id');

  // Van de rest moeten we weten of een mp4 een filmpje of een spraakbericht is.
  const unknown = mains.filter(f => !linkOf(f).method && f.type === 'video');
  // Een paar tegelijk: het meeste is wachten op de schijf.
  let next = 0;
  let probed = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let file = unknown[next++]; file; file = unknown[next++]) {
      file.type = await input.probe(file) ?? file.type;
      input.onProgress?.(++probed, unknown.length);
    }
  }));

  // Hoe betrouwbaar zijn de tijden? Meet het aan de bestanden uit stap 1.
  const messagesOf = new Map(conversations.map(c => [c.id, c.messages]));
  const messageTimes = (file: FileRecord) => linkOf(file).targets
    .map(t => t.message === null ? null : messagesOf.get(t.conversation)![t.message]!.time).filter(t => t !== null);
  const shift = folderShift(known.filter(f => f.mtimeSource === 'folder' && f.mtime !== null)
    .map(f => ({ mtime: f.mtime!, times: messageTimes(f) })), zoneOffset);
  const timeOf = (file: FileRecord): number | null => {
    if (file.mtime === null || file.mtimeSource !== 'folder') return file.mtime;
    const correction = shift(file.mtime);
    return correction === null ? null : file.mtime + correction;
  };
  const checks = checkTimes(known.filter(f => linkOf(f).targets.some(slotFor)), slots, linkOf, timeOf);
  const reliable = new Set(checks.filter(c => c.reliable).map(c => c.source));

  for (const file of files) for (const target of viaId.get(file.id) ?? []) {
    const slot = slotFor(target);
    if (slot) slot.free = Math.max(0, slot.free - 1);
  }

  // Stap 2: tijdstip.
  let open = mains.filter(f => !linkOf(f).method);
  if (slots.some(s => s.free > 0) && open.some(f => f.mtimeSource === 'folder' && timeOf(f) === null)) problems.push({ code: 'folder-times', detail: '' });
  for (const [id, { event, sure }] of matchByTime(open, slots.filter(s => s.free > 0), timeOf)) {
    const certainty: Certainty = sure && reliable.has(byId.get(id)!.mtimeSource) ? 'almost' : 'probable';
    const targets = event.slots.map(({ conversation, message }) => ({ conversation, message }));
    Object.assign(links.get(id)!, { place: 'chat', method: 'time', certainty, targets });
    for (const slot of event.slots) slot.free--;
  }

  // Een tijd die niet bij de dag in de naam past, zegt niets over dit bestand.
  const trusted = (file: FileRecord) => {
    const time = reliable.has(file.mtimeSource) ? timeOf(file) : null;
    const named = validDay(file.day);
    return time !== null && (named === null || dayOf(time) === named) ? time : null;
  };
  for (const file of files) {
    const link = linkOf(file);
    const time = messageTimes(file)[0] ?? trusted(file);
    link.time = time;
    link.day = time === null ? validDay(file.day) : dayOf(time);
    if (!link.day && file.type === 'image' && link.place !== 'helper') link.day = validDay(await input.exifDay(file));
  }

  // Stap 3: dag.
  open = open.filter(f => !linkOf(f).method);
  for (const [file, targets] of matchByDay(open, slots.filter(s => s.free > 0), f => linkOf(f).day)) {
    const link = linkOf(file);
    Object.assign(link, { place: 'chat', method: 'day', certainty: 'probable', targets });
    link.time = messageTimes(file)[0] ?? link.time;
  }

  matchMemories(files.filter(f => f.kind === 'memory' && f.role === 'main'), input.memories, linkOf);
  matchLayers(files, linkOf, viaId);

  // Stap 4: rest, met suggesties.
  suggest(files.filter(f => linkOf(f).place === 'unlinked'), linkOf, slots, conversations);
  return { links: [...links.values()], checks, problems };
}

function emptyLink(file: FileRecord): FileLink {
  const helper = file.role === 'thumbnail' || file.role === 'metadata';
  return {
    file: file.id, place: helper ? 'helper' : file.kind === 'memory' ? 'memory' : 'unlinked',
    method: null, certainty: null, targets: [], suggestions: [], layer: null, time: null, day: null, location: null,
  };
}

function findSlots(conversations: Conversation[]): Slot[] {
  const slots: Slot[] = [];
  for (const { id, messages } of conversations) {
    for (const [message, { kind, me, time, mediaIds }] of messages.entries()) {
      if (kind in ACCEPTS) slots.push({ conversation: id, message, kind, me, time, mediaIds, free: Math.max(1, mediaIds.length) });
    }
  }
  return slots;
}

/**
 * Een exacte vergelijking gaat altijd voor. Alleen wat dan overblijft, vergelijken we zonder
 * verschillen in schrijfwijze, en alleen als er aan beide kanten precies één kandidaat is.
 */
function linkById(files: FileRecord[], conversations: Conversation[]): Map<number, Target[]> {
  const wanted = new Map<string, Target[]>();
  for (const { id, messages } of conversations) {
    for (const [message, { mediaIds }] of messages.entries()) {
      for (const mediaId of new Set(mediaIds)) {
        const list = wanted.get(mediaId);
        if (list) list.push({ conversation: id, message });
        else wanted.set(mediaId, [{ conversation: id, message }]);
      }
    }
  }
  const found = new Map<number, Target[]>();
  const used = new Set<string>();
  for (const { id, mediaId } of files) {
    const targets = mediaId ? wanted.get(mediaId) : undefined;
    if (targets) { found.set(id, targets); used.add(mediaId!); }
  }
  const looseIds = groupBy([...wanted.keys()].filter(id => !used.has(id)), plainId);
  const looseFiles = groupBy(files.filter(f => !found.has(f.id) && f.mediaId), f => plainId(f.mediaId!));
  for (const [plain, [file, ...more]] of looseFiles) {
    const ids = looseIds.get(plain);
    if (plain.length >= 16 && !more.length && ids?.length === 1) found.set(file!.id, wanted.get(ids[0]!)!);
  }
  return found;
}

/** Haalt weg wat een bestandssysteem of URL aan een ID kan veranderen. */
const plainId = (id: string) => id.replace(/^b~/, '').replaceAll('+', '-').replace(/[/:]/g, '_').replace(/(=|%3D)+$/i, '');

/**
 * Bij uitpakken kan een zip-tijd als lokale tijd gelezen zijn, of helemaal vervangen.
 * Leidt per zomer- en wintertijd de verschuiving af uit bestanden die al zeker gekoppeld zijn.
 */
function folderShift(samples: { mtime: number; times: number[] }[], zoneOffset: (time: number) => number) {
  const shifts = new Map<number, number>();
  for (const [offset, group] of groupBy(samples.filter(s => s.times.length), s => zoneOffset(s.mtime))) {
    const votes = groupBy(group.flatMap(({ mtime, times }) => {
      // Alleen hele kwartieren komen als tijdzone voor; de rest is geen verschuiving maar een andere tijd.
      const steps = times.map(time => Math.round((time - mtime) / (HOUR / 4)) * (HOUR / 4))
        .filter((step, i) => Math.abs(step) <= 14 * HOUR && inWindow(mtime + step, times[i]!));
      return [...new Set(steps)];
    }), step => step);
    const best = [...votes].sort((a, b) => b[1].length - a[1].length)[0];
    if (best && best[1].length >= 3 && best[1].length >= group.length * 0.8) shifts.set(offset, best[0]);
  }
  const known = [...shifts];
  // Een verschuiving van nul bij een zone die zelf nul is (Londen in de winter), zegt niets over de zomer.
  const telling = known.some(([offset]) => offset !== 0);
  const local = telling && known.every(([offset, step]) => step === offset);
  const none = telling && known.every(([, step]) => step === 0);
  return (mtime: number): number | null => {
    const offset = zoneOffset(mtime);
    return shifts.get(offset) ?? (local ? offset : none ? 0 : null);
  };
}

function inWindow(file: number, message: number): boolean {
  const difference = wholeSecond(file) - wholeSecond(message);
  return difference >= -BEFORE && difference <= AFTER;
}

/** Eén verzending. Een snap naar drie personen is één verzending met drie plekken. */
interface Event { time: number; kind: MessageKind; me: boolean; slots: Slot[]; free: number; conversations: string }

function findEvents(slots: Slot[]): Event[] {
  const events: Event[] = [];
  const dated = slots.filter(s => s.time !== null).sort((a, b) => a.time! - b.time!);
  for (const slot of dated) {
    let event: Event | undefined;
    for (let i = events.length - 1; slot.me && i >= 0 && slot.time! - events[i]!.slots[0]!.time! <= SECOND; i--) {
      const other = events[i]!;
      if (other.me && other.kind === slot.kind && !other.slots.some(s => s.conversation === slot.conversation)) event = other;
    }
    if (event) event.slots.push(slot);
    else events.push({ time: wholeSecond(slot.time!), kind: slot.kind, me: slot.me, slots: [slot], free: 0, conversations: '' });
  }
  for (const event of events) {
    event.free = Math.min(...event.slots.map(s => s.free));
    event.conversations = JSON.stringify(event.slots.map(s => s.conversation).sort());
  }
  return events;
}

/**
 * Koppelt bestanden aan verzendingen binnen het tijdvenster, dichtstbij eerst.
 * `sure` is onwaar als er ook een ander gesprek in aanmerking kwam. Liggen twee
 * gesprekken precies even dichtbij, dan koppelt deze stap niets.
 */
function matchByTime(files: FileRecord[], slots: Slot[], timeOf: (file: FileRecord) => number | null) {
  const events = findEvents(slots);
  const pairs: { file: number; event: Event; distance: number }[] = [];
  for (const file of files) {
    const raw = timeOf(file);
    if (raw === null) continue;
    const time = wholeSecond(raw);
    for (let i = firstFrom(events, time - AFTER); i < events.length && events[i]!.time <= time + BEFORE; i++) {
      const event = events[i]!;
      if (accepts(event.slots[0]!, file.type)) pairs.push({ file: file.id, event, distance: Math.abs(time - event.time) });
    }
  }
  const perFile = groupBy(pairs, p => p.file);
  const result = new Map<number, { event: Event; sure: boolean }>();
  const undecided = new Set<number>();
  const contested = new Set<Event>();
  pairs.sort((a, b) => a.distance - b.distance || a.file - b.file);
  for (const { file, event, distance } of pairs) {
    if (result.has(file) || undecided.has(file) || !event.free) continue;
    const rivals = perFile.get(file)!.filter(p => p.event.free && p.event.conversations !== event.conversations);
    const ties = rivals.filter(p => p.distance === distance);
    if (ties.length) {
      undecided.add(file);
      for (const e of [event, ...ties.map(t => t.event)]) contested.add(e);
      continue;
    }
    event.free--;
    result.set(file, { event, sure: !rivals.length && !contested.has(event) });
  }
  return result;
}

function firstFrom(events: Event[], time: number): number {
  let low = 0;
  let high = events.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (events[middle]!.time < time) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** Doet stap 2 over voor bestanden waarvan stap 1 het antwoord al gaf. */
function checkTimes(known: FileRecord[], slots: Slot[], linkOf: (f: FileRecord) => FileLink, timeOf: (f: FileRecord) => number | null): TimeCheck[] {
  const usable = known.filter(f => f.type !== 'unknown');
  const guesses = matchByTime(usable, slots, timeOf);
  return [...groupBy(usable, f => f.mtimeSource)].map(([source, group]: [TimeSource, FileRecord[]]) => {
    const same = group.filter(file => {
      const right = new Set(linkOf(file).targets.map(t => t.conversation));
      return guesses.get(file.id)?.event.slots.every(s => right.has(s.conversation)) ?? false;
    }).length;
    return { source, same, total: group.length, reliable: group.length >= MIN_CHECKS && same / group.length >= MIN_AGREEMENT };
  });
}

/**
 * Koppelt als op die dag precies één gesprek dit type mist. Zijn er meer bestanden dan
 * lege plekken, dan hoort er minstens één ergens anders en koppelen we niets.
 */
function matchByDay(files: FileRecord[], slots: Slot[], dayFor: (file: FileRecord) => string | null) {
  const result = new Map<FileRecord, Target[]>();
  const slotsByDay = groupBy(slots.filter(s => s.time !== null), s => dayOf(s.time!));
  for (const [day, group] of groupBy(files, dayFor)) {
    const available = day ? slotsByDay.get(day) : undefined;
    if (!available) continue;
    const chosen: { file: FileRecord; conversation: string }[] = [];
    for (const file of group) {
      const options = new Set(available.filter(s => accepts(s, file.type)).map(s => s.conversation));
      const possible = available.some(s => accepts(s, file.type) && !contradicts(s, file));
      if (options.size === 1 && possible) chosen.push({ file, conversation: [...options][0]! });
    }
    for (const [conversation, wanted] of groupBy(chosen, c => c.conversation)) {
      const room = (types: MediaType[]) => available
        .filter(s => s.conversation === conversation && types.some(t => accepts(s, t)))
        .reduce((n, s) => n + s.free, 0);
      const types = groupBy(wanted, w => w.file.type);
      const visual = (types.get('image')?.length ?? 0) + (types.get('video')?.length ?? 0);
      const fits = [...types].every(([type, list]) => list.length <= room([type])) && visual <= room(['image', 'video']);
      if (!fits) continue;
      for (const { file } of wanted) {
        const places = available.filter(s => s.conversation === conversation && accepts(s, file.type) && !contradicts(s, file));
        const only = types.get(file.type)!.length === 1 && places.length === 1 && places[0]!.free === 1;
        result.set(file, [{ conversation, message: only ? places[0]!.message : null }]);
      }
    }
  }
  return result;
}

/** Geeft Memories hun tijdstip en plaats uit de JSON, als dat maar op één manier kan. */
function matchMemories(files: FileRecord[], memories: MemoryItem[], linkOf: (f: FileRecord) => FileLink) {
  const items = new Set(memories.filter(m => m.time !== null));
  const pair = (fileKey: (f: FileRecord) => string | null, itemKey: (m: MemoryItem) => string) => {
    const open = groupBy(files.filter(f => !taken.has(f)), fileKey);
    const byKey = groupBy([...items], itemKey);
    for (const [key, group] of open) {
      const options = key === null ? undefined : byKey.get(key);
      if (group.length !== 1 || options?.length !== 1) continue;
      const [file, item] = [group[0]!, options[0]!];
      Object.assign(linkOf(file), { time: item.time, day: dayOf(item.time!), location: item.location });
      taken.add(file);
      items.delete(item);
    }
  };
  const taken = new Set<FileRecord>();
  // Zip-tijden zijn op 2 seconden nauwkeurig. De dag in de naam moet ook kloppen.
  const tick = (time: number) => Math.floor(time / (2 * SECOND));
  pair(f => f.mtime !== null && dayOf(f.mtime) === f.day ? `${f.type} ${tick(f.mtime)}` : null, m => `${m.type} ${tick(m.time!)}`);
  pair(f => f.day && `${f.type} ${f.day}`, m => `${m.type} ${dayOf(m.time!)}`);
}

/** Zoekt bij elke laag het bestand waar ze op hoort, alleen als dat maar op één manier kan. */
function matchLayers(files: FileRecord[], linkOf: (f: FileRecord) => FileLink, viaId: Map<number, Target[]>) {
  const attach = (certainty: Certainty, keyOf: (file: FileRecord) => string | null) => {
    const free = files.filter(f => f.role === 'overlay' ? linkOf(f).place !== 'layer'
      : f.role === 'main' && (f.type === 'image' || f.type === 'video') && !linkOf(f).layer);
    for (const [key, group] of groupBy(free, keyOf)) {
      const layers = group.filter(f => f.role === 'overlay');
      const mains = group.filter(f => f.role === 'main');
      if (key === null || layers.length !== 1 || mains.length !== 1) continue;
      const [layer, main] = [layers[0]!, mains[0]!];
      linkOf(main).layer = { file: layer.id, certainty };
      Object.assign(linkOf(layer), { place: 'layer', time: linkOf(main).time, day: linkOf(main).day });
    }
  };
  attach('certain', f => f.mediaId && `${f.kind} ${f.mediaId.replace(/^(media|overlay)~/i, '')}`);
  attach('certain', f => {
    const targets = viaId.get(f.id);
    return targets ? JSON.stringify(targets) : null;
  });
  // In echte exports heeft een laag meestal een andere uuid dan haar foto of video, maar wel dezelfde
  // wijzigingstijd. We vergelijken die alleen met elkaar, dus een verschoven klok maakt niet uit.
  // Een tijd die ver van de dag in de naam ligt, is het moment van uitpakken en telt niet.
  attach('almost', f => {
    const day = validDay(f.day);
    if (f.kind !== 'chat' || f.mtime === null || !day) return null;
    const own = Math.abs(f.mtime - (Date.parse(day) + DAY / 2)) <= DAY / 2 + 14 * HOUR;
    return own ? `${f.mtimeSource} ${day} ${Math.floor(f.mtime / (2 * SECOND))}` : null;
  });
}

function suggest(files: FileRecord[], linkOf: (f: FileRecord) => FileLink, slots: Slot[], conversations: Conversation[]) {
  const days = new Set(files.map(f => linkOf(f).day).filter(d => d !== null));
  if (!days.size) return;
  const numbers = new Map([...days].map(day => [Date.parse(day) / DAY, day]));
  const active = new Map<string, Set<string>>([...days].map(day => [day, new Set()]));
  for (const { id, messages } of conversations) {
    for (const { time } of messages) {
      const day = time === null ? undefined : numbers.get(Math.floor(time / DAY));
      if (day) active.get(day)!.add(id);
    }
  }
  const missing = groupBy(slots.filter(s => s.free > 0 && s.time !== null && numbers.has(Math.floor(s.time / DAY))), s => dayOf(s.time!));
  for (const file of files) {
    const link = linkOf(file);
    if (!link.day) continue;
    const likely = (missing.get(link.day) ?? []).filter(s => file.type === 'unknown' || accepts(s, file.type)).map(s => s.conversation);
    link.suggestions = [...new Set([...likely, ...active.get(link.day)!])];
  }
}

function groupBy<T, K>(items: Iterable<T>, keyOf: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

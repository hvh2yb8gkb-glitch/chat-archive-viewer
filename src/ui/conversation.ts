import { groupColors, type Names } from '../core/people.ts';
import { buildTimeline, chunk, daysIn, localDay, visualMedia, type Block, type Entry, type Media } from '../core/timeline.ts';
import type { Conversation } from '../core/types.ts';
import { t } from '../i18n.ts';
import { el } from './dom.ts';
import { dayTitle, time } from './format.ts';
import type { MediaStore } from './store.ts';
import { Lazy, mediaLabel, mediaTile, voicePlayer } from './tile.ts';

const CHUNK_SIZE = 50;
/** Zo ver buiten beeld laden we bij, en zo ver weg mag een stuk weer uit de pagina. */
const NEAR = 1500;
const FAR = 5000;
export const GROUP_COLORS = 8;

export interface ConversationOptions {
  conversation: Conversation;
  media: Map<number | null, Media[]> | undefined;
  names: Names;
  store: MediaStore;
  hideSnaps: boolean;
  openMedia(items: Media[], index: number): void;
  /** Haalt een bestand uit dit gesprek. */
  unlink(media: Media): void;
}

/** Alleen wat niet zeker is of zelf gekoppeld werd, kan weer los. */
export const canUnlink = ({ link: { method } }: Media): boolean => method === 'time' || method === 'day' || method === 'manual';

/**
 * Toont een gesprek. Alleen de stukken rond het beeld staan in de pagina; bij het scrollen
 * komen er stukken bij en gaan verre stukken weg, zonder dat het beeld verspringt.
 */
export class ConversationView {
  readonly node: HTMLElement;
  /** De dagen in dit gesprek, met het aantal berichten. */
  readonly days: Map<string, number>;
  readonly #options: ConversationOptions;
  readonly #lazy: Lazy;
  readonly #chunks: Block[][];
  readonly #colors: Map<string, number>;
  readonly #visual: ReturnType<typeof visualMedia>;
  readonly #nodes = new Map<number, HTMLElement>();
  /** Eerste en laatste stuk in de pagina. Leeg als last < first. */
  #first = 0;
  #last = -1;
  #frame = 0;

  constructor(options: ConversationOptions) {
    this.#options = options;
    const blocks = buildTimeline(options.conversation, options.media, options.hideSnaps);
    this.#chunks = chunk(blocks, CHUNK_SIZE);
    this.#visual = visualMedia(blocks);
    this.days = daysIn(blocks);
    this.#colors = options.conversation.isGroup ? groupColors(options.conversation, GROUP_COLORS) : new Map();
    this.node = el('div', { className: 'messages', tabIndex: 0 });
    this.#lazy = new Lazy(this.node);
    this.node.addEventListener('scroll', () => this.#schedule(), { passive: true });
    if (!blocks.length) this.node.append(el('p', { className: 'empty' }, t.empty));
  }

  /** Aanroepen nadat `node` in de pagina staat. */
  openAtEnd(): void {
    this.#show(this.#chunks.length - 1);
    this.node.scrollTop = this.node.scrollHeight;
    this.#fill();
    this.node.scrollTop = this.node.scrollHeight;
  }

  /** Springt naar een bericht (of media zonder bericht) en markeert het. */
  reveal(target: { message: number } | { file: number }, focus = true): boolean {
    const matches = (entry: Entry) => 'message' in target ? entry.message === target.message
      : entry.media.some(m => m.file.id === target.file);
    const at = this.#chunks.findIndex(blocks => blocks.some(b => b.type === 'group' && b.entries.some(matches)));
    if (at < 0) return false;
    if (at < this.#first || at > this.#last) this.#show(at);
    const row = this.node.querySelector<HTMLElement>('message' in target
      ? `[data-message="${target.message}"]` : `[data-row]:has([data-file="${target.file}"])`);
    if (!row) return false;
    this.#place(row, 'center');
    for (const old of this.node.querySelectorAll('.found')) old.classList.remove('found');
    row.classList.add('found');
    if (focus) {
      row.tabIndex = -1;
      row.focus({ preventScroll: true });
    }
    return true;
  }

  /** Zet het begin van een dag bovenaan in beeld. */
  revealDay(day: string): boolean {
    const at = this.#chunks.findIndex(blocks => blocks.some(b => b.type === 'day' && b.day === day));
    if (at < 0) return false;
    if (at < this.#first || at > this.#last) this.#show(at);
    const title = this.node.querySelector<HTMLElement>(`[data-day="${day}"]`)!;
    this.#place(title, 12);
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
    return true;
  }

  /** Het bovenste bericht in beeld en hoe ver het van de bovenrand staat. */
  position(): { message: number; offset: number } | null {
    const { top } = this.node.getBoundingClientRect();
    const row = [...this.node.querySelectorAll<HTMLElement>('[data-message]')].find(r => r.getBoundingClientRect().bottom > top);
    return row ? { message: Number(row.dataset['message']), offset: row.getBoundingClientRect().top - top } : null;
  }

  /** Zet een eerdere plaats terug, ook als het gesprek intussen opnieuw opgebouwd is. */
  restore({ message, offset }: { message: number; offset: number }): void {
    const at = this.#chunks.findIndex(blocks => blocks.some(b => b.type === 'group' && b.entries.some(e => e.message === message)));
    if (at < 0) return;
    if (at < this.#first || at > this.#last) this.#show(at);
    this.#place(this.node.querySelector<HTMLElement>(`[data-message="${message}"]`)!, offset);
  }

  /** De dag die nu bovenaan in beeld staat. */
  currentDay(): string | null {
    const top = this.position();
    const time = top && this.#options.conversation.messages[top.message]!.time;
    return time == null ? null : localDay(time);
  }

  /** Zet iets op deze afstand van de bovenrand, of in het midden. */
  #place(target: HTMLElement, where: number | 'center'): void {
    const scroll = () => {
      const box = target.getBoundingClientRect();
      const view = this.node.getBoundingClientRect();
      this.node.scrollTop += box.top - view.top - (where !== 'center' ? where : Math.max(0, (view.height - box.height) / 2));
    };
    scroll();
    this.#fill();
    // Nu er ook onder genoeg staat, kan het precies.
    scroll();
  }

  close(): void {
    cancelAnimationFrame(this.#frame);
    this.#lazy.drop(this.node);
    this.#lazy.close();
  }

  #schedule(): void {
    if (!this.#frame) this.#frame = requestAnimationFrame(() => { this.#frame = 0; this.#fill(); });
  }

  /** Begint opnieuw met alleen dit stuk in de pagina. */
  #show(at: number): void {
    if (at < 0) return;
    for (let i = this.#first; i <= this.#last; i++) this.#remove(i);
    this.#first = this.#last = at;
    this.node.replaceChildren(this.#render(at));
  }

  #fill(): void {
    const { node } = this;
    if (this.#last < this.#first) return;
    // Hooguit een paar stukken per beeldje, zodat scrollen soepel blijft.
    for (let i = 0; i < 4 && this.#first > 0 && node.scrollTop < NEAR; i++) {
      this.#keepPosition(() => node.prepend(this.#render(--this.#first)));
    }
    const below = () => node.scrollHeight - node.scrollTop - node.clientHeight;
    for (let i = 0; i < 4 && this.#last < this.#chunks.length - 1 && below() < NEAR; i++) node.append(this.#render(++this.#last));

    const view = node.getBoundingClientRect();
    while (this.#first < this.#last && view.top - this.#nodes.get(this.#first)!.getBoundingClientRect().bottom > FAR) {
      this.#keepPosition(() => this.#remove(this.#first++));
    }
    while (this.#first < this.#last && this.#nodes.get(this.#last)!.getBoundingClientRect().top - view.bottom > FAR) this.#remove(this.#last--);
    if ((this.#first > 0 && node.scrollTop < NEAR) || (this.#last < this.#chunks.length - 1 && below() < NEAR)) this.#schedule();
  }

  /** Verandert iets boven het beeld en houdt wat je ziet op dezelfde plek. */
  #keepPosition(change: () => void): void {
    const { node } = this;
    const fromBottom = node.scrollHeight - node.scrollTop;
    change();
    node.scrollTop = node.scrollHeight - fromBottom;
  }

  #remove(at: number): void {
    const chunkNode = this.#nodes.get(at);
    if (!chunkNode) return;
    this.#lazy.drop(chunkNode);
    chunkNode.remove();
    this.#nodes.delete(at);
  }

  #render(at: number): HTMLElement {
    const node = el('div', { className: 'chunk' }, ...this.#chunks[at]!.map(block =>
      block.type === 'day' ? el('h3', { className: 'day', data: { day: block.day } }, dayTitle(block.day)) : this.#group(block)));
    this.#nodes.set(at, node);
    return node;
  }

  #group({ from, me, entries }: Extract<Block, { type: 'group' }>): HTMLElement {
    const color = from === null ? 'unknown' : me ? 'me' : String(this.#colors.get(from) ?? 0);
    const body = el('div', { className: 'lines' });
    let shown = -Infinity;
    for (const entry of entries) {
      const at = timeOf(entry);
      // Het tijdstip staat bij het eerste bericht en telkens als er tien minuten voorbij zijn.
      const stamp = at !== null && at - shown >= 600_000;
      if (stamp) shown = at;
      body.append(this.#row(entry, stamp));
    }
    return el('section', { className: 'group', data: { color } },
      el('h4', {}, from === null ? entries.every(e => timeOf(e) !== null) ? t.unknownFrom : t.unknownSender : me ? t.me : this.#options.names.person(from)), body);
  }

  #row(entry: Entry, stamp: boolean): HTMLElement {
    const { message, content } = entry;
    const row = el('div', { className: 'row', data: { row: '', ...message !== null && { message: String(message) } } });
    const body = el('div', { className: 'body' });
    if (content?.text) body.append(el('p', {}, content.text));

    const visual = entry.media.filter(m => m.file.type !== 'audio');
    if (visual.length) body.append(el('div', { className: 'tiles' }, ...visual.map(m => this.#tile(m))));
    for (const m of entry.media) if (m.file.type === 'audio') {
      body.append(voicePlayer(m, this.#options.store, this.#lazy));
      if (canUnlink(m)) body.append(el('button', { className: 'textlink', type: 'button', onclick: () => this.#options.unlink(m) }, t.link.unlink));
    }

    const note = content && describe(entry);
    if (note) body.append(el('p', { className: 'note' }, note));
    row.append(body);
    const at = timeOf(entry);
    if (at !== null) {
      row.title = time(at);
      if (stamp) row.append(el('time', { className: 'time', dateTime: new Date(at).toISOString() }, time(at)));
    } else if (content) row.append(el('span', { className: 'time' }, t.undated));
    return row;
  }

  #tile(media: Media): HTMLElement {
    return mediaTile(media, this.#options.store, this.#lazy, mediaLabel(media), () => {
      const items = this.#visual.map(v => v.media);
      this.#options.openMedia(items, items.findIndex(m => m.file.id === media.file.id));
    });
  }
}

const timeOf = ({ content, media }: Entry): number | null => content ? content.time : media[0]!.link.time;

/** Een kleine regel voor alles wat geen tekst of getoond bestand is. */
export function describe({ content, media }: Entry): string | null {
  const { kind, me, rawType, text, mediaIds } = content!;
  switch (kind) {
    case 'snap-image':
    case 'snap-video': return media.length ? null : me ? t.snapSent : t.snapReceived;
    case 'media':
    case 'voice': {
      if (!media.length) return kind === 'voice' ? t.missingVoice : t.missingMedia;
      // Een laag hoort bij haar foto en telt dus mee als gevonden.
      const found = media.length + media.filter(m => m.link.layer).length;
      return mediaIds.length > found ? t.missingMore(mediaIds.length - found) : null;
    }
    case 'sticker': return text ? null : t.sticker;
    case 'share': return text ? null : t.share;
    default: return text ? null : t.otherMessage(kind === 'text' ? '' : rawType);
  }
}

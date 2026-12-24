import { hash, type Names } from '../core/people.ts';
import { fold, searchMessages, searchWords, snippet, type Hit } from '../core/search.ts';
import { lastTime, type MediaIndex } from '../core/timeline.ts';
import type { Conversation } from '../core/types.ts';
import { t } from '../i18n.ts';
import { describe } from './conversation.ts';
import { el, icon } from './dom.ts';
import { debounce } from './findbar.ts';
import { fullDate, listDate, number } from './format.ts';

const AVATARS = 8;

export function avatar(conversation: Conversation, name: string): HTMLElement {
  const first = [...new Intl.Segmenter().segment(name.trim())][0]?.segment ?? '?';
  return el('span', { className: 'avatar', aria: { hidden: 'true' }, data: { color: String(hash(conversation.id) % AVATARS) } }, first.toUpperCase());
}

function preview(conversation: Conversation, media: MediaIndex, names: Names): string {
  const at = conversation.messages.length - 1;
  const content = conversation.messages[at];
  if (!content) return t.empty;
  const items = media.get(conversation.id)?.get(at) ?? [];
  const type = items[0]?.file.type;
  const text = content.text || describe({ message: at, content, media: items })
    || (type === 'audio' ? t.voice : type === 'video' ? t.video : t.photo);
  return conversation.isGroup && !content.me ? `${names.person(content.from)}: ${text}` : text;
}

/** Zoveel zoekresultaten tonen we per keer. */
const PAGE = 50;

export class ChatList {
  readonly node: HTMLElement;
  #rows: { button: HTMLButtonElement; name: string; id: string }[] = [];
  #conversations: Conversation[] = [];
  readonly #names: Names;
  readonly #openHit: (hit: Hit, from: HTMLElement) => void;
  readonly #results = el('div', { className: 'results' });
  readonly #status = el('p', { className: 'none', aria: { role: 'status' } });
  readonly #heading = el('h2', { hidden: true }, t.search.names);
  readonly #count = el('span');
  readonly #input = el('input', { type: 'search', placeholder: t.search.all, aria: { label: t.search.all } });
  readonly #open: (c: Conversation, from: HTMLElement) => void;
  #running: AbortController | null = null;

  constructor(
    conversations: Conversation[], media: MediaIndex, names: Names,
    open: (c: Conversation, from: HTMLElement) => void, openHit: (hit: Hit, from: HTMLElement) => void, footer: HTMLElement,
  ) {
    this.#names = names;
    this.#open = open;
    this.#openHit = openHit;
    const messages = debounce(() => void this.#searchMessages(this.#input.value));
    this.#input.addEventListener('input', () => {
      this.#filter(this.#input.value);
      messages();
    });
    this.#status.hidden = true;
    this.node = el('aside', { className: 'sidebar' },
      el('div', { className: 'top' }, el('h1', {}, t.chats), this.#count),
      el('label', { className: 'search' }, icon('search'), this.#input),
      el('nav', { aria: { label: t.chats } }, this.#heading, this.#status, this.#results),
      footer);
    this.update(conversations, media);
  }

  /** Bouwt de lijst opnieuw op na een nieuwe naam of koppeling. De zoekopdracht blijft staan. */
  update(conversations: Conversation[], media: MediaIndex): void {
    this.#conversations = conversations;
    for (const { button } of this.#rows) button.remove();
    const collator = new Intl.Collator();
    this.#rows = conversations
      .map(c => ({ c, name: this.#names.title(c), last: lastTime(c) }))
      .sort((a, b) => b.last - a.last || collator.compare(a.name, b.name))
      .map(({ c, name, last }) => {
        const button: HTMLButtonElement = el('button', { className: 'chat', type: 'button', onclick: () => this.#open(c, button) },
          avatar(c, name),
          el('span', { className: 'who' }, el('span', { className: 'name' }, name), el('span', { className: 'preview' }, preview(c, media, this.#names))),
          last > -Infinity && el('span', { className: 'when' }, listDate(last)));
        return { id: c.id, name: fold(`${name}\n${c.id}`), button };
      });
    this.#heading.after(...this.#rows.map(r => r.button));
    this.#count.textContent = t.peopleCount(number(conversations.length), conversations.length === 1);
    this.#filter(this.#input.value);
    void this.#searchMessages(this.#input.value);
  }

  /** De namen filteren we meteen; de berichten volgen even later. */
  #filter(query: string): void {
    this.#running?.abort();
    const words = searchWords(query);
    let shown = 0;
    for (const { button, name } of this.#rows) {
      button.hidden = !words.every(word => name.includes(word));
      if (!button.hidden) shown++;
    }
    this.#heading.hidden = !words.length || !shown;
    this.#results.replaceChildren();
    this.#status.hidden = !words.length;
    this.#status.textContent = t.search.busy;
  }

  async #searchMessages(query: string): Promise<void> {
    const words = searchWords(query);
    this.#running?.abort();
    if (!words.length) return;
    const { signal } = this.#running = new AbortController();
    let hits: Hit[];
    try {
      hits = await searchMessages(this.#conversations, words, signal);
      signal.throwIfAborted();
    } catch { return; }
    this.#status.textContent = hits.length ? t.search.found(number(hits.length), hits.length === 1)
      : this.#heading.hidden ? t.search.nothing : t.search.found('0', false);

    let done = 0;
    const more = el('button', { className: 'soft', type: 'button', onclick: () => add() }, t.search.more);
    const add = () => {
      const rows = hits.slice(done, done + PAGE).map(hit => this.#result(hit, words));
      more.before(...rows);
      if (done) rows[0]?.focus();
      done += rows.length;
      more.hidden = done >= hits.length;
    };
    this.#results.replaceChildren(...hits.length ? [el('h2', {}, t.search.messages)] : [], more);
    add();
  }

  #result(hit: Hit, words: string[]): HTMLButtonElement {
    const { conversation, message, time } = hit;
    const { me, from, text } = conversation.messages[message]!;
    const who = me ? t.me : conversation.isGroup ? this.#names.person(from) : '';
    const button: HTMLButtonElement = el('button', { className: 'hit', type: 'button', onclick: () => this.#openHit(hit, button) },
      el('span', { className: 'line' }, el('span', { className: 'name' }, this.#names.title(conversation)),
        el('span', { className: 'when' }, time === null ? t.undated : fullDate(time))),
      el('span', { className: 'text' }, who && `${who}: `,
        ...snippet(text, words).map(part => part.hit ? el('mark', {}, part.text) : part.text)));
    return button;
  }

  /** Geeft aan welk gesprek openstaat, en eventueel welk zoekresultaat. */
  select(id: string | null, from?: HTMLElement): void {
    for (const node of this.node.querySelectorAll('[aria-current]')) node.removeAttribute('aria-current');
    this.#rows.find(r => r.id === id)?.button.setAttribute('aria-current', 'true');
    if (from?.className === 'hit') from.setAttribute('aria-current', 'true');
  }

  focus(id: string | null): void { this.#rows.find(r => r.id === id && !r.button.hidden)?.button.focus(); }
}

import { searchMessages, searchWords, type Hit } from '../core/search.ts';
import type { Conversation } from '../core/types.ts';
import { t } from '../i18n.ts';
import { el, icon } from './dom.ts';
import { number } from './format.ts';

/** Wacht even na de laatste toets, zodat niet elke letter een zoekopdracht start. */
export function debounce(run: () => void, wait = 150): () => void {
  let timer: ReturnType<typeof setTimeout>;
  return () => { clearTimeout(timer); timer = setTimeout(run, wait); };
}

/** Zoeken binnen één gesprek: van het nieuwste resultaat stap voor stap naar oudere. */
export function findBar(conversation: Conversation, show: (message: number) => void, close: () => void): { node: HTMLElement; focus(): void; close(): void } {
  const text = t.search;
  let hits: Hit[] = [];
  let at = 0;
  let running: AbortController | null = null;
  const input = el('input', { type: 'search', placeholder: text.here, aria: { label: text.here } });
  const status = el('span', { className: 'count', aria: { role: 'status' } });
  const step = (by: number) => {
    if (at + by < 0 || at + by >= hits.length) return;
    at += by;
    draw();
    show(hits[at]!.message);
  };
  const older = el('button', { className: 'round', type: 'button', aria: { label: text.older }, onclick: () => step(1) }, icon('up'));
  const newer = el('button', { className: 'round', type: 'button', aria: { label: text.newer }, onclick: () => step(-1) }, icon('down'));
  const draw = () => {
    status.textContent = !searchWords(input.value).length ? '' : hits.length ? t.viewer.position(number(at + 1), number(hits.length)) : text.nothing;
    older.setAttribute('aria-disabled', String(at >= hits.length - 1));
    newer.setAttribute('aria-disabled', String(at === 0));
  };
  const find = async () => {
    running?.abort();
    const mine = running = new AbortController();
    try {
      const found = await searchMessages([conversation], searchWords(input.value), mine.signal);
      if (mine.signal.aborted) return;
      hits = found;
      at = 0;
      draw();
      if (hits.length) show(hits[0]!.message);
    } catch { /* er is intussen iets anders getypt */ }
  };
  input.addEventListener('input', debounce(() => void find()));
  const node = el('div', { className: 'find', aria: { role: 'search' } },
    el('label', { className: 'search' }, icon('search'), input), status, older, newer,
    el('button', { className: 'round', type: 'button', aria: { label: text.close }, onclick: close }, icon('close')));
  node.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); close(); }
    else if (event.key === 'Enter' && event.target === input) { event.preventDefault(); step(event.shiftKey ? -1 : 1); }
  });
  draw();
  return { node, focus: () => input.focus(), close: () => running?.abort() };
}

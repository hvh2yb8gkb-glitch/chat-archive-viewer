import type { Media } from '../core/timeline.ts';
import { t } from '../i18n.ts';
import { el, icon } from './dom.ts';
import { dayTitle, degrees, number, time } from './format.ts';
import { localDay } from '../core/timeline.ts';
import type { MediaStore } from './store.ts';
import { certaintyLabel } from './tile.ts';

/** Een extra knop. Een klik sluit het volledige scherm en voert ze uit. */
export interface ViewerAction { label: string; run(media: Media): void; when?(media: Media): boolean }

/** Media op volledig scherm. Een echte dialog, dus Escape en de focus regelt de browser. */
export function openViewer(items: Media[], start: number, store: MediaStore, actions: ViewerAction[] = []): void {
  const text = t.viewer;
  let at = start;
  let session = 0;
  let held: number[] = [];
  let showLayer = true;
  const before = document.activeElement;

  const stage = el('div', { className: 'stage' });
  const caption = el('div', { className: 'caption', aria: { live: 'polite' } });
  const button = (label: string, run: () => void, content: Node | string = label) =>
    el('button', { type: 'button', onclick: run, title: label, aria: { label } }, content);
  const previous = button(text.previous, () => go(-1), icon('back', 24));
  const next = button(text.next, () => go(1), icon('next', 24));
  previous.className = 'step previous';
  next.className = 'step next';
  const layer = button(text.layer, () => { showLayer = !showLayer; applyLayer(); });
  const extra = actions.map(action => ({ action, node: button(action.label, () => { dialog.close(); action.run(items[at]!); }) }));
  const save = el('a', { className: 'button' }, text.save);
  const dialog = el('dialog', { className: 'viewer', tabIndex: -1, aria: { label: text.label } },
    el('div', { className: 'bar' }, caption,
      layer, ...extra.map(e => e.node), save,
      button(text.close, () => dialog.close(), icon('close', 20))),
    el('div', { className: 'middle' }, previous, stage, next));

  const applyLayer = () => {
    layer.setAttribute('aria-pressed', String(showLayer));
    for (const node of stage.querySelectorAll<HTMLElement>('.layer')) node.hidden = !showLayer;
  };
  const release = () => {
    session++;
    // Een video die nog speelt, houdt anders het bestand vast.
    for (const video of stage.querySelectorAll('video')) { video.pause(); video.removeAttribute('src'); video.load(); }
    stage.replaceChildren();
    for (const id of held) store.release(id);
    held = [];
  };
  const go = (step: number) => {
    if (at + step < 0 || at + step >= items.length) return;
    at += step;
    void show();
  };

  async function show() {
    release();
    const mine = session;
    const media = items[at]!;
    const { file, link } = media;
    const when = link.time !== null ? `${dayTitle(localDay(link.time))}, ${time(link.time)}` : link.day ? dayTitle(link.day) : t.undated;
    const doubt = certaintyLabel(media);
    const why = link.method === 'time' || link.method === 'day' ? text.why[link.method] : '';
    caption.replaceChildren(el('strong', {}, when), el('span', {}, text.position(number(at + 1), number(items.length))),
      file.role === 'overlay' ? el('span', {}, t.looseLayer) : '',
      link.location ? el('span', {}, t.location(degrees(link.location.lat), degrees(link.location.lon))) : '',
      link.method === 'manual' ? el('span', {}, t.link.manual) : '',
      doubt ? el('span', { className: 'doubt', title: why }, `${doubt}. ${why}.`) : '');
    // aria-disabled in plaats van disabled, zodat de focus niet wegvalt.
    previous.setAttribute('aria-disabled', String(at === 0));
    next.setAttribute('aria-disabled', String(at === items.length - 1));
    layer.hidden = !link.layer;
    for (const { action, node } of extra) node.hidden = action.when ? !action.when(media) : false;
    if (!dialog.contains(document.activeElement) || (document.activeElement as HTMLElement).hidden) dialog.focus();
    save.removeAttribute('href');

    const fail = () => {
      if (mine === session) stage.replaceChildren(el('p', { className: 'problem', aria: { role: 'alert' } }, text.cannotPlay));
    };
    const get = (id: number) => { held.push(id); return store.acquire(id); };
    try {
      const url = await get(file.id);
      if (mine !== session) return;
      save.href = url;
      save.download = file.name;
      const frame = el('div', { className: 'full' });
      if (file.type === 'video') {
        const video = el('video', { controls: true, autoplay: true, playsInline: true, onerror: fail, src: url });
        frame.append(video);
      } else {
        frame.append(el('img', { alt: t.photo, onerror: fail, src: url }));
      }
      stage.append(frame);
      if (link.layer) {
        const over = await get(link.layer.file);
        if (mine !== session) return;
        frame.append(el('img', { className: 'layer', alt: '', src: over }));
        applyLayer();
      }
    } catch (error) {
      if ((error as Error).name !== 'AbortError') fail();
    }
  }

  // Op het hele document, want bij het bladeren kan het element met de focus verdwijnen.
  // In de vangfase, zodat ook een speler met focus de pijltjes niet zelf gebruikt.
  const listening = new AbortController();
  document.addEventListener('keydown', event => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    event.stopPropagation();
    go(step);
  }, { capture: true, signal: listening.signal });
  dialog.addEventListener('close', () => {
    listening.abort();
    release();
    dialog.remove();
    if (before instanceof HTMLElement && before.isConnected && document.activeElement === document.body) before.focus({ preventScroll: true });
  });
  document.body.append(dialog);
  dialog.showModal();
  dialog.focus();
  void show();
}

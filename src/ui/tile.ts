import type { Media } from '../core/timeline.ts';
import { t } from '../i18n.ts';
import { el, icon } from './dom.ts';
import type { MediaStore } from './store.ts';

/** Laadt media pas als ze bijna in beeld zijn en laat ze los als ze ver weg zijn. */
export class Lazy {
  readonly #observer: IntersectionObserver;
  readonly #targets = new WeakMap<Element, { load(): void; unload(): void; active: boolean }>();

  constructor(root: Element, margin = 800) {
    this.#observer = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        const item = this.#targets.get(target);
        if (!item || item.active === isIntersecting) continue;
        item.active = isIntersecting;
        if (isIntersecting) item.load();
        else item.unload();
      }
    }, { root, rootMargin: `${margin}px 0px` });
  }

  watch(node: Element, load: () => void, unload: () => void): void {
    this.#targets.set(node, { load, unload, active: false });
    this.#observer.observe(node);
  }

  /** Voor alles binnen een stuk dat uit de pagina verdwijnt. */
  drop(container: Element): void {
    for (const node of container.querySelectorAll('[data-lazy]')) this.forget(node);
  }

  forget(node: Element): void {
    const item = this.#targets.get(node);
    if (item?.active) item.unload();
    this.#observer.unobserve(node);
    this.#targets.delete(node);
  }

  close(): void { this.#observer.disconnect(); }
}

/** Browsers staan maar een beperkt aantal videospelers tegelijk toe (Chrome 75), dus we openen er weinig. */
const PLAYERS = 3;
/** Zo lang moet een video in de buurt blijven voor we er een beeld van maken. Bij snel scrollen is dat niet zo. */
const PATIENCE = 150;
let playing = 0;
const waiting: (() => void)[] = [];

/**
 * Maakt een stilstaand beeld van het begin van een video en sluit de speler weer.
 * Geeft null als het niet meer nodig is of te lang duurt.
 */
async function takeStill(url: string, wanted: () => boolean): Promise<HTMLCanvasElement | 'no-picture' | null> {
  await new Promise(resolve => setTimeout(resolve, PATIENCE));
  if (!wanted()) return null;
  if (playing >= PLAYERS) await new Promise<void>(resolve => waiting.push(resolve));
  else playing++;
  const video = el('video', { muted: true, playsInline: true, preload: 'auto' });
  try {
    if (!wanted()) return null;
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, 8000, null);
      const done = (result: HTMLCanvasElement | 'no-picture') => { clearTimeout(timer); resolve(result); };
      video.onerror = () => { clearTimeout(timer); reject(new Error('Video niet leesbaar')); };
      video.onloadeddata = () => {
        if (!video.videoWidth) done('no-picture');
        // Het allereerste beeld is vaak zwart.
        else video.currentTime = Math.min(0.1, video.duration / 2 || 0);
      };
      video.onseeked = async () => {
        const scale = Math.min(1, 500 / Math.max(video.videoWidth, video.videoHeight));
        const [width, height] = [Math.round(video.videoWidth * scale), Math.round(video.videoHeight * scale)];
        const canvas = el('canvas', { width, height });
        try {
          // Buiten de hoofdthread om, want een beeld rechtstreeks tekenen houdt het scrollen op.
          const picture = await createImageBitmap(video, { resizeWidth: width, resizeHeight: height });
          canvas.getContext('bitmaprenderer')!.transferFromImageBitmap(picture);
          done(canvas);
        } catch (error) { clearTimeout(timer); reject(error); }
      };
      video.src = url;
    });
  } finally {
    video.onerror = video.onloadeddata = video.onseeked = null;
    video.removeAttribute('src');
    video.load();
    // Geef de plek door aan wie wacht, of geef ze vrij.
    const next = waiting.pop();
    if (next) next();
    else playing--;
  }
}

export const mediaLabel = ({ file: { role, type } }: Media): string =>
  role === 'overlay' ? t.looseLayer : type === 'video' ? t.video : type === 'audio' ? t.voice : t.photo;

export const certaintyLabel = ({ link: { certainty } }: Media): string | null =>
  certainty === 'almost' || certainty === 'probable' ? t.places[certainty][0] : null;

/** Een foto of video in het gesprek. De maat staat vast, zodat er bij het laden niets verspringt. */
export function mediaTile(media: Media, store: MediaStore, lazy: Lazy, label: string, open: () => void): HTMLElement {
  const { file, link } = media;
  const box = el('span', { className: 'frame' });
  const doubt = certaintyLabel(media);
  const button = el('button', {
    className: 'tile', type: 'button', onclick: open,
    data: { lazy: '', file: String(file.id) },
    aria: { label: [label, doubt].filter(Boolean).join(', ') },
  }, box, doubt && el('span', { className: 'doubt' }, doubt));

  // Een nieuw nummer bij elk laden en loslaten, zodat een laat antwoord niets meer verandert.
  let session = 0;
  let held: number[] = [];
  const load = async () => {
    const mine = ++session;
    const show = async (id: number, make: (url: string) => HTMLElement) => {
      if (mine !== session) return;
      held.push(id);
      const url = await store.acquire(id);
      if (mine === session) box.append(make(url));
    };
    const fail = () => { if (mine === session) box.replaceChildren(el('span', { className: 'broken' }, t.cannotShow)); };
    const picture = (url: string) => el('img', { alt: '', decoding: 'async', src: url, onerror: fail });
    try {
      if (file.type === 'video') {
        held.push(file.id);
        const still = await takeStill(await store.acquire(file.id), () => mine === session);
        if (mine !== session) return;
        // Een mp4 zonder beeld is een spraakbericht, ook als dat vooraf niet te zien was.
        if (still === 'no-picture') {
          button.replaceWith(voicePlayer(media, store, lazy));
          lazy.forget(button);
          return;
        }
        if (still) box.append(still);
        store.release(file.id);
        held = held.filter(id => id !== file.id);
        box.append(el('span', { className: 'play' }, icon('play', 22)));
      } else {
        await show(file.id, picture);
      }
      if (link.layer) await show(link.layer.file, url => Object.assign(picture(url), { className: 'layer', onerror: null }));
    } catch (error) {
      if ((error as Error).name !== 'AbortError') fail();
    }
  };
  const unload = () => {
    session++;
    box.replaceChildren();
    for (const id of held) store.release(id);
    held = [];
  };
  lazy.watch(button, () => void load(), unload);
  return button;
}

export function voicePlayer(media: Media, store: MediaStore, lazy: Lazy): HTMLElement {
  const audio = el('audio', { controls: true, preload: 'metadata', aria: { label: t.voice } });
  const doubt = certaintyLabel(media);
  const box = el('div', { className: 'voice', data: { lazy: '', file: String(media.file.id) } },
    el('span', {}, t.voice, doubt && el('span', { className: 'doubt' }, doubt)), audio);
  let wanted = false;
  let held = false;
  const drop = () => {
    if (!held) return;
    held = false;
    audio.removeAttribute('src');
    audio.load();
    store.release(media.file.id);
  };
  // Wie luistert, mag doorscrollen: pas als het stil is, laten we het bestand los.
  audio.onpause = () => { if (!wanted) drop(); };
  lazy.watch(box, () => {
    wanted = true;
    if (held) return;
    held = true;
    store.acquire(media.file.id).then(url => { if (held) audio.src = url; }, () => {});
  }, () => {
    wanted = false;
    if (audio.paused) drop();
  });
  return box;
}

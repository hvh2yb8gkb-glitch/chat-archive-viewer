import { t } from '../i18n.ts';
import { el, icon } from './dom.ts';

export interface ScrubLabel { large: string; small?: string }
export interface ScrubTarget {
  scroller: HTMLElement;
  /** Waar het beeld nu staat, van 0 (begin) tot 1 (einde). */
  position(): number;
  go(at: number): void;
  label(at: number): ScrubLabel;
  /** Plaatsen langs de balk waar een nieuw jaar begint. */
  years(): { at: number; year: string }[];
}

const THUMB = 48;
const EDGE = 8;
/** Zo lang blijft de datum staan nadat het scrollen stopt. */
const LINGER = 1000;
const STEPS: Record<string, number> = { ArrowDown: 0.01, ArrowRight: 0.01, ArrowUp: -0.01, ArrowLeft: -0.01, PageDown: 0.1, PageUp: -0.1, Home: -1, End: 1 };

/** Een schuif aan de rechterkant, met de datum groot in beeld zolang je schuift of scrolt. */
export class Scrubber {
  readonly node: HTMLElement;
  readonly #target: ScrubTarget;
  readonly #thumb: HTMLElement;
  readonly #large = el('strong');
  readonly #small = el('span');
  readonly #bubble: HTMLElement;
  readonly #marks = el('div', { aria: { hidden: 'true' } });
  readonly #resize: ResizeObserver;
  readonly #listening = new AbortController();
  #height = 0;
  #at = 0;
  /** Afstand tussen de vinger en het midden van de knop; null als er niet gesleept wordt. */
  #grip: number | null = null;
  #wanted: number | null = null;
  #frame = 0;
  #timer = 0;

  constructor(target: ScrubTarget) {
    this.#target = target;
    this.#thumb = el('div', {
      className: 'thumb', tabIndex: 0,
      aria: { role: 'slider', label: t.scrub, orientation: 'vertical', valuemin: '0', valuemax: '100', valuenow: '0' },
    }, icon('up', 12), icon('down', 12));
    this.#bubble = el('div', { className: 'bubble', aria: { hidden: 'true' } }, this.#large, this.#small);
    this.node = el('div', { className: 'scrubber', hidden: true }, this.#marks, this.#thumb, this.#bubble);

    const { signal } = this.#listening;
    const { scroller } = target;
    this.node.addEventListener('pointerdown', event => this.#grab(event));
    this.node.addEventListener('pointermove', event => { if (this.#grip !== null) this.#drag(event); });
    for (const type of ['pointerup', 'pointercancel'] as const) this.node.addEventListener(type, () => this.#release());
    this.node.addEventListener('wheel', event => { scroller.scrollTop += event.deltaY; this.#show(); }, { passive: true });
    this.#thumb.addEventListener('keydown', event => {
      const step = STEPS[event.key];
      if (step === undefined || event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      this.#move(this.#at + step);
      this.#show();
    });
    // Springt de app zelf ergens heen, dan hoort de datum niet in beeld te komen.
    for (const type of ['wheel', 'touchmove'] as const) scroller.addEventListener(type, () => this.#show(), { passive: true, signal });
    scroller.addEventListener('keydown', event => { if (event.key in STEPS || event.key === ' ') this.#show(); }, { signal });
    scroller.addEventListener('scroll', () => {
      if (this.#visible) this.#show();
      this.#schedule();
    }, { passive: true, signal });
    this.#resize = new ResizeObserver(() => this.#measure());
    this.#resize.observe(scroller);
  }

  close(): void {
    this.#listening.abort();
    this.#resize.disconnect();
    cancelAnimationFrame(this.#frame);
    clearTimeout(this.#timer);
  }

  get #visible() { return this.node.dataset['active'] !== undefined; }
  get #travel() { return this.#height - THUMB - 2 * EDGE; }
  #pixels(at: number) { return EDGE + THUMB / 2 + at * this.#travel; }

  #measure(): void {
    const { scroller } = this.#target;
    this.#height = scroller.clientHeight;
    this.node.hidden = scroller.scrollHeight < this.#height + 40 || this.#travel < 60;
    if (this.node.hidden) return;
    this.#marks.replaceChildren();
    let last = -Infinity;
    for (const { at, year } of this.#target.years()) {
      const top = this.#pixels(at);
      // Te weinig plaats: het jaar dat hier maar een paar pixels beslaat, valt weg.
      if (top - last < 20) this.#marks.lastChild!.remove();
      last = top;
      const mark = el('span', { className: 'year' }, year);
      mark.style.top = `${top}px`;
      this.#marks.append(mark);
    }
    this.#schedule();
  }

  #grab(event: PointerEvent): void {
    if (event.button !== 0) return;
    event.preventDefault();
    this.node.setPointerCapture(event.pointerId);
    const thumb = this.#thumb.getBoundingClientRect();
    const middle = thumb.top + thumb.height / 2;
    this.#grip = Math.abs(event.clientY - middle) <= thumb.height / 2 ? event.clientY - middle : 0;
    this.#thumb.focus({ preventScroll: true });
    this.#drag(event);
  }

  #drag(event: PointerEvent): void {
    const y = event.clientY - this.#grip! - this.node.getBoundingClientRect().top;
    this.#move((y - this.#pixels(0)) / this.#travel);
    this.#show();
  }

  #release(): void {
    if (this.#grip === null) return;
    this.#grip = null;
    this.#show();
  }

  #move(at: number): void {
    this.#wanted = this.#at = Math.min(1, Math.max(0, at));
    this.#schedule();
  }

  /** Hooguit één keer per beeldje, hoe snel de muis ook beweegt. */
  #schedule(): void {
    this.#frame ||= requestAnimationFrame(() => {
      this.#frame = 0;
      if (this.#wanted !== null) this.#target.go(this.#wanted);
      // Tijdens het slepen volgt de knop de hand, niet het afgeronde bericht.
      else if (this.#grip === null) this.#at = this.#target.position();
      this.#wanted = null;
      this.#draw();
    });
  }

  #draw(): void {
    const { large, small = '' } = this.#target.label(this.#at);
    const top = this.#pixels(this.#at);
    this.#thumb.style.top = `${top}px`;
    this.#bubble.style.top = `${Math.min(this.#height - 48, Math.max(48, top))}px`;
    this.#large.textContent = large;
    this.#small.textContent = small;
    this.#thumb.setAttribute('aria-valuenow', String(Math.round(this.#at * 100)));
    this.#thumb.setAttribute('aria-valuetext', small ? `${small} ${large}` : large);
  }

  #show(): void {
    this.node.dataset['active'] = '';
    clearTimeout(this.#timer);
    if (this.#grip === null) this.#timer = window.setTimeout(() => { delete this.node.dataset['active']; }, LINGER);
  }
}

/** Het laatste element waarvan de beginwaarde niet voorbij `value` ligt. De beginwaarden lopen op. */
export function lastAt(starts: readonly number[], value: number): number {
  let low = 0;
  for (let high = starts.length - 1; low < high;) {
    const middle = Math.ceil((low + high) / 2);
    if (starts[middle]! <= value) low = middle;
    else high = middle - 1;
  }
  return low;
}

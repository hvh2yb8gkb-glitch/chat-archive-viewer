import { groupByDate, mediaDay, type Media } from '../core/timeline.ts';
import { t } from '../i18n.ts';
import { el } from './dom.ts';
import { dayTitle, largeDay, monthTitle, number } from './format.ts';
import { lastAt, Scrubber } from './scrubber.ts';
import type { MediaStore } from './store.ts';
import { Lazy, mediaLabel, mediaTile, voicePlayer } from './tile.ts';

export interface GalleryOptions {
  media: Media[];
  store: MediaStore;
  name: string;
  open(items: Media[], index: number): void;
  note?: string;
  by?: 'month' | 'day';
  /** Aanwezig als er bestanden te selecteren zijn; krijgt telkens de hele selectie. */
  onSelect?(selection: ReadonlySet<number>): void;
}

/**
 * Raster per maand of dag, nieuwste eerst. Alleen groepen in de buurt van het beeld hebben tegels;
 * de andere houden alleen hun hoogte, zodat ook tienduizenden foto's vlot scrollen.
 */
export class Gallery {
  readonly node: HTMLElement;
  /** Hoort naast `node` in de pagina. */
  readonly scrubber: Scrubber;
  readonly #options: GalleryOptions;
  readonly #groups: Lazy;
  readonly #tiles: Lazy;
  readonly #resize: ResizeObserver;
  readonly #selection = new Set<number>();
  /** Alles in de volgorde van het raster, om met Shift een reeks te kiezen. */
  readonly #order: number[];
  #lastPicked: number | null = null;
  readonly #dayButtons: (() => void)[] = [];

  constructor(options: GalleryOptions) {
    this.#options = options;
    const { media, name, note, by = 'month', onSelect } = options;
    const groups = groupByDate(media, by);
    const all = groups.flatMap(g => g.items);
    this.#order = all.map(m => m.file.id);
    const visual = all.filter(m => m.file.type !== 'audio');
    this.node = el('div', { className: 'gallery', tabIndex: 0, aria: { role: 'region', label: name } }, note && el('p', { className: 'about' }, note));
    this.#groups = new Lazy(this.node, 1500);
    this.#tiles = new Lazy(this.node, 400);

    const grids: { grid: HTMLElement; count: number }[] = [];
    for (const { date, items } of groups) {
      const grid = el('div', { className: 'grid', data: { lazy: '' } });
      grids.push({ grid, count: items.length });
      const title = date === null ? t.undated : by === 'month' ? monthTitle(date) : dayTitle(date);
      this.node.append(el('section', {},
        el('h3', {}, title, el('span', {}, number(items.length)), onSelect && this.#selectGroup(title, items.map(m => m.file.id))), grid));
      this.#groups.watch(grid, () => {
        grid.append(...items.map(item => this.#cell(item, () => options.open(visual, visual.indexOf(item)))));
      }, () => {
        this.#tiles.drop(grid);
        grid.replaceChildren();
      });
    }

    // De stijl bepaalt hoeveel tegels er naast elkaar passen; daaruit volgt de hoogte van een lege groep.
    this.#resize = new ResizeObserver(() => {
      if (!grids.length || !this.node.clientWidth) return;
      const style = getComputedStyle(grids[0]!.grid);
      const columns = style.gridTemplateColumns.split(' ').length;
      const [height, gap] = [parseFloat(style.gridAutoRows), parseFloat(style.rowGap)];
      for (const { grid, count } of grids) grid.style.minHeight = `${Math.ceil(count / columns) * (height + gap) - gap}px`;
    });
    this.#resize.observe(this.node);

    // De hoogte van elke groep staat vast, dus hier kunnen we wel in pixels rekenen.
    let starts: number[] = [];
    const sections = [...this.node.querySelectorAll<HTMLElement>('section')];
    const years = new Set(groups.map(g => g.date?.slice(0, 4)).filter(year => year !== undefined));
    if (years.size > 1) this.node.classList.add('dated');
    this.scrubber = new Scrubber({
      scroller: this.node,
      position: () => this.node.scrollTop / Math.max(1, this.node.scrollHeight - this.node.clientHeight),
      go: at => { this.node.scrollTop = at * (this.node.scrollHeight - this.node.clientHeight); },
      label: at => {
        const date = groups[lastAt(starts, at * this.node.scrollHeight)]?.date;
        return !date ? { large: t.undated } : by === 'month' ? { large: monthTitle(date) } : largeDay(date);
      },
      years: () => {
        starts = sections.map(section => section.offsetTop);
        if (years.size < 2) return [];
        return [...years].map(year => ({ year, at: starts[groups.findIndex(g => g.date?.startsWith(year))]! / this.node.scrollHeight }));
      },
    });
  }

  get selection(): number[] { return this.#order.filter(id => this.#selection.has(id)); }
  clearSelection(): void { this.#select([...this.#selection], false); }

  close(): void {
    this.scrubber.close();
    this.#resize.disconnect();
    this.#tiles.drop(this.node);
    this.#tiles.close();
    this.#groups.close();
  }

  #cell(item: Media, open: () => void): HTMLElement {
    const { store, onSelect } = this.#options;
    const { id, type } = item.file;
    const tile = type === 'audio' ? voicePlayer(item, store, this.#tiles) : mediaTile(item, store, this.#tiles, mediaLabel(item), open);
    if (!onSelect) return tile;
    const day = mediaDay(item);
    const check = el('input', {
      type: 'checkbox', checked: this.#selection.has(id), data: { pick: String(id) },
      aria: { label: t.link.select(`${mediaLabel(item)}, ${day ? dayTitle(day) : t.undated}`) },
    });
    check.addEventListener('click', event => {
      // Met Shift: alles vanaf de vorige keuze.
      const from = event.shiftKey && this.#lastPicked !== null ? this.#order.indexOf(this.#lastPicked) : -1;
      const to = this.#order.indexOf(id);
      this.#select(from < 0 ? [id] : this.#order.slice(Math.min(from, to), Math.max(from, to) + 1), check.checked);
      this.#lastPicked = id;
    });
    return el('div', { className: 'pick' }, tile, el('label', { className: 'check' }, check));
  }

  #selectGroup(title: string, ids: number[]): HTMLElement {
    const all = () => ids.every(id => this.#selection.has(id));
    const button = el('button', { className: 'textlink', type: 'button', onclick: () => this.#select(ids, !all()) });
    const draw = () => {
      button.textContent = all() ? t.link.dayOff : t.link.dayOn;
      button.setAttribute('aria-label', `${button.textContent}, ${title}`);
    };
    this.#dayButtons.push(draw);
    draw();
    return button;
  }

  #select(ids: number[], on: boolean): void {
    for (const id of ids) {
      if (on) this.#selection.add(id);
      else this.#selection.delete(id);
    }
    for (const box of this.node.querySelectorAll<HTMLInputElement>('[data-pick]')) box.checked = this.#selection.has(Number(box.dataset['pick']));
    for (const draw of this.#dayButtons) draw();
    this.#options.onSelect!(this.#selection);
  }
}

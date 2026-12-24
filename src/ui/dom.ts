type Child = Node | string | null | undefined | false;
type Props<K extends keyof HTMLElementTagNameMap> = Partial<Omit<HTMLElementTagNameMap[K], 'style' | 'dataset'>> & {
  data?: Record<string, string>;
  aria?: Record<string, string>;
};

/** Maakt een element. Tekst gaat altijd als tekst de pagina in, nooit als HTML. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props<K> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  const { data = {}, aria = {}, ...rest } = props;
  Object.assign(node, rest);
  Object.assign(node.dataset, data);
  for (const [key, value] of Object.entries(aria)) node.setAttribute(key === 'role' ? key : `aria-${key}`, value);
  for (const child of children) if (child) node.append(child);
  return node;
}

const SVG = 'http://www.w3.org/2000/svg';
const ICONS = {
  search: 'M8 13.5a5.5 5.5 0 1 1 0-11 5.5 5.5 0 0 1 0 11M12.2 12.2L16 16',
  back: 'M11 3L5 9l6 6',
  next: 'M7 3l6 6-6 6',
  up: 'M3 11l6-6 6 6',
  down: 'M3 7l6 6 6-6',
  pencil: 'M3 15l1-4 8.5-8.5 3 3L7 14z',
  close: 'M4 4l10 10M14 4L4 14',
  play: 'M6 3.5v11l9-5.5z',
};

export function icon(name: keyof typeof ICONS, size = 18): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  for (const [key, value] of Object.entries({
    viewBox: '0 0 18 18', width: size, height: size, 'aria-hidden': 'true', fill: name === 'play' ? 'currentColor' : 'none',
    stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
  })) svg.setAttribute(key, String(value));
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

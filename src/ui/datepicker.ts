import { t } from '../i18n.ts';
import { openDialog } from './dialog.ts';
import { el, icon } from './dom.ts';
import { dayTitle, monthTitle, number, weekdays } from './format.ts';

/** Kalender waarin alleen dagen met berichten te kiezen zijn, zodat je nooit op een lege dag uitkomt. */
export function pickDate(days: Map<string, number>, current: string | null, choose: (day: string) => void): void {
  const text = t.dates;
  const months = [...new Set([...days.keys()].map(day => day.slice(0, 7)))].sort();
  let at = Math.max(0, current ? months.indexOf(current.slice(0, 7)) : months.length - 1);

  const select = el('select', { aria: { label: text.month }, onchange: () => { at = Number(select.value); draw(); } });
  for (const year of new Set(months.map(m => m.slice(0, 4)))) {
    const group = el('optgroup', { label: year });
    months.forEach((month, i) => { if (month.startsWith(year)) group.append(el('option', { value: String(i) }, monthTitle(month))); });
    select.append(group);
  }
  const step = (by: number) => {
    if (at + by < 0 || at + by >= months.length) return;
    at += by;
    draw();
  };
  const previous = el('button', { className: 'round', type: 'button', aria: { label: text.previous }, onclick: () => step(-1) }, icon('back'));
  const next = el('button', { className: 'round', type: 'button', aria: { label: text.next }, onclick: () => step(1) }, icon('next'));
  const grid = el('div', { className: 'days' });
  function draw() {
    const month = months[at]!;
    select.value = String(at);
    previous.setAttribute('aria-disabled', String(at === 0));
    next.setAttribute('aria-disabled', String(at === months.length - 1));
    const [y, m] = month.split('-').map(Number) as [number, number];
    // Zondag is 0 in JavaScript; onze week begint op maandag.
    const blanks = (new Date(y, m - 1, 1).getDay() + 6) % 7;
    grid.replaceChildren(...Array.from({ length: blanks }, () => el('span')),
      ...Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => {
        const day = `${month}-${String(i + 1).padStart(2, '0')}`;
        const count = days.get(day);
        if (!count) return el('span', { className: 'none', aria: { hidden: 'true' } }, String(i + 1));
        const items = text.items(number(count), count === 1);
        return el('button', {
          type: 'button', title: items, aria: { label: `${dayTitle(day)}, ${items}`, ...day === current && { current: 'date' } },
          onclick: () => { dialog.close(); choose(day); },
        }, String(i + 1));
      }));
  }

  draw();
  const dialog = openDialog(text.open, 'dates', el('div', { className: 'months' }, previous, select, next),
    el('div', { className: 'days', aria: { hidden: 'true' } }, ...weekdays().map(day => el('span', { className: 'weekday' }, day))), grid);
  (grid.querySelector<HTMLElement>('[aria-current]') ?? select).focus();
}

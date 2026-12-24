import type { Workspace } from '../core/edits.ts';
import { summarize, type Summary } from '../core/summary.ts';
import type { ImportStep, InputFile, Progress } from '../core/types.ts';
import { fromPicker } from '../drop.ts';
import { switchLanguage, t } from '../i18n.ts';
import type { Session } from '../importer.ts';
import { LICENSES } from '../licenses.ts';
import { openDialog } from './dialog.ts';
import { el } from './dom.ts';
import { number } from './format.ts';

/** Zo heten de onderdelen op de site van Snapchat, die alleen Engels is op deze plek. */
const OPTIONS = ['Export JSON Files', 'Chat History', 'Export Chat Media', 'User Information', 'Export your Memories'];

export interface StartActions {
  load(inputs: InputFile[]): void;
  example(): void;
  cancel(): void;
  openChats(): void;
  reset(): void;
}

/** Het scherm voor je archief open is: uitleg, daarna de voortgang en dan de samenvatting. */
export function startScreen(actions: StartActions) {
  const picker = (label: string, className: string, props: Partial<HTMLInputElement>) => {
    const input = el('input', { type: 'file', multiple: true, ...props });
    // Leegmaken vóór het kiezen, zodat dezelfde bestanden nog eens gekozen kunnen worden.
    input.addEventListener('click', () => { input.value = ''; });
    input.addEventListener('change', () => actions.load(fromPicker(input.files ?? [])));
    return el('label', { className: `file ${className}` }, label, input);
  };

  const heading = el('h1', { tabIndex: -1 }, t.title);
  const status = el('p', { id: 'status', aria: { role: 'status' } });
  const dropzone = el('div', { className: 'dropzone' },
    el('p', { className: 'lead' }, t.dropHere), el('p', {}, t.dropMore),
    el('div', { className: 'row-actions' }, picker(t.chooseZips, 'primary', { accept: '.zip', id: 'zips' }),
      picker(t.chooseFolder, 'soft', { webkitdirectory: true, id: 'folder' })));
  const link = el('a', { href: 'https://accounts.snapchat.com', target: '_blank', rel: 'noopener noreferrer' }, 'accounts.snapchat.com');
  const intro = el('div', { className: 'intro' },
    el('p', { className: 'tagline' }, t.tagline), dropzone, el('p', { className: 'privacy' }, t.privacy),
    el('div', { className: 'try' }, el('p', {}, t.exampleHint),
      el('button', { className: 'soft', type: 'button', onclick: actions.example }, t.tryExample)),
    el('section', { className: 'how' }, el('h2', {}, t.howTo.title),
      el('ol', {}, el('li', {}, t.howTo.login[0], link, t.howTo.login[1]),
        el('li', {}, t.howTo.turnOn, el('ul', {}, ...OPTIONS.map(option => el('li', { lang: 'en' }, option)))),
        el('li', {}, t.howTo.period), el('li', {}, t.howTo.submit), el('li', {}, t.howTo.download))));

  const steps = new Map((Object.keys(t.steps) as ImportStep[]).map(step => {
    const bar = el('progress', { max: 1, value: 0, aria: { label: t.steps[step] } });
    const count = el('span', { className: 'count' });
    return [step, { bar, count, node: el('li', {}, el('span', {}, t.steps[step]), count, bar) }];
  }));
  const busy = el('div', { className: 'busy', hidden: true }, el('ol', { className: 'steps' }, ...[...steps.values()].map(s => s.node)),
    el('button', { className: 'soft cancel', type: 'button', onclick: actions.cancel }, t.cancel));
  const result = el('div', { id: 'result', hidden: true });

  const node = el('main', { className: 'start' }, heading, status, intro, busy, result,
    el('footer', {}, el('button', { className: 'textlink', type: 'button', onclick: openAbout }, t.about.button),
      el('button', { className: 'textlink language', type: 'button', lang: t.switchTo === 'English' ? 'en' : 'nl', onclick: switchLanguage }, t.switchTo)));

  const show = (part: HTMLElement, title: string, message = '') => {
    for (const each of [intro, busy, result]) each.hidden = each !== part;
    node.querySelector<HTMLElement>('.language')!.hidden = part !== intro;
    heading.textContent = title;
    status.textContent = message;
    scrollTo(0, 0);
    if (node.isConnected) heading.focus({ preventScroll: true });
  };

  let current: ImportStep | null = null;
  return {
    node,
    dragging(on: boolean) { dropzone.classList.toggle('dragging', on); },
    showIntro(message = '') { show(intro, t.title, message); },
    showProgress() {
      current = null;
      for (const { bar, count, node } of steps.values()) {
        bar.value = 0;
        count.textContent = '';
        delete node.dataset['state'];
      }
      show(busy, t.importing);
    },
    progress({ step, done, total }: Progress) {
      if (step !== current) {
        // Alleen elke nieuwe stap wordt voorgelezen, niet elk getal.
        status.textContent = t.steps[current = step];
        let before = true;
        for (const [name, { bar, node }] of steps) {
          if (name === step) before = false;
          if (before) bar.value = 1;
          node.dataset['state'] = before ? 'done' : name === step ? 'now' : 'later';
        }
      }
      const { bar, count } = steps.get(step)!;
      bar.value = total ? done / total : 1;
      count.textContent = total > 1 ? `${number(done)} / ${number(total)}` : '';
    },
    showSummary(session: Session, work: Workspace) {
      result.dataset['mode'] = session.mode;
      result.replaceChildren(...summary(session, work, actions));
      show(result, t.ready);
    },
  };
}

function openAbout() {
  openDialog(t.about.title, 'about', el('p', {}, t.about.independent), el('p', {}, t.privacy), el('p', {}, t.about.licenses),
    ...Object.entries(LICENSES).map(([name, text]) => el('details', {}, el('summary', {}, name), el('pre', { lang: 'en', tabIndex: 0 }, text))));
}

function* summary({ archive }: Session, { links, conversations }: Workspace, actions: StartActions): Generator<HTMLElement> {
  const { report } = archive;
  const counts = summarize({ files: archive.files, links, conversations });

  const totals = el('ul', { className: 'totals' });
  for (const [key, [one, many]] of Object.entries(t.summary) as [keyof typeof t.summary, [string, string]][]) {
    totals.append(el('li', {}, el('strong', { data: { count: key } }, number(counts[key])), ` ${counts[key] === 1 ? one : many}`));
  }
  yield totals;
  yield el('div', { className: 'row-actions' },
    // Ook zonder gesprekken zijn er foto's te bekijken.
    conversations.length + links.length > 0 && el('button', { className: 'primary', type: 'button', onclick: () => actions.openChats() }, t.openChats),
    el('button', { className: 'soft', type: 'button', onclick: actions.reset }, t.openOther));

  const listOf = (id: string, lines: string[]) => el('ul', { id }, ...lines.map(line => el('li', {}, line)));
  if (report.problems.length) {
    yield el('h2', {}, t.attention);
    yield listOf('problems', report.problems.map(p => p.detail ? `${t.problems[p.code]}: ${p.detail}` : t.problems[p.code]));
  }

  const places = el('dl', { className: 'places' });
  for (const [key, [label, hint]] of Object.entries(t.places) as [keyof Summary['places'], [string, string]][]) {
    if (key === 'manual' && !counts.places.manual) continue;
    places.append(el('div', {}, el('dt', {}, label, el('small', {}, hint)), el('dd', { data: { count: key } }, number(counts.places[key]))));
  }
  yield el('h2', { className: 'where' }, t.whereMedia(number(counts.media)));
  yield places;

  const notes: string[] = [];
  const skipped = Object.values(report.skipped).reduce((a, b) => a + b, 0);
  for (const [key, n] of Object.entries({ skipped, undated: report.undated, duplicates: report.duplicates })) {
    if (n) notes.push(`${number(n)} ${t.notes[key as keyof typeof t.notes]}`);
  }
  // Alleen melden als er ook echt iets op tijd gekoppeld is.
  const sources = new Map(archive.files.map(f => [f.id, f.mtimeSource]));
  const timed = new Set(archive.links.filter(l => l.method === 'time').map(l => sources.get(l.file)));
  for (const reliable of [true, false]) {
    const checks = report.timeChecks.filter(c => c.reliable === reliable && timed.has(c.source));
    const add = (key: 'same' | 'total') => number(checks.reduce((n, c) => n + c[key], 0));
    if (checks.length) notes.push(t.timeCheck(add('same'), add('total'), reliable));
  }
  yield listOf('notes', notes);
}

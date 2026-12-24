import { fold, searchWords } from '../core/search.ts';
import type { Conversation } from '../core/types.ts';
import type { Workspace } from '../core/edits.ts';
import { t } from '../i18n.ts';
import { avatar } from './chatlist.ts';
import { openDialog } from './dialog.ts';
import { el, icon } from './dom.ts';
import { number } from './format.ts';

/** Laat een gesprek kiezen voor deze bestanden, met de beste kandidaten bovenaan. */
export function chooseConversation(work: Workspace, files: number[], choose: (conversation: Conversation) => void): void {
  const text = t.link;
  const row = (conversation: Conversation) => {
    const name = work.title(conversation);
    return {
      name: fold(`${name}\n${conversation.id}`),
      node: el('button', { className: 'chat', type: 'button', onclick: () => { dialog.close(); choose(conversation); } },
        avatar(conversation, name), el('span', { className: 'name' }, name)),
    };
  };
  const collator = new Intl.Collator();
  const suggested = work.suggest(files);
  const chosen = new Set(files);
  const days = new Set(work.links.filter(l => chosen.has(l.file)).map(l => l.day));
  const rest = work.choices.filter(c => !suggested.includes(c)).sort((a, b) => collator.compare(work.title(a), work.title(b)));
  const parts = [{ title: text.suggested(days.size < 2), rows: suggested.map(row) }, { title: suggested.length ? text.others : text.all, rows: rest.map(row) }]
    .filter(p => p.rows.length)
    .map(p => ({ ...p, node: el('section', {}, el('h3', {}, p.title), ...p.rows.map(r => r.node)) }));

  const none = el('p', { className: 'none', hidden: parts.length > 0, aria: { role: 'status' } }, parts.length ? t.search.nothing : text.nobody);
  const input = el('input', { type: 'search', placeholder: text.search, aria: { label: text.search } });
  input.addEventListener('input', () => {
    const words = searchWords(input.value);
    for (const { rows, node } of parts) {
      for (const r of rows) r.node.hidden = !words.every(word => r.name.includes(word));
      node.hidden = rows.every(r => r.node.hidden);
    }
    none.hidden = parts.some(p => !p.node.hidden);
  });
  const dialog = openDialog(text.title(number(files.length), files.length === 1), 'choose',
    parts.length > 0 && el('label', { className: 'search' }, icon('search'), input),
    el('div', { className: 'options' }, ...parts.map(p => p.node), none));
  if (parts.length) input.focus();
}

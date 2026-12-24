import { editsFromJson, editsToJson, MAX_NAME, type Workspace } from '../core/edits.ts';
import type { Conversation } from '../core/types.ts';
import { t } from '../i18n.ts';
import { openDialog } from './dialog.ts';
import { el } from './dom.ts';
import { number } from './format.ts';

/** Geeft personen zonder bekende naam een eigen naam. */
export function editNames(work: Workspace, conversation: Conversation): void {
  const ids = work.nameless(conversation);
  const inputs = ids.map(id => el('input', { type: 'text', maxLength: MAX_NAME, value: work.edits.names.get(id) ?? '', autocomplete: 'off' }));
  const form = el('form', { method: 'dialog' }, el('p', {}, t.names.hint),
    el('div', { className: 'fields' }, ...ids.map((id, i) => el('label', {},
      el('span', {}, conversation.isGroup && id === conversation.id ? t.names.group : id), inputs[i]!))),
    el('button', { className: 'primary', type: 'submit' }, t.names.save));
  form.addEventListener('submit', () => work.rename(ids.map((id, i) => [id, inputs[i]!.value])));
  openDialog(t.names.title, 'names', form);
  inputs[0]?.focus();
}

/** Koppelingen en namen als bestand opslaan of terugladen. */
export function openBackup(work: Workspace, where: string, report: (text: string) => void): void {
  const { links, names } = work.edits;
  const url = URL.createObjectURL(new Blob([editsToJson(work.edits)], { type: 'application/json' }));
  const today = new Date().toLocaleDateString('sv');
  const save = el('a', { className: 'soft', href: url, download: `chatarchief-koppelingen-${today}.json` }, t.backup.save);
  const error = el('p', { className: 'error', aria: { role: 'alert' } });
  const input = el('input', { type: 'file', accept: '.json,application/json' });
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    // Zelfs heel veel koppelingen zijn hooguit enkele MB's.
    const edits = file.size < 50_000_000 ? editsFromJson(await file.text()) : null;
    input.value = '';
    if (!edits) { error.textContent = t.backup.wrong; return; }
    const result = work.merge(edits);
    dialog.close();
    report([t.backup.loaded(number(result.links), number(result.names)), result.unused && t.backup.unused(number(result.unused))].filter(Boolean).join(' '));
  });
  const dialog = openDialog(t.backup.title, 'backup',
    el('p', {}, t.backup.count(number(links.size), number(names.size))),
    el('p', {}, where),
    el('p', { className: 'quiet' }, t.backup.contents),
    el('div', { className: 'row-actions' }, save, el('label', { className: 'soft file' }, t.backup.load, input)), error);
  dialog.addEventListener('close', () => setTimeout(() => URL.revokeObjectURL(url), 60_000));
}

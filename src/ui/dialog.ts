import { t } from '../i18n.ts';
import { el, icon } from './dom.ts';

/** Een venster over de app heen. Escape, de focus en het terugzetten ervan regelt de browser. */
export function openDialog(title: string, className: string, ...children: (Node | string | null | false)[]): HTMLDialogElement {
  const dialog: HTMLDialogElement = el('dialog', { className: `box ${className}`, aria: { label: title } },
    el('div', { className: 'head' }, el('h2', {}, title),
      el('button', { className: 'round', type: 'button', aria: { label: t.close }, onclick: () => dialog.close() }, icon('close'))),
    ...children);
  // Een klik ernaast sluit het venster.
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

/** Een melding onderaan, met eventueel een knop om de laatste wijziging terug te draaien. */
export class Toast {
  readonly node = el('div', { className: 'toast', hidden: true });
  readonly #text = el('span', { aria: { role: 'status' } });
  readonly #undo = el('button', { type: 'button', hidden: true }, t.undo);

  constructor(undo: () => void) {
    this.#undo.addEventListener('click', undo);
    this.node.append(this.#text, this.#undo, el('button', { type: 'button', aria: { label: t.close }, onclick: () => this.hide() }, icon('close')));
  }
  show(text: string, canUndo: boolean): void {
    this.node.hidden = false;
    this.#text.textContent = text;
    this.#undo.hidden = !canUndo;
  }
  hide(): void { this.node.hidden = true; }
}

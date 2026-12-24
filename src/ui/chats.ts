import type { Workspace } from '../core/edits.ts';
import { indexMedia, type Media } from '../core/timeline.ts';
import type { Conversation, FileLink } from '../core/types.ts';
import { t } from '../i18n.ts';
import { avatar, ChatList } from './chatlist.ts';
import { chooseConversation } from './choose.ts';
import { canUnlink, ConversationView } from './conversation.ts';
import { pickDate } from './datepicker.ts';
import { Toast } from './dialog.ts';
import { el, icon } from './dom.ts';
import { findBar } from './findbar.ts';
import { number } from './format.ts';
import { Gallery } from './gallery.ts';
import { editNames, openBackup } from './settings.ts';
import { MediaStore } from './store.ts';
import { openViewer, type ViewerAction } from './viewer.ts';

type Place = Parameters<ConversationView['reveal']>[0];
/** Wat er rechts openstaat. */
interface Screen {
  conversation: Conversation | null;
  reveal(place: Place): void;
  /** Bouwt het scherm opnieuw op na een wijziging, op dezelfde plaats. */
  refresh(): void;
  restore(position: ReturnType<ConversationView['position']>, scroll: number | undefined): void;
  close(): void;
}

export interface ChatScreen { node: HTMLElement; close(): void }
export interface ChatScreenOptions {
  work: Workspace;
  readFile(id: number): Promise<Blob>;
  showOverview(): void;
  /** Alleen bij het voorbeeld: sluit het en ga naar het startscherm. */
  leaveExample?: (() => void) | undefined;
  /** Bewaart wijzigingen; null als deze browser dat niet kan. */
  save: ((change: Parameters<NonNullable<Workspace['onChange']>>[0]) => Promise<void>) | null;
}

/** Het hoofdscherm: links de gesprekken, rechts wat je gekozen hebt. */
export function chatScreen({ work, readFile, showOverview, leaveExample, save }: ChatScreenOptions): ChatScreen {
  const { archive } = work;
  const store = new MediaStore(readFile);
  const byId = new Map(archive.files.map(f => [f.id, f]));
  const withPlace = (place: FileLink['place']): Media[] =>
    work.links.filter(l => l.place === place).map(link => ({ file: byId.get(link.file)!, link }));
  let media = indexMedia({ files: archive.files, links: work.links });
  let screen: Screen | null = null;
  let hideSnaps = false;
  /** De knop waarmee dit geopend is, om op een smal scherm naar terug te keren. */
  let opener: HTMLElement | null = null;

  const main = el('main');
  const toast = new Toast(() => { work.undo(); toast.show(t.undone, work.canUndo); });
  const side = (label: string, run: () => void, count?: HTMLElement) =>
    el('button', { className: 'side', type: 'button', onclick: run }, label, count);
  const memories = withPlace('memory');
  const unlinkedCount = el('span');
  const memoriesButton = side(t.memories, openMemories, el('span', {}, number(memories.length)));
  const unlinkedButton = side(t.unlinked, openUnlinked, unlinkedCount);
  const list = new ChatList(work.conversations, media, work, open, (hit, from) => {
    if (screen?.conversation === hit.conversation) enter(hit.conversation.id, from);
    else open(hit.conversation, from);
    screen!.reveal({ message: hit.message });
  }, el('div', { className: 'footer' }, memoriesButton, unlinkedButton,
    side(t.backup.title, () => openBackup(work, leaveExample ? t.backup.inExample : storing ? t.backup.stored : t.backup.notStored, text => toast.show(text, true))), side(t.overview, showOverview)));
  if (leaveExample) {
    list.node.prepend(el('p', { className: 'notice' }, t.example.notice, el('button', { className: 'textlink', type: 'button', onclick: leaveExample }, t.example.stop)));
  }
  const node = el('div', { className: 'app' }, list.node, main, toast.node);
  const countUnlinked = () => { unlinkedCount.textContent = number(work.links.filter(l => l.place === 'unlinked').length); };
  countUnlinked();
  nothing();

  let storing = save !== null;
  work.onChange = change => {
    media = indexMedia({ files: archive.files, links: work.links });
    list.update(work.conversations, media);
    countUnlinked();
    screen?.refresh();
    save?.(change).catch(() => {
      storing = false;
      toast.show(t.backup.failed, work.canUndo);
    });
  };

  function nothing() {
    screen?.close();
    screen = null;
    delete node.dataset['open'];
    main.replaceChildren(el('p', { className: 'empty' }, t.pickChat));
  }
  function enter(id: string | null, from: HTMLElement) {
    opener = from;
    node.dataset['open'] = '';
    list.select(id, from);
    if (from.className === 'side') from.setAttribute('aria-current', 'true');
  }
  function backButton() {
    return el('button', {
      className: 'round back', type: 'button', aria: { label: t.back },
      onclick: () => {
        delete node.dataset['open'];
        if (opener?.isConnected) opener.focus();
        else list.focus(screen?.conversation?.id ?? null);
      },
    }, icon('back'));
  }
  const countTypes = (items: Media[]) => (type: string) => {
    const n = items.filter(m => m.file.type === type).length;
    return n ? number(n) : '';
  };
  const header = (title: string, counts: string) =>
    el('header', {}, backButton(), el('div', { className: 'title' }, el('h2', {}, title), el('span', {}, counts)));

  function openMemories() {
    toast.hide();
    screen?.close();
    enter(null, memoriesButton);
    const files = memories.filter(m => m.file.role === 'main');
    const count = countTypes(files);
    const listed = archive.memories.length;
    const note = !memories.length && !listed ? t.noMemories
      : listed > files.length ? t.memoriesListed(number(listed), number(files.length)) : '';
    const gallery = new Gallery({ media: memories, store, name: t.memories, note, open: (items, index) => openViewer(items, index, store) });
    main.replaceChildren(header(t.memories, t.mediaCounts(count('image'), count('video'))), el('div', { className: 'pane' }, gallery.node, gallery.scrubber.node));
    screen = { conversation: null, reveal() {}, refresh() {}, restore() {}, close: () => gallery.close() };
  }

  function linkFiles(files: number[]) {
    chooseConversation(work, files, conversation => {
      work.link(files, conversation.id);
      toast.show(t.link.done(number(files.length), files.length === 1, work.title(conversation)), true);
    });
  }

  function openUnlinked() {
    toast.hide();
    screen?.close();
    enter(null, unlinkedButton);
    let gallery: Gallery;
    const pane = el('div', { className: 'pane' });
    const chosen = el('span', { aria: { role: 'status' } });
    const bar = el('div', { className: 'selectbar' }, chosen,
      el('button', { className: 'soft', type: 'button', onclick: () => gallery.clearSelection() }, t.link.clear),
      el('button', { className: 'primary', type: 'button', onclick: () => linkFiles(gallery.selection) }, t.link.choose));
    const actions: ViewerAction[] = [{ label: t.link.choose, run: item => linkFiles([item.file.id]) }];
    const draw = (scroll = 0) => {
      const items = withPlace('unlinked');
      const count = countTypes(items);
      gallery = new Gallery({
        media: items, store, by: 'day', name: t.unlinked, note: items.length ? t.unlinkedNote : t.noUnlinked,
        open: (all, index) => openViewer(all, index, store, actions),
        onSelect: selection => {
          bar.hidden = !selection.size;
          chosen.textContent = selection.size ? t.link.selected(number(selection.size)) : '';
        },
      });
      bar.hidden = true;
      pane.replaceChildren(gallery.node, gallery.scrubber.node);
      main.replaceChildren(header(t.unlinked, t.mediaCounts(count('image'), count('video'), count('audio'))), pane, bar);
      // De hoogte van de groepen is pas na de eerste meting bekend.
      if (scroll) requestAnimationFrame(() => requestAnimationFrame(() => { gallery.node.scrollTop = scroll; }));
    };
    draw();
    screen = {
      conversation: null, reveal() {}, restore() {},
      refresh() {
        const { scrollTop } = gallery.node;
        gallery.close();
        draw(scrollTop);
        gallery.node.focus({ preventScroll: true });
      },
      close: () => gallery.close(),
    };
  }

  function open(conversation: Conversation, from: HTMLElement) {
    toast.hide();
    screen?.close();
    const name = work.title(conversation);
    const items = media.get(conversation.id);
    const all = [...items?.values() ?? []].flat();
    const visual = all.filter(m => m.file.type !== 'audio');
    const count = countTypes(all);
    let view: ConversationView;
    let gallery: Gallery | null = null;
    let find: ReturnType<typeof findBar> | null = null;

    const button = (label: string, run: () => void) => el('button', { className: 'soft', type: 'button', onclick: run }, label);
    const pane = el('div', { className: 'pane' });

    const snaps = button(t.hideSnaps, () => { hideSnaps = !hideSnaps; fill(); });
    const photos = button(t.photos, () => showPhotos(!gallery));
    const dates = button(t.dates.open, () => pickDate(view.days, view.currentDay(), day => { showPhotos(false); view.revealDay(day); }));
    const rename = el('button', {
      className: 'round small', type: 'button', title: t.names.button, aria: { label: t.names.button },
      hidden: !work.nameless(conversation).length, onclick: () => editNames(work, conversation),
    }, icon('pencil', 16));
    const search = el('button', {
      className: 'round', type: 'button', title: t.search.here, aria: { label: t.search.here },
      onclick: () => {
        if (find) return closeFind();
        showPhotos(false);
        find = findBar(conversation, message => view.reveal({ message }, false), closeFind);
        search.setAttribute('aria-expanded', 'true');
        pane.before(find.node);
        find.focus();
      },
    }, icon('search'));
    search.setAttribute('aria-expanded', 'false');

    function closeFind() {
      if (!find) return;
      const hadFocus = find.node.contains(document.activeElement);
      find.close();
      find.node.remove();
      find = null;
      search.setAttribute('aria-expanded', 'false');
      if (hadFocus) search.focus();
    }

    /** Het raster ligt over het gesprek heen, zodat dat zijn plaats onthoudt. */
    function showPhotos(show: boolean, scroll = 0) {
      if (show === Boolean(gallery)) return;
      if (show) {
        closeFind();
        const { node, scrubber } = gallery = new Gallery({ media: visual, store, name: `${t.photos}, ${name}`, open: openMedia });
        pane.append(node, scrubber.node);
        if (scroll) requestAnimationFrame(() => requestAnimationFrame(() => { node.scrollTop = scroll; }));
      } else {
        gallery!.close();
        gallery!.node.remove();
        gallery!.scrubber.node.remove();
        gallery = null;
      }
      view.node.inert = view.scrubber.node.inert = show;
      snaps.hidden = show || !hasSnaps;
      photos.setAttribute('aria-pressed', String(show));
    }

    function reveal(place: Place) {
      showPhotos(false);
      view.reveal(place);
    }
    function unlink({ file }: Media) {
      work.unlink([file.id], conversation.id);
      toast.show(t.link.unlinkedNow(name), true);
    }
    function openMedia(list: Media[], index: number) {
      openViewer(list, index, store, [
        {
          label: t.viewer.inChat,
          run: ({ file, link }) => {
            const target = link.targets.find(x => x.conversation === conversation.id)!;
            reveal(target.message === null ? { file: file.id } : { message: target.message });
          },
        },
        { label: t.link.unlink, run: unlink, when: canUnlink },
      ]);
    }

    const hasSnaps = conversation.messages.some(m => m.kind === 'snap-image' || m.kind === 'snap-video');
    function fill() {
      view?.close();
      view = new ConversationView({ conversation, media: items, names: work, store, hideSnaps, openMedia, unlink });
      view.node.setAttribute('role', 'region');
      view.node.setAttribute('aria-label', name);
      pane.replaceChildren(view.node, view.scrubber.node);
      view.openAtEnd();
      snaps.setAttribute('aria-pressed', String(hideSnaps));
      dates.hidden = !view.days.size;
    }

    snaps.hidden = !hasSnaps;
    photos.hidden = !visual.length;
    photos.setAttribute('aria-pressed', 'false');
    search.hidden = !conversation.messages.length;
    main.replaceChildren(
      el('header', {}, backButton(), avatar(conversation, name),
        el('div', { className: 'title' }, el('div', { className: 'naming' }, el('h2', {}, name), rename),
          el('span', {}, t.chatCounts(number(conversation.messages.length), conversation.messages.length === 1, t.mediaCounts(count('image'), count('video'))))),
        el('div', { className: 'actions' }, snaps, photos, dates, search)),
      pane);
    enter(conversation.id, from);
    fill();
    screen = {
      conversation, reveal,
      refresh() {
        // Een gesprek dat alleen door eigen koppelingen bestond, kan weer verdwenen zijn.
        if (!work.conversations.includes(conversation)) return nothing();
        const position = view.position();
        const scroll = gallery?.node.scrollTop;
        const wasOpen = node.dataset['open'] !== undefined;
        open(conversation, from);
        if (!wasOpen) delete node.dataset['open'];
        screen!.restore(position, scroll);
      },
      restore(position, scroll) {
        if (position) view.restore(position);
        if (scroll !== undefined && visual.length) showPhotos(true, scroll);
        (gallery ?? view).node.focus({ preventScroll: true });
      },
      close() { find?.close(); gallery?.close(); view.close(); },
    };
  }

  return { node, close() { work.onChange = null; screen?.close(); store.close(); } };
}

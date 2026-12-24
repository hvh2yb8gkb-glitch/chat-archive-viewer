import type { InputFile } from './core/types.ts';

export const fromPicker = (files: Iterable<File>): InputFile[] =>
  Array.from(files, file => ({ file, path: file.webkitRelativePath || file.name }));

/** Leest gesleepte bestanden en mappen, ook diep geneste. */
export async function fromDrop(data: DataTransfer): Promise<InputFile[]> {
  // De lijst is alleen tijdens de gebeurtenis zelf leesbaar, dus eerst alles eruit halen.
  const entries = Array.from(data.items, item => item.webkitGetAsEntry()).filter(entry => entry !== null);
  if (!entries.length) return fromPicker(data.files);
  const found: InputFile[] = [];
  const visit = async (entry: FileSystemEntry): Promise<void> => {
    if (entry.isFile) {
      const file = await new Promise<File>((ok, fail) => (entry as FileSystemFileEntry).file(ok, fail));
      found.push({ file, path: entry.fullPath.replace(/^\//, '') });
      return;
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    // readEntries geeft hooguit 100 items per keer.
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((ok, fail) => reader.readEntries(ok, fail));
      if (!batch.length) break;
      for (const child of batch) await visit(child);
    }
  };
  for (const entry of entries) await visit(entry);
  return found;
}

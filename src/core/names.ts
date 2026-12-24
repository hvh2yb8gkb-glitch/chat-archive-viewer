import type { FileKind, FileRole, MediaType } from './types.ts';

const TYPES: Record<string, [MediaType, string]> = {
  jpg: ['image', 'image/jpeg'], jpeg: ['image', 'image/jpeg'], png: ['image', 'image/png'],
  webp: ['image', 'image/webp'], gif: ['image', 'image/gif'], heic: ['image', 'image/heic'],
  heif: ['image', 'image/heif'], avif: ['image', 'image/avif'], bmp: ['image', 'image/bmp'],
  mp4: ['video', 'video/mp4'], m4v: ['video', 'video/mp4'], mov: ['video', 'video/quicktime'],
  webm: ['video', 'video/webm'], '3gp': ['video', 'video/3gpp'],
  m4a: ['audio', 'audio/mp4'], aac: ['audio', 'audio/aac'], mp3: ['audio', 'audio/mpeg'],
  wav: ['audio', 'audio/wav'], ogg: ['audio', 'audio/ogg'], opus: ['audio', 'audio/ogg'],
};

const JSON_FILES = new Set([
  'chat_history.json', 'snap_history.json', 'friends.json', 'account.json', 'memories_history.json',
]);

const extension = (name: string) => /\.([a-z0-9]{2,5})$/i.exec(name)?.[1]?.toLowerCase() ?? '';

/** Windows en browsers zetten " (2)" achter een naam die al bestond. */
export const withoutCopyNumber = (name: string) => name.replace(/ \(\d{1,3}\)(?=\.[^.]+$|$)/, '');

export const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

export function mimeType(name: string): string {
  const ext = extension(name);
  return TYPES[ext]?.[1] ?? (ext === 'json' ? 'application/json' : 'application/octet-stream');
}

/** Resten van macOS en Windows die geen deel van de export zijn. */
export function isJunk(path: string): boolean {
  return /(^|\/)(__MACOSX\/|\._|\.DS_Store$|Thumbs\.db$|desktop\.ini$)/i.test(path);
}

export interface NameInfo {
  kind: FileKind;
  role: FileRole;
  type: MediaType;
  mediaId: string | null;
  day: string | null;
}

/** Leidt uit alleen het pad af wat voor bestand dit is. */
export function classify(path: string): NameInfo {
  const name = baseName(path);
  const lower = name.toLowerCase();
  if (JSON_FILES.has(lower)) return { kind: 'json', role: 'main', type: 'unknown', mediaId: null, day: null };

  const folders = path.toLowerCase().split('/').slice(0, -1);
  const dated = /^(\d{4}-\d{2}-\d{2})_(.+)$/.exec(name);
  const ext = extension(name);
  const type = TYPES[ext]?.[0] ?? 'unknown';
  const inMedia = folders.includes('chat_media') || folders.includes('memories');
  // Plaatjes van de meegeleverde webpagina zijn geen foto's van de gebruiker.
  const isMedia = !folders.includes('html') && (inMedia || type !== 'unknown');
  if (!isMedia) return { kind: 'other', role: 'main', type, mediaId: null, day: null };

  const rest = dated?.[2] ?? name;
  const stem = withoutCopyNumber(ext ? rest.slice(0, -(ext.length + 1)) : rest);
  const memory = /-(main|overlay)$/i.exec(stem);
  const prefix = /^(overlay|thumbnail|metadata)~/i.exec(stem);
  const isMemory = folders.includes('memories') || (!folders.includes('chat_media') && memory !== null);
  const role = (isMemory && memory ? memory[1] : prefix?.[1] ?? 'main')!.toLowerCase() as FileRole;
  return {
    kind: isMemory ? 'memory' : 'chat',
    role,
    type,
    mediaId: isMemory && memory ? stem.slice(0, memory.index) : stem,
    day: dated?.[1] ?? null,
  };
}

/** Leest "mydata~123-2.zip". Het eerste deel heeft geen nummer. */
export function parsePart(name: string): { exportId: string; part: number } | null {
  // Een browser voegt " (1)" toe als het bestand al bestond.
  const m = /^mydata~(.+?)(?:-(\d{1,3}))?(?: ?\(\d+\))?(?:\.zip)?$/i.exec(name);
  return m ? { exportId: m[1]!, part: m[2] ? Number(m[2]) : 1 } : null;
}

/** Ontbrekende nummers tot en met het hoogste gevonden deel. */
export function missingParts(parts: number[]): number[] {
  const have = new Set(parts);
  const missing: number[] = [];
  for (let i = 1; i < Math.max(0, ...parts); i++) if (!have.has(i)) missing.push(i);
  return missing;
}

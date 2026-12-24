import type { Archive, MediaType } from './types.ts';

export interface Summary {
  people: number;
  groups: number;
  messages: number;
  photos: number;
  videos: number;
  voice: number;
  /** Alle mediabestanden; gelijk aan de som van `places`. */
  media: number;
  places: { certain: number; manual: number; almost: number; probable: number; memories: number; unlinked: number; layers: number; helpers: number };
}

export function summarize({ conversations, files, links }: Pick<Archive, 'conversations' | 'files' | 'links'>): Summary {
  const places = { certain: 0, manual: 0, almost: 0, probable: 0, memories: 0, unlinked: 0, layers: 0, helpers: 0 };
  const types: Record<MediaType, number> = { image: 0, video: 0, audio: 0, unknown: 0 };
  const byId = new Map(files.map(f => [f.id, f]));
  for (const { file, place, certainty, method } of links) {
    const { role, type } = byId.get(file)!;
    if (role === 'main') types[type]++;
    if (method === 'manual') places.manual++;
    else if (place === 'chat') places[certainty!]++;
    else places[({ memory: 'memories', unlinked: 'unlinked', layer: 'layers', helper: 'helpers' } as const)[place]]++;
  }
  const groups = conversations.filter(c => c.isGroup).length;
  return {
    people: conversations.length - groups,
    groups,
    messages: conversations.reduce((n, c) => n + c.messages.length, 0),
    photos: types.image, videos: types.video, voice: types.audio,
    media: links.length,
    places,
  };
}

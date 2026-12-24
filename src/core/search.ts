import type { Conversation } from './types.ts';

export interface Hit { conversation: Conversation; message: number; time: number | null }

/** Maakt tekst vergelijkbaar: zonder hoofdletters en accenten, zodat "cafe" ook "Café" vindt. */
export function fold(text: string): string {
  const lower = text.toLowerCase();
  // De meeste berichten hebben geen bijzondere tekens; die zijn dan al klaar.
  return /^[\x00-\x7f]*$/.test(lower) ? lower : lower.normalize('NFD').replace(/\p{M}+/gu, '').replaceAll('ς', 'σ');
}

/** De losse woorden uit een zoekopdracht. Een bericht past als ze er allemaal in staan. */
export const searchWords = (query: string): string[] => [...new Set(fold(query).split(/\s+/).filter(Boolean))];

/** Zo lang mag het zoeken de pagina achter elkaar bezighouden, in milliseconden. */
const SLICE = 10;

/** Zoekt in stukjes, zodat de pagina blijft reageren. Nieuwste bericht eerst. */
export async function searchMessages(conversations: Conversation[], words: string[], signal?: AbortSignal): Promise<Hit[]> {
  const hits: Hit[] = [];
  if (!words.length) return hits;
  let until = performance.now() + SLICE;
  for (const conversation of conversations) {
    for (const [message, { text, time }] of conversation.messages.entries()) {
      if (message % 500 === 0 && performance.now() > until) {
        await new Promise(resolve => setTimeout(resolve));
        signal?.throwIfAborted();
        until = performance.now() + SLICE;
      }
      if (!text) continue;
      const folded = fold(text);
      if (words.every(word => folded.includes(word))) hits.push({ conversation, message, time });
    }
  }
  return hits.sort((a, b) => (b.time ?? -Infinity) - (a.time ?? -Infinity) || b.message - a.message);
}

const LEAD = 30;
const LENGTH = 160;

/** Het stuk tekst rond de eerste vondst, verdeeld in gewone en gevonden stukken. */
export function snippet(text: string, words: string[]): { text: string; hit: boolean }[] {
  const chars = [...text];
  // Eén teken kan bij het vergelijkbaar maken nul of meer tekens worden; onthoud waar elk vandaan kwam.
  let folded = '';
  const origin: number[] = [];
  for (const [i, char] of chars.entries()) {
    const part = fold(char);
    folded += part;
    for (let n = 0; n < part.length; n++) origin.push(i);
  }
  const marked = new Set<number>();
  for (const word of words) {
    for (let at = folded.indexOf(word); at >= 0; at = folded.indexOf(word, at + word.length)) {
      for (let i = origin[at]!; i <= origin[at + word.length - 1]!; i++) marked.add(i);
    }
  }
  const first = Math.min(...marked, chars.length);
  let start = marked.size && first > LEAD ? first - LEAD : 0;
  // Begin liever bij een heel woord.
  if (start) {
    const space = chars.indexOf(' ', start);
    if (space >= 0 && space < first) start = space + 1;
  }
  const end = Math.min(chars.length, start + LENGTH);
  const parts: { text: string; hit: boolean }[] = [];
  const add = (piece: string, hit: boolean) => {
    const last = parts.at(-1);
    if (last?.hit === hit) last.text += piece;
    else parts.push({ text: piece, hit });
  };
  if (start) add('…', false);
  for (let i = start; i < end; i++) add(chars[i]!, marked.has(i));
  if (end < chars.length) add('…', false);
  return parts;
}

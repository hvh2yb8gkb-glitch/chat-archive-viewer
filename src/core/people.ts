import type { Conversation } from './types.ts';

/** Weergavenamen. Zonder bekende naam blijft het de gebruikersnaam. */
export interface Names { person(username: string): string; title(conversation: Conversation): string }

/** Kleurnummers per persoon in een groep, vast zolang de groep dezelfde leden heeft. */
export function groupColors({ messages }: Conversation, colors: number): Map<string, number> {
  const others = new Set(messages.filter(m => !m.me).map(m => m.from));
  return new Map([...others].sort().map((from, i) => [from, i % colors]));
}

/** Een vast getal bij een tekst, voor de kleur van een rondje. */
export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

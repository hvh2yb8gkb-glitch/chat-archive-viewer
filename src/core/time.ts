const CREATED = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?\s*(?:UTC|Z)?$/i;

/** Leest "2022-07-09 19:47:12 UTC". Geeft null bij een onmogelijke datum. */
export function parseCreated(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const m = CREATED.exec(value.trim());
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number) as [number, number, number, number, number, number];
  const ms = m[7] ? Math.floor(Number(`0.${m[7]}`) * 1000) : 0;
  const time = Date.UTC(y, mo - 1, d, h, mi, s, ms);
  const back = new Date(time);
  // Date.UTC rekent 31 februari stilletjes om naar maart; dat is geen geldige datum.
  const valid = back.getUTCMonth() === mo - 1 && back.getUTCDate() === d
    && back.getUTCHours() === h && back.getUTCMinutes() === mi && back.getUTCSeconds() === s;
  return valid ? time : null;
}

/** Bepaalt de eenheid (s, ms, µs of ns) uit de grootte en geeft milliseconden. */
export function epochToMs(value: unknown): number | null {
  const n = typeof value === 'number' ? value
    : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(n) || n < 1e8) return null;
  if (n < 1e11) return Math.floor(n * 1000);
  if (n < 1e14) return Math.floor(n);
  if (n < 1e17) return Math.floor(n / 1e3);
  if (n < 1e20) return Math.floor(n / 1e6);
  return null;
}

/**
 * Combineert beide tijdvelden. Het getal is nauwkeuriger, maar telt alleen als
 * het in dezelfde seconde valt als `Created`. Anders wint `Created`.
 */
export function messageTime(created: unknown, epoch: unknown): { time: number | null; conflict: boolean } {
  const a = parseCreated(created);
  const b = epochToMs(epoch);
  if (a === null) return { time: b, conflict: false };
  if (b === null) return { time: a, conflict: false };
  const conflict = Math.abs(b - a) > 1000;
  return { time: conflict ? a : b, conflict };
}

/** Zet een ruwe zip-tijd (MS-DOS) om, gelezen als UTC. */
export function dosTimeToUtc(raw: number): number | null {
  const time = raw & 0xffff;
  const date = raw >>> 16;
  const month = (date >> 5) & 15;
  const day = date & 31;
  if (month < 1 || month > 12 || day < 1) return null;
  return Date.UTC(1980 + (date >> 9), month - 1, day, time >> 11, (time >> 5) & 63, (time & 31) * 2);
}

import { locale } from '../i18n.ts';

const make = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, options);
const long = make({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const month = make({ month: 'long', year: 'numeric' });
const date = make({ day: 'numeric', month: 'long', year: 'numeric' });
const longWeekday = make({ weekday: 'long' });
const weekday = make({ weekday: 'short' });
const short = make({ day: 'numeric', month: 'short' });
const full = make({ day: 'numeric', month: 'short', year: 'numeric' });
const clock = make({ hour: '2-digit', minute: '2-digit' });
const numbers = new Intl.NumberFormat(locale);

export const number = (n: number) => numbers.format(n);
export const degrees = (n: number) => n.toFixed(4);
export const time = (ms: number) => clock.format(ms);

const capital = (text: string) => text[0]!.toUpperCase() + text.slice(1);

/** Een dag als JJJJ-MM-DD, voluit geschreven. */
export function dayTitle(day: string): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return capital(long.format(new Date(y, m - 1, d)));
}

/** Een dag als JJJJ-MM-DD in twee delen, om groot in beeld te zetten. */
export function largeDay(day: string): { large: string; small: string } {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const value = new Date(y, m - 1, d);
  return { large: date.format(value), small: capital(longWeekday.format(value)) };
}

/** Een maand als JJJJ-MM, voluit geschreven. */
export function monthTitle(value: string): string {
  const [y, m] = value.split('-').map(Number) as [number, number];
  return capital(month.format(new Date(y, m - 1, 1)));
}

/** Korte weekdagen, van maandag tot zondag. */
export const weekdays = (): string[] => [1, 2, 3, 4, 5, 6, 7].map(d => weekday.format(new Date(2024, 0, d)));

/** Een zoekresultaat kan uit elk jaar komen, dus hier staat de hele datum. */
export const fullDate = (ms: number) => full.format(ms);

/** Kort voor in de lijst: dit jaar de dag, anders alleen het jaar. */
export function listDate(ms: number): string {
  const year = new Date(ms).getFullYear();
  return year === new Date().getFullYear() ? short.format(ms) : String(year);
}

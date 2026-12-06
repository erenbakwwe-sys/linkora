/** Date helpers for German local time (Europe/Berlin), independent of the server's time zone. */
export const BERLIN = 'Europe/Berlin';

/** Offset of Berlin to UTC in minutes at the given instant (60 in winter, 120 in summer). */
export function berlinOffsetMinutes(at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: BERLIN,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
  return Math.round((asUtc - Math.floor(at.getTime() / 60000) * 60000) / 60000);
}

/** The instant of a Berlin wall-clock time (date as YYYY-MM-DD). */
export function berlinToUtc(date: string, hour: number, minute = 0): Date {
  const [y, m, d] = date.split('-').map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d, hour, minute));
  const first = new Date(guess.getTime() - berlinOffsetMinutes(guess) * 60000);
  // second pass for the days the clock changes
  return new Date(guess.getTime() - berlinOffsetMinutes(first) * 60000);
}

/** Weekday in Berlin (1 = Monday … 7 = Sunday) of a YYYY-MM-DD date. */
export function isoWeekday(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return wd === 0 ? 7 : wd;
}

/** YYYY-MM-DD of an instant in Berlin. */
export function berlinDate(at: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: BERLIN, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

/** "Di., 08.12.2026, 10:00 Uhr" */
export function berlinLabel(at: Date): string {
  const day = new Intl.DateTimeFormat('de-DE', { timeZone: BERLIN, weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }).format(at);
  const time = new Intl.DateTimeFormat('de-DE', { timeZone: BERLIN, hour: '2-digit', minute: '2-digit' }).format(at);
  return `${day}, ${time} Uhr`;
}

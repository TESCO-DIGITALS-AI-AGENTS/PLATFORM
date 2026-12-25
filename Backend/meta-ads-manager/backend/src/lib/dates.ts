import { bad } from './http';

export const PRESETS = ['today', 'yesterday', 'last_7d', 'last_14d', 'last_30d', 'this_week', 'last_week', 'this_month', 'last_month'] as const;
export type Preset = (typeof PRESETS)[number];
export type Range = { since: string; until: string };
const DAY = 864e5;
const at = (s: string) => new Date(`${s}T00:00:00Z`), iso = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (s: string, n: number) => iso(new Date(at(s).getTime() + n * DAY));
export const daysIn = (r: Range) => Math.round((at(r.until).getTime() - at(r.since).getTime()) / DAY) + 1;
/** Today's date where the ad account is, because Meta reports in the account's time zone. */
export const todayIn = (tz: string, now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
export const hourIn = (tz: string, now = new Date()) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(now));
const monthStart = (s: string) => `${s.slice(0, 7)}-01`;
const monday = (s: string) => addDays(s, -((at(s).getUTCDay() + 6) % 7));

export function resolve(p: Preset, tz: string, now = new Date()): Range {
  const t = todayIn(tz, now), y = addDays(t, -1);
  switch (p) {
    case 'today': return { since: t, until: t };
    case 'yesterday': return { since: y, until: y };
    // Like Ads Manager, "last N days" ends yesterday so an unfinished day does not drag the averages down.
    case 'last_7d': return { since: addDays(t, -7), until: y };
    case 'last_14d': return { since: addDays(t, -14), until: y };
    case 'last_30d': return { since: addDays(t, -30), until: y };
    case 'this_week': return { since: monday(t), until: t };
    case 'last_week': return { since: addDays(monday(t), -7), until: addDays(monday(t), -1) };
    case 'this_month': return { since: monthStart(t), until: t };
    case 'last_month': { const end = addDays(monthStart(t), -1); return { since: monthStart(end), until: end }; }
  }
}
/** The fair period to compare with: the same days of last month for month ranges, otherwise the days just before. */
export function previous(r: Range, p?: Preset): Range {
  if (p === 'this_month' || p === 'last_month') {
    const end = addDays(monthStart(r.since), -1), since = monthStart(end);
    if (p === 'last_month') return { since, until: end };
    const until = addDays(since, daysIn(r) - 1); return { since, until: until > end ? end : until };
  }
  // A part-finished week is compared with the same weekdays of the week before.
  if (p === 'this_week') return { since: addDays(r.since, -7), until: addDays(r.until, -7) };
  const n = daysIn(r); return { since: addDays(r.since, -n), until: addDays(r.since, -1) };
}
export type RangeInput = { preset?: Preset; since?: string; until?: string };
export function readRange(q: RangeInput, tz: string): { range: Range; before: Range; preset?: Preset } {
  if (q.since && q.until) {
    if (q.since > q.until) throw bad('The start date is after the end date.');
    const range = { since: q.since, until: q.until }; return { range, before: previous(range) };
  }
  const preset = q.preset ?? 'last_7d', range = resolve(preset, tz); return { range, before: previous(range, preset), preset };
}

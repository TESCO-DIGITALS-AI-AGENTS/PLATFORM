import type { Issue } from './audit';
import type { Certificate } from './certificate';

export type PageNote = { url: string; title: string; description: string; h1: string; words: number; noindex: boolean; schema: string[] };
export type Snapshot = { score: number; issues: Issue[]; pages: PageNote[]; summary: any; speed: number | null };
export type Change = { id: string; level: 'high' | 'medium' | 'info' | 'good'; title: string; pages: { url: string; note?: string }[]; count: number };
const LINKS = ['broken', 'dead-links'], DAY = 864e5, SHOWN = 30, many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
/** One broken address can be found from many pages, and one page can hold many dead links, so the two are recognised differently. */
const keyOf = (id: string, p: { url: string; note?: string }) => (id === 'dead-links' ? `${p.url} ${p.note?.replace(/ \([^)]*\)$/, '')}` : p.url);

/** What is different between two audits of the same site. Only real differences: a page that one of the two did not reach is not called new, fixed or gone. */
export function compare(before: Snapshot, now: Snapshot): Change[] {
  const out: Change[] = [], add = (id: string, level: Change['level'], title: string, pages: Change['pages'] = []) => out.push({ id, level, title, pages: pages.slice(0, SHOWN), count: pages.length });
  const was = new Map(before.pages.map((p) => [p.url, p])), is = new Map(now.pages.map((p) => [p.url, p])), whole = !before.summary?.limited && !now.summary?.limited, home = now.pages[0]?.url;
  const d = now.score - before.score;
  // One slow answer costs up to 7 points and is often gone the next day, so it alone does not make an alert.
  const slow = (x: Snapshot) => x.issues.some((i) => i.id === 'slow'), real = d + (slow(now) && !slow(before) ? 7 : 0);
  if (d) add('score', d >= 5 ? 'good' : real <= -15 ? 'high' : real <= -5 ? 'medium' : 'info', `Audit score went ${d > 0 ? 'up' : 'down'} from ${before.score} to ${now.score}`);
  if (before.speed !== null && now.speed !== null) {
    // PageSpeed gives a slightly different score on every run, so small steps are not reported.
    const s = now.speed - before.speed; if (Math.abs(s) >= 10) add('speed', s > 0 ? 'good' : s <= -25 ? 'high' : s <= -15 ? 'medium' : 'info', `Speed on phones went ${s > 0 ? 'up' : 'down'} from ${before.speed} to ${now.speed}`);
  }
  for (const i of now.issues) {
    const old = before.issues.find((x) => x.id === i.id), had = new Set(old?.pages.map((p) => keyOf(i.id, p)));
    const fresh = i.pages.filter((p) => !had.has(keyOf(i.id, p)) && (LINKS.includes(i.id) || whole || was.has(p.url) || p.url === home)); if (!fresh.length) continue;
    const hidden = i.id === 'noindex' && fresh.some((p) => p.url === home), level = hidden ? 'high' : i.id === 'slow' || i.level === 'low' ? 'info' : i.level;
    add(`new:${i.id}`, level, hidden ? 'The home page is now hidden from Google with noindex' : old ? `${i.title}: ${fresh.length} more` : `New problem: ${i.title}`, fresh);
  }
  for (const i of before.issues) {
    const still = new Set(now.issues.find((x) => x.id === i.id)?.pages.map((p) => keyOf(i.id, p)));
    const gone = i.pages.filter((p) => !still.has(keyOf(i.id, p)) && (LINKS.includes(i.id) || is.has(p.url))); if (gone.length) add(`fixed:${i.id}`, 'good', `Solved: ${i.title}`, gone);
  }
  const failing = new Set(now.issues.find((x) => x.id === 'broken')?.pages.map((p) => p.url));
  if (whole) {
    const more = now.pages.filter((p) => !was.has(p.url)), less = before.pages.filter((p) => !is.has(p.url) && !failing.has(p.url)), show = (p: PageNote) => ({ url: p.url, note: p.title });
    if (more.length) add('pages-new', 'info', many(more.length, 'new page'), more.map(show)); if (less.length) add('pages-gone', 'info', many(less.length, 'page is', 'pages are').concat(' no longer linked'), less.map(show));
  } else { const a = before.summary?.sitemap?.count ?? 0, b = now.summary?.sitemap?.count ?? 0; if (a && b && a !== b) add('sitemap', 'info', `The sitemap went from ${a} to ${many(b, 'page')}`); }
  for (const [k, name] of [['title', 'Title'], ['description', 'Description'], ['h1', 'Main heading']] as const) {
    const l = now.pages.flatMap((p) => { const o = was.get(p.url); return o && o[k] !== p[k] ? [{ url: p.url, note: `Before: ${o[k] || 'none'}. Now: ${p[k] || 'none'}` }] : []; }); if (l.length) add(`text:${k}`, 'info', `${name} changed on ${many(l.length, 'page')}`, l);
  }
  const kinds = (s: Snapshot) => new Set(s.pages.flatMap((p) => p.schema)), had = kinds(before), added = [...kinds(now)].filter((x) => !had.has(x)); if (added.length) add('schema', 'info', `New structured data: ${added.slice(0, 8).join(', ')}`);
  const order = { high: 0, medium: 1, good: 2, info: 3 }; return out.sort((a, b) => order[a.level] - order[b.level]);
}
export type Warning = { key: string; kind: string; level: 'high' | 'medium' | 'info' | 'good'; title: string; detail: string; pages: Change['pages'] };
/** Certificates that renew themselves can be short-lived, so "soon" also depends on how long this one is valid. The key holds the end date: one warning for each certificate and stage. */
export function certificateWarning(c: Certificate | null, now = Date.now()): Warning | null {
  if (!c) return null; const end = +new Date(c.validTo), left = Math.floor((end - now) / DAY), life = (end - +new Date(c.validFrom)) / DAY, date = new Date(end).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }), base = { kind: 'ssl', pages: [] };
  if (end <= now) return { ...base, key: `ssl-expired:${c.validTo}`, level: 'high', title: 'The SSL certificate has expired', detail: `It ended on ${date}. Browsers now warn visitors away from the site. Renew it with your hosting provider.` };
  if (c.error) return { ...base, key: `ssl-bad:${c.error}:${c.validTo}`, level: 'high', title: 'The SSL certificate is not valid', detail: `The check answered ${c.error}. Browsers may warn visitors away. Ask your hosting provider to install the certificate again.` };
  if (left >= Math.min(14, life / 4)) return null; const last = left < 3;
  return { ...base, key: `ssl-${last ? 'last' : 'soon'}:${c.validTo}`, level: last ? 'high' : 'medium', title: `The SSL certificate ends ${left < 1 ? 'within a day' : `in ${many(left, 'day')}`}`, detail: `It is valid until ${date}. Make sure that it is renewed before then.` };
}
/** When the certificate itself could not be read, the failed connection still says what is wrong with it. */
export function refusal(reason: string): Warning | null {
  const code = /\(((?:CERT|ERR_TLS_CERT|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO)[A-Z_]*)\)/.exec(reason)?.[1]; if (!code) return null; const old = code === 'CERT_HAS_EXPIRED';
  return { key: `ssl-refused:${code}`, kind: 'ssl', level: 'high', title: old ? 'The SSL certificate has expired' : 'The SSL certificate is not valid', detail: old ? 'Browsers now warn visitors away from the site. Renew it with your hosting provider.' : `The check answered ${code}. Browsers may warn visitors away. Ask your hosting provider to install the certificate again.`, pages: [] };
}
/** For the person's own site each serious change is an alert of its own. A competitor's changes come as one, because none of them needs fixing. */
export function warnings(kind: 'own' | 'competitor', changes: Change[]): Omit<Warning, 'key'>[] {
  if (kind === 'own') return changes.filter((c) => c.level === 'high' || c.level === 'medium').map((c) => ({ kind: c.id, level: c.level, title: c.title, detail: c.count > 1 ? `${c.count} places` : '', pages: c.pages.slice(0, 10) }));
  const l = changes.filter((c) => ['pages-new', 'pages-gone', 'sitemap', 'text:title', 'text:description', 'schema', 'speed'].includes(c.id) || (c.id === 'score' && c.level !== 'info'));
  return l.length ? [{ kind: 'competitor', level: 'info', title: `${many(l.length, 'change')} at a competitor`, detail: l.map((c) => c.title).join('. '), pages: l.flatMap((c) => c.pages).slice(0, 10) }] : [];
}

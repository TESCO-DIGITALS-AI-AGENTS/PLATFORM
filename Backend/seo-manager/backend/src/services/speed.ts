import { config } from '../config';
import { log, Speed, type SiteDoc } from '../db';
import { bad, HttpError } from '../lib/http';
import { publicUrl, sameSite } from './crawler';

export async function measure(u: string, strategy: 'mobile' | 'desktop') {
  // Works without a key too, but Google then shares a small quota between everyone.
  const p = new URLSearchParams({ url: u, strategy, ...(config.google.key ? { key: config.google.key } : {}) }); for (const c of ['performance', 'accessibility', 'best-practices', 'seo']) p.append('category', c);
  const r = await fetch(`${config.google.speed}?${p}`, { signal: AbortSignal.timeout(120_000) }).catch(() => { throw new HttpError(504, 'PageSpeed Insights took too long. Try again.'); }), j: any = await r.json().catch(() => ({}));
  if (r.status === 429) throw new HttpError(429, config.google.key ? 'The PageSpeed quota of your key is used up for now.' : 'Google\'s shared PageSpeed quota is used up. Add GOOGLE_API_KEY to .env to use your own.', 'SPEED_QUOTA');
  if (!r.ok) throw new HttpError(502, `PageSpeed Insights could not test the page: ${j.error?.message ?? r.status}`);
  const L = j.lighthouseResult ?? {}, au = L.audits ?? {}, field = j.loadingExperience?.metrics && !j.loadingExperience.origin_fallback ? j.loadingExperience : null;
  const score = (k: string) => (typeof L.categories?.[k]?.score === 'number' ? Math.round(L.categories[k].score * 100) : null), m = (id: string) => (au[id] ? { value: au[id].displayValue ?? null, score: au[id].score ?? null } : null);
  // Audit names change between Lighthouse versions, so anything that failed is listed by its own title.
  const fixes = Object.values(au as Record<string, any>).filter((a) => a.score !== null && a.score < 0.9 && a.details && !['numeric'].includes(a.scoreDisplayMode)).map((a) => ({ title: String(a.title), detail: String(a.description ?? '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').slice(0, 400), value: a.displayValue ?? '', ms: Math.round(Math.max(0, ...Object.values((a.metricSavings ?? {}) as Record<string, number>).filter((x) => x > 1))) })).sort((a, b) => b.ms - a.ms).slice(0, 14);
  const real = field ? Object.fromEntries(Object.entries(field.metrics as Record<string, any>).map(([k, v]) => [k, { p75: v.percentile, rating: v.category }])) : null;
  const result = { scores: { performance: score('performance'), accessibility: score('accessibility'), bestPractices: score('best-practices'), seo: score('seo') }, lab: { lcp: m('largest-contentful-paint'), cls: m('cumulative-layout-shift'), tbt: m('total-blocking-time'), fcp: m('first-contentful-paint'), si: m('speed-index') }, real, fixes, version: L.lighthouseVersion };
  if (result.scores.performance === null && L.runtimeError) throw new HttpError(422, `The page could not be tested: ${L.runtimeError.message}`);
  return result;
}
export async function runSpeed(site: SiteDoc, raw: string, strategy: 'mobile' | 'desktop', actor: 'user' | 'automation' = 'user') {
  const u = String(await publicUrl(raw)); if (!sameSite(u, site.url)) throw bad('Choose a page of the selected site.'); const result = await measure(u, strategy);
  await log(site.user, actor, 'speed', `Tested ${u} on ${strategy}`, { site: site._id }); return Speed.create({ user: site.user, site: site._id, url: u, strategy, result });
}

import { config } from '../config';
import type { SiteDoc, Uid } from '../db';
import { HttpError } from '../lib/http';
import { google } from './oauth';

const iso = (d: Date) => d.toISOString().slice(0, 10), back = (n: number) => iso(new Date(Date.now() - n * 864e5));
/** Search Console needs two to three days to finish a day, so the period ends three days ago. */
export const range = (days: number) => ({ since: back(days + 2), until: back(3), beforeSince: back(days * 2 + 2), beforeUntil: back(days + 3), days });
export async function properties(user: Uid) {
  const [s, a] = await Promise.allSettled([google(user, `${config.google.search}/sites`), google(user, `${config.google.admin}/accountSummaries?pageSize=200`)]), why = (r: PromiseSettledResult<any>) => (r.status === 'rejected' ? (r.reason as Error).message : null);
  return {
    search: s.status === 'fulfilled' ? ((s.value.siteEntry ?? []) as any[]).filter((x) => x.permissionLevel !== 'siteUnverifiedUser').map((x) => x.siteUrl as string) : [], searchError: why(s),
    analytics: a.status === 'fulfilled' ? ((a.value.accountSummaries ?? []) as any[]).flatMap((x) => (x.propertySummaries ?? []).map((p: any) => ({ id: String(p.property).replace('properties/', ''), name: `${p.displayName} (${x.displayName})` }))) : [], analyticsError: why(a),
  };
}
export type Hit = { keys: string[]; clicks: number; impressions: number; ctr: number; position: number };
export async function query(site: SiteDoc, body: { startDate: string; endDate: string; dimensions?: string[]; rowLimit?: number; dimensionFilterGroups?: unknown }): Promise<Hit[]> {
  if (!site.gsc) throw new HttpError(409, 'Choose the Search Console property of this site in Settings.', 'NO_GSC');
  return (await google(site.user, `${config.google.search}/sites/${encodeURIComponent(site.gsc)}/searchAnalytics/query`, { rowLimit: 1000, ...body })).rows ?? [];
}
const row = (h?: Hit) => (h ? { clicks: h.clicks, impressions: h.impressions, ctr: h.ctr * 100, position: h.position } : null);
export async function searchPerformance(site: SiteDoc, days: number) {
  const r = range(days), now = { startDate: r.since, endDate: r.until }, prev = { startDate: r.beforeSince, endDate: r.beforeUntil };
  const [t, b, d, q, bq, p] = await Promise.all([query(site, now), query(site, prev), query(site, { ...now, dimensions: ['date'] }), query(site, { ...now, dimensions: ['query'], rowLimit: 500 }), query(site, { ...prev, dimensions: ['query'], rowLimit: 1000 }), query(site, { ...now, dimensions: ['page'], rowLimit: 200 })]);
  const was = new Map(bq.map((x) => [x.keys[0], x.position])), keyed = (x: Hit) => ({ key: x.keys[0], ...row(x)! });
  return { range: r, totals: row(t[0]), before: row(b[0]), daily: d.map((x) => ({ date: x.keys[0], ...row(x)! })), queries: q.map((x) => ({ ...keyed(x), before: was.get(x.keys[0]) ?? null })), pages: p.map(keyed) };
}
/** Real openings in the site's own data: positions 4 to 20 with demand, and page-one results that few people click. */
export function openings(queries: { key: string; clicks: number; impressions: number; ctr: number; position: number }[]) {
  return { near: queries.filter((q) => q.position > 3.5 && q.position <= 20 && q.impressions >= 20).sort((a, b) => b.impressions - a.impressions).slice(0, 25), lowClicks: queries.filter((q) => q.position <= 5 && q.impressions >= 100 && q.ctr < 2).sort((a, b) => b.impressions - a.impressions).slice(0, 15) };
}
export async function analytics(site: SiteDoc, days: number) {
  if (!site.ga4?.id) throw new HttpError(409, 'Choose the Google Analytics property of this site in Settings.', 'NO_GA4');
  const url = `${config.google.data}/properties/${site.ga4.id}:runReport`, now = { startDate: `${days}daysAgo`, endDate: 'yesterday' }, prev = { startDate: `${days * 2}daysAgo`, endDate: `${days + 1}daysAgo` }, M = ['sessions', 'totalUsers', 'engagementRate', 'keyEvents'];
  const ask = (dimensions: string[], dateRanges: object[], o: object = {}) => google(site.user, url, { dimensions: dimensions.map((name) => ({ name })), metrics: M.map((name) => ({ name })), dateRanges, limit: '50', ...o });
  const organic = { dimensionFilter: { filter: { fieldName: 'sessionDefaultChannelGroup', stringFilter: { value: 'Organic Search' } } } }, sort = { orderBys: [{ metric: { metricName: 'sessions' }, desc: true }] };
  const [t, b, o, c, l, d] = await Promise.all([ask([], [now]), ask([], [prev]), ask([], [now], organic), ask(['sessionDefaultChannelGroup'], [now], sort), ask(['landingPagePlusQueryString'], [now], { ...organic, ...sort }), ask(['date'], [now], { ...organic, limit: '400', orderBys: [{ dimension: { dimensionName: 'date' } }] })]);
  const val = (x: any) => ({ sessions: +x.metricValues[0].value, users: +x.metricValues[1].value, engagement: +x.metricValues[2].value * 100, keyEvents: +x.metricValues[3].value }), one = (x: any) => (x.rows?.[0] ? val(x.rows[0]) : null), list = (x: any) => (x.rows ?? []).map((r: any) => ({ key: r.dimensionValues[0].value as string, ...val(r) }));
  return { days, property: site.ga4.name, totals: one(t), before: one(b), organic: one(o), channels: list(c), landing: list(l), daily: list(d).map((x: any) => ({ ...x, date: x.key.replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3') })) };
}

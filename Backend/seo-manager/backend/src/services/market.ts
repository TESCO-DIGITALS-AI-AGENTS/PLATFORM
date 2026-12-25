import { config } from '../config';
import type { SiteDoc } from '../db';
import { HttpError } from '../lib/http';

/** DataForSEO: optional and charged per request. Without it the app says a figure is not available. It never guesses one. */
export const marketReady = () => Boolean(config.dfs.login && config.dfs.password);
export const COUNTRIES: Record<string, [string, number]> = { IN: ['India', 2356], US: ['United States', 2840], GB: ['United Kingdom', 2826], AE: ['United Arab Emirates', 2784], SG: ['Singapore', 2702], AU: ['Australia', 2036], CA: ['Canada', 2124], MY: ['Malaysia', 2458], SA: ['Saudi Arabia', 2682], QA: ['Qatar', 2634], LK: ['Sri Lanka', 2144] };
async function dfs(path: string, body: object): Promise<any[]> {
  if (!marketReady()) throw new HttpError(409, 'This needs a DataForSEO account. Add DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD to .env and restart the agent.', 'NO_DFS');
  const r = await fetch(`${config.dfs.base}/${path}`, { method: 'POST', headers: { Authorization: `Basic ${Buffer.from(`${config.dfs.login}:${config.dfs.password}`).toString('base64')}`, 'Content-Type': 'application/json' }, body: JSON.stringify([body]), signal: AbortSignal.timeout(90_000) }).catch(() => { throw new HttpError(502, 'DataForSEO could not be reached.'); });
  const j: any = await r.json().catch(() => ({})), t = j.tasks?.[0]; if (r.status === 401) throw new HttpError(502, 'DataForSEO did not accept the login in .env.', 'DFS_KEY');
  if (!r.ok || (t?.status_code ?? j.status_code) !== 20000) throw new HttpError(502, `DataForSEO: ${t?.status_message ?? j.status_message ?? r.status}`); return t.result ?? [];
}
const place = (s: SiteDoc) => ({ location_code: (COUNTRIES[s.country] ?? COUNTRIES.IN)[1], language_code: s.language });
const kw = (x: any) => ({ phrase: x.keyword as string, volume: x.keyword_info?.search_volume ?? null, cpc: x.keyword_info?.cpc ?? null, competition: x.keyword_info?.competition_level ?? null, difficulty: x.keyword_properties?.keyword_difficulty ?? null, intent: x.search_intent_info?.main_intent ?? null });
export const ideas = async (s: SiteDoc, seeds: string[]) => ((await dfs('dataforseo_labs/google/keyword_ideas/live', { ...place(s), keywords: seeds, limit: 100, include_serp_info: false }))[0]?.items ?? []).map(kw);
export const overview = async (s: SiteDoc, keywords: string[]) => ((await dfs('dataforseo_labs/google/keyword_overview/live', { ...place(s), keywords }))[0]?.items ?? []).map(kw);
export async function serp(s: SiteDoc, phrase: string, depth = 50) {
  const items: any[] = (await dfs('serp/google/organic/live/advanced', { ...place(s), keyword: phrase, depth, device: 'mobile' }))[0]?.items ?? [];
  return items.filter((i) => i.type === 'organic').map((i) => ({ position: i.rank_group as number, url: i.url as string, domain: i.domain as string, title: i.title as string }));
}
export async function backlinkSummary(domain: string) {
  const [s, l] = await Promise.all([dfs('backlinks/summary/live', { target: domain, include_subdomains: true }), dfs('backlinks/backlinks/live', { target: domain, mode: 'one_per_domain', limit: 100, order_by: ['rank,desc'] })]), x = s[0] ?? {};
  return { rank: x.rank ?? null, backlinks: x.backlinks ?? 0, domains: x.referring_domains ?? 0, broken: x.broken_backlinks ?? 0, spam: x.backlinks_spam_score ?? null, list: (l[0]?.items ?? []).map((i: any) => ({ url: i.url_from, target: i.url_to, anchor: i.anchor ?? '', follow: Boolean(i.dofollow), rank: i.rank ?? null, firstSeen: i.first_seen ?? null })) };
}
export async function places(text: string, country: string) {
  if (!config.google.key) throw new HttpError(409, 'This needs GOOGLE_API_KEY in .env, with Places API (New) switched on.', 'NO_PLACES');
  const r = await fetch(`${config.google.places}/places:searchText`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': config.google.key, 'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.internationalPhoneNumber,places.websiteUri,places.rating,places.userRatingCount,places.googleMapsUri,places.primaryTypeDisplayName,places.businessStatus' }, body: JSON.stringify({ textQuery: text, regionCode: country, pageSize: 20 }), signal: AbortSignal.timeout(20_000) }).catch(() => { throw new HttpError(502, 'Google Places could not be reached.'); });
  const j: any = await r.json().catch(() => ({})); if (!r.ok) throw new HttpError(502, `Google Places: ${j.error?.message ?? r.status}`);
  return ((j.places ?? []) as any[]).map((p) => ({ id: p.id as string, name: p.displayName?.text as string, address: p.formattedAddress as string, phone: (p.nationalPhoneNumber ?? p.internationalPhoneNumber ?? null) as string | null, website: (p.websiteUri ?? null) as string | null, rating: (p.rating ?? null) as number | null, reviews: (p.userRatingCount ?? 0) as number, maps: p.googleMapsUri as string, type: p.primaryTypeDisplayName?.text as string | undefined, open: p.businessStatus === 'OPERATIONAL' }));
}

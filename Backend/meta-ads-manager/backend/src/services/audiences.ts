import { bad } from '../lib/http';
import { type Meta, MetaError } from '../meta/client';

export async function searchInterests(m: Meta, q: string) {
  const r = await m.get('search', { type: 'adinterest', q, limit: 25 });
  return (r.data ?? []).map((i: any) => ({ id: String(i.id), name: i.name as string, topic: i.topic as string | undefined, path: (i.path ?? []) as string[], low: i.audience_size_lower_bound as number, high: i.audience_size_upper_bound as number }));
}
export async function searchPlaces(m: Meta, q: string) {
  const r = await m.get('search', { type: 'adgeolocation', q, location_types: ['country', 'region', 'city'], limit: 25 });
  return (r.data ?? []).filter((g: any) => ['country', 'region', 'city'].includes(g.type)).map((g: any) => ({ type: g.type as 'country' | 'region' | 'city', key: String(g.type === 'country' ? g.country_code ?? g.key : g.key), name: g.name as string, region: g.region as string | undefined, country: (g.country_name ?? g.country_code) as string }));
}
/** Meta's own size estimate, as a range. Null means Meta would not give one. */
export async function reach(m: Meta, spec: object): Promise<{ low: number; high: number } | null> {
  const r = await m.get(`${m.account.id}/reachestimate`, { targeting_spec: spec }), d = Array.isArray(r.data) ? r.data[0] : r.data;
  const low = Number(d?.users_lower_bound), high = Number(d?.users_upper_bound);
  return Number.isFinite(low) && low >= 0 && high >= 0 ? { low, high } : null;
}
export async function customAudiences(m: Meta) {
  const list = await m.all(`${m.account.id}/customaudiences`, { fields: 'id,name,subtype,approximate_count_lower_bound,approximate_count_upper_bound,delivery_status,operation_status,time_created' });
  return list.map((a) => ({ id: a.id as string, name: a.name as string, type: a.subtype as string, low: a.approximate_count_lower_bound > 0 ? a.approximate_count_lower_bound as number : null, high: a.approximate_count_upper_bound > 0 ? a.approximate_count_upper_bound as number : null, ready: a.delivery_status?.code === 200, note: (a.delivery_status?.description ?? '') as string }));
}
/** Meta has no overlap endpoint. |A| + |B| - |A or B| gives an honest estimate from three of its size ranges. */
export async function overlap(m: Meta, a: string, b: string, country: string) {
  if (a === b) throw bad('Choose two different audiences.');
  const size = (ids: string[]) => reach(m, { geo_locations: { countries: [country] }, custom_audiences: ids.map((id) => ({ id })) });
  const [x, y, either] = await Promise.all([size([a]), size([b]), size([a, b])]);
  if (!x || !y || !either) return { available: false as const, reason: 'Meta does not share size estimates for at least one of these audiences.' };
  const mid = (r: { low: number; high: number }) => (r.low + r.high) / 2, small = Math.min(mid(x), mid(y));
  if (small <= 1000) return { available: false as const, reason: 'One of these audiences is too small for Meta to estimate.' };
  const shared = Math.max(0, Math.min(small, mid(x) + mid(y) - mid(either)));
  return { available: true as const, a: x, b: y, shared: Math.round(shared), percentOfSmaller: Math.round((shared / small) * 100) };
}
export type NewAudience = { kind: 'website' | 'page' | 'instagram' | 'lookalike'; name: string; days: number; sourceId?: string; percent?: number };
export function audienceSpec(a: NewAudience, src: { pixelId?: string | null; pageId?: string | null; instagramId?: string | null }) {
  if (a.kind === 'lookalike') {
    if (!a.sourceId) throw bad('Choose the audience to model the lookalike on.');
    // v27 rejects a country here. The ad set's own locations decide where it delivers.
    return { name: a.name, subtype: 'LOOKALIKE', origin_audience_id: a.sourceId, lookalike_spec: { type: 'similarity', ratio: (a.percent ?? 1) / 100 } };
  }
  const [id, type, event, what] = { website: [src.pixelId, 'pixel', null, 'Meta Pixel'], page: [src.pageId, 'page', 'page_engaged', 'Facebook Page'], instagram: [src.instagramId, 'ig_business', 'ig_business_profile_all', 'Instagram business account'] }[a.kind] as [string | null, string, string | null, string];
  if (!id) throw bad(`Choose a ${what} in Settings first.`);
  const max = a.kind === 'website' ? 180 : 730; if (a.days > max) throw bad(`Meta keeps this kind of audience for up to ${max} days.`);
  return {
    name: a.name, prefill: true,
    rule: { inclusions: { operator: 'or', rules: [{ event_sources: [{ id, type }], retention_seconds: a.days * 86400, filter: event ? { operator: 'and', filters: [{ field: 'event', operator: 'eq', value: event }] } : { operator: 'and', filters: [{ field: 'url', operator: 'i_contains', value: '' }] } }] } },
  };
}
export async function leadForms(m: Meta) {
  const page = m.conn.page?.id; if (!page) throw new MetaError('invalid', 'Choose a Facebook Page in Settings first.');
  const r = await m.asPage(page, `${page}/leadgen_forms`, { fields: 'id,name,status', limit: 100 }).catch((e) => { throw e instanceof MetaError && e.kind === 'permission' ? new MetaError('permission', 'Reading instant forms needs more permissions than your Meta app has. Add pages_manage_ads and leads_retrieval to the app, name them in META_EXTRA_SCOPES in .env, restart the agent and connect Facebook again.', e.meta) : e; });
  return (r.data ?? []).filter((f: any) => f.status === 'ACTIVE').map((f: any) => ({ id: f.id as string, name: f.name as string }));
}

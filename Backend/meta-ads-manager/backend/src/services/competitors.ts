import type { Meta } from '../meta/client';
import { MetaError } from '../meta/client';

/** The public page anyone can open. It shows every active ad, also in countries the API does not cover. */
export const libraryUrl = (q: string, country: string) => `https://www.facebook.com/ads/library/?${new URLSearchParams({ active_status: 'active', ad_type: 'all', country, q, search_type: 'keyword_unordered' })}`;
const COVERED = new Set('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE GB'.split(' '));
/**
 * Meta's Ad Library API returns ordinary commercial ads only where they reached the EU or UK. Elsewhere it holds
 * political and issue ads, so an empty answer for India does not mean the brand has no ads.
 */
export async function searchLibrary(m: Meta | null, q: string, country: string) {
  const out = { ads: [] as any[], url: libraryUrl(q, country), note: '' };
  if (!m) return { ...out, note: 'Connect Meta to search the Ad Library from here. You can already open the public Ad Library page.' };
  try {
    const r = await m.get('ads_archive', { search_terms: q.slice(0, 100), ad_reached_countries: [country], ad_type: 'ALL', ad_active_status: 'ALL', limit: 40, fields: 'id,page_id,page_name,ad_creative_bodies,ad_creative_link_titles,ad_creative_link_descriptions,ad_delivery_start_time,ad_delivery_stop_time,publisher_platforms,languages' });
    out.ads = (r.data ?? []).map((a: any) => ({ id: String(a.id), page: a.page_name, text: a.ad_creative_bodies?.[0] ?? '', title: a.ad_creative_link_titles?.[0] ?? '', description: a.ad_creative_link_descriptions?.[0] ?? '', started: a.ad_delivery_start_time, stopped: a.ad_delivery_stop_time ?? null, platforms: a.publisher_platforms ?? [], url: `https://www.facebook.com/ads/library/?id=${encodeURIComponent(a.id)}` }));
    if (!COVERED.has(country)) out.note = 'Meta\'s API only shares political and issue ads for this country. Open the Ad Library page to see the brand\'s ordinary ads, then paste their text or add screenshots below.';
    else if (!out.ads.length) out.note = 'The Ad Library API found no ads for this search.';
    return out;
  } catch (e) {
    if (!(e instanceof MetaError) || e.kind === 'token') throw e;
    return { ...out, note: `Meta did not allow Ad Library access for this sign-in. It requires confirming your identity at facebook.com/ID and accepting the Ad Library API terms. (${e.message}) The public page still works.` };
  }
}

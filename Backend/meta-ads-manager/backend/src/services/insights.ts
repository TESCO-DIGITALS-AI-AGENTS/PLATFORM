import type { Range } from '../lib/dates';
import type { Meta } from '../meta/client';

export type Level = 'account' | 'campaign' | 'adset' | 'ad';
export type Metrics = {
  spend: number; impressions: number; reach: number | null; frequency: number | null; linkClicks: number; ctr: number | null; cpc: number | null; cpm: number | null;
  leads: number; purchases: number; value: number; roas: number | null; results: number | null; resultType: string | null; costPerResult: number | null;
};
export type Row = Metrics & { id: string; name: string; campaignId?: string; campaign?: string; adsetId?: string; adset?: string; objective?: string; date?: string; segment?: Record<string, string> };

// Meta reports one conversion under several overlapping names. Only the first name present is used, so nothing is counted twice.
const LEADS = ['lead', 'onsite_conversion.lead_grouped', 'offsite_conversion.fb_pixel_lead', 'leadgen_grouped'];
const PURCHASES = ['omni_purchase', 'purchase', 'offsite_conversion.fb_pixel_purchase', 'onsite_web_purchase'];
const pick = (list: any[] | undefined, names: string[]) => { for (const n of names) { const a = list?.find((x) => x.action_type === n); if (a) return Number(a.value) || 0; } return 0; };
const ratio = (a: number, b: number, k = 1) => (b > 0 ? (a / b) * k : null);

const byObjective: Record<string, [string, (r: any) => number]> = {
  OUTCOME_LEADS: ['Leads', (r) => pick(r.actions, LEADS)], OUTCOME_SALES: ['Purchases', (r) => pick(r.actions, PURCHASES)],
  OUTCOME_TRAFFIC: ['Link clicks', (r) => Number(r.inline_link_clicks) || 0], OUTCOME_ENGAGEMENT: ['Post engagements', (r) => pick(r.actions, ['post_engagement'])],
  OUTCOME_AWARENESS: ['Reach', (r) => Number(r.reach) || 0], OUTCOME_APP_PROMOTION: ['App installs', (r) => pick(r.actions, ['omni_app_install', 'mobile_app_install'])],
};
// Meta names one kind of result in several ways. These are the ones people know under a simple name.
const KNOWN: [RegExp, string][] = [[/(^|[._])lead(gen)?(_grouped)?$|pixel_lead$/, 'Leads'], [/purchase$/, 'Purchases'], [/^link_click$/, 'Link clicks'], [/^landing_page_view$/, 'Landing page views'], [/^post_engagement$/, 'Post engagements'], [/app_install$/, 'App installs'], [/messaging_conversation_started/, 'Conversations started'], [/^reach$/, 'Reach'], [/thruplay/, 'ThruPlays']];
const tidy = (s: string) => { const raw = s.replace(/^(actions|conversions):/, ''), known = KNOWN.find(([re]) => re.test(raw)); if (known) return known[1]; const t = raw.replace(/^(onsite|offsite)_conversion\.(fb_pixel_)?/, '').replace(/[_.]/g, ' ').trim(); return t.charAt(0).toUpperCase() + t.slice(1); };

export function metrics(r: any): Metrics {
  const spend = Number(r.spend) || 0, impressions = Number(r.impressions) || 0, linkClicks = Number(r.inline_link_clicks) || 0;
  const purchases = pick(r.actions, PURCHASES), value = pick(r.action_values, PURCHASES);
  let results: number | null = null, resultType: string | null = null;
  // Meta's own "results" match Ads Manager. The objective is only a fallback for accounts that do not return them.
  const own = Array.isArray(r.results) ? r.results.find((x: any) => x?.values?.length) : null;
  if (own) { results = Number(own.values[0].value) || 0; resultType = tidy(String(own.indicator ?? 'Results')); }
  else if (r.objective && byObjective[r.objective]) { const [label, f] = byObjective[r.objective]; results = f(r); resultType = label; }
  return {
    spend, impressions, reach: r.reach === undefined ? null : Number(r.reach), frequency: r.reach ? ratio(impressions, Number(r.reach)) : null, linkClicks,
    ctr: ratio(linkClicks, impressions, 100), cpc: ratio(spend, linkClicks), cpm: ratio(spend, impressions, 1000),
    leads: pick(r.actions, LEADS), purchases, value, roas: purchases || value ? ratio(value, spend) : null,
    results, resultType, costPerResult: results === null ? null : ratio(spend, results),
  };
}
const BASE = ['spend', 'impressions', 'reach', 'inline_link_clicks', 'actions', 'action_values'];
const IDS: Record<Level, string[]> = {
  account: [], campaign: ['campaign_id', 'campaign_name', 'objective'], adset: ['campaign_id', 'campaign_name', 'adset_id', 'adset_name', 'objective'],
  ad: ['campaign_id', 'campaign_name', 'adset_id', 'adset_name', 'ad_id', 'ad_name', 'objective'],
};
export type Query = { level: Level; range: Range; breakdowns?: string[]; daily?: boolean; within?: { level: 'campaign' | 'adset' | 'ad'; ids: string[] }; max?: number };
export async function insights(m: Meta, q: Query): Promise<Row[]> {
  const plain = !q.breakdowns?.length && q.level !== 'account';
  const rows = await m.all(`${m.account.id}/insights`, {
    level: q.level, time_range: q.range, fields: [...IDS[q.level], ...BASE, ...(plain ? ['results'] : [])].join(','),
    breakdowns: q.breakdowns?.join(',') || undefined, time_increment: q.daily ? 1 : undefined, use_unified_attribution_setting: true,
    filtering: q.within ? [{ field: `${q.within.level}.id`, operator: 'IN', value: q.within.ids }] : undefined,
  }, q.max ?? 2000);
  return rows.map((r) => ({
    ...metrics(r), id: r[`${q.level}_id`] ?? m.account.id, name: r[`${q.level}_name`] ?? m.account.name, campaignId: r.campaign_id, campaign: r.campaign_name, adsetId: r.adset_id, adset: r.adset_name,
    objective: r.objective, date: q.daily ? r.date_start : undefined, segment: q.breakdowns?.length ? Object.fromEntries(q.breakdowns.map((b) => [b, String(r[b] ?? 'unknown')])) : undefined,
  }));
}
/** Account totals. Reach comes from Meta at account level because the same person can be in many campaigns. */
export async function totals(m: Meta, range: Range): Promise<Metrics & { empty: boolean }> {
  const [acc, camps] = await Promise.all([insights(m, { level: 'account', range }), insights(m, { level: 'campaign', range })]);
  const t = acc[0] ?? { ...metrics({}), reach: 0 };
  const spent = camps.filter((c) => c.spend > 0), types = new Set(spent.map((c) => c.resultType));
  // Adding leads to link clicks would be meaningless, so a combined cost per result needs one shared result type.
  const single = types.size === 1 && spent[0].resultType !== null && spent[0].resultType !== 'Reach';
  const results = single ? spent.reduce((s, c) => s + (c.results ?? 0), 0) : null;
  const { spend, impressions, reach, frequency, linkClicks, ctr, cpc, cpm, leads, purchases, value, roas } = t;
  return { spend, impressions, reach, frequency, linkClicks, ctr, cpc, cpm, leads, purchases, value, roas, results, resultType: single ? spent[0].resultType : types.size > 1 ? 'Mixed' : null, costPerResult: results ? spend / results : null, empty: !acc.length };
}
export const change = (now: number | null, before: number | null) => (now === null || before === null || before === 0 ? null : ((now - before) / before) * 100);

import { HttpError } from '../lib/http';
import { fromMinor } from '../lib/money';
import type { Meta } from '../meta/client';

const issues = (o: any): string[] => (o.issues_info ?? []).map((i: any) => i.error_message || i.error_summary).filter(Boolean);
const common = (o: any, cur: string) => ({
  id: o.id as string, name: o.name as string, status: o.status as string, effective: o.effective_status as string, daily: fromMinor(o.daily_budget || null, cur), lifetime: fromMinor(o.lifetime_budget || null, cur),
  start: (o.start_time ?? null) as string | null, end: (o.end_time ?? o.stop_time ?? null) as string | null, issues: issues(o),
});
const CAMPAIGN = 'id,name,objective,status,effective_status,daily_budget,lifetime_budget,start_time,stop_time,created_time,special_ad_categories,issues_info';
const ADSET = 'id,name,campaign_id,campaign{name,objective},status,effective_status,daily_budget,lifetime_budget,start_time,end_time,optimization_goal,destination_type,targeting,promoted_object,issues_info';
const AD = 'id,name,adset_id,campaign_id,campaign{name},adset{name},status,effective_status,issues_info,preview_shareable_link,creative{id,name,title,body,thumbnail_url,image_url,object_type,call_to_action_type}';

const campaign = (o: any, cur: string) => ({ ...common(o, cur), objective: o.objective as string, created: o.created_time as string, categories: (o.special_ad_categories ?? []) as string[] });
const adset = (o: any, cur: string) => ({ ...common(o, cur), campaignId: o.campaign_id as string, campaign: o.campaign?.name as string, objective: o.campaign?.objective as string, goal: o.optimization_goal as string, destination: o.destination_type as string, targeting: o.targeting, promoted: o.promoted_object });
const ad = (o: any, cur: string) => ({ ...common(o, cur), adsetId: o.adset_id as string, adset: o.adset?.name as string, campaignId: o.campaign_id as string, campaign: o.campaign?.name as string, preview: o.preview_shareable_link as string, creative: o.creative ? { id: o.creative.id, title: o.creative.title, body: o.creative.body, image: o.creative.image_url || o.creative.thumbnail_url, type: o.creative.object_type, cta: o.creative.call_to_action_type } : null });
export type Campaign = ReturnType<typeof campaign>; export type AdSet = ReturnType<typeof adset>; export type Ad = ReturnType<typeof ad>;

export const campaigns = async (m: Meta) => (await m.all(`${m.account.id}/campaigns`, { fields: CAMPAIGN })).map((o) => campaign(o, m.cur));
export const adsets = async (m: Meta, campaignId?: string) => (await m.all(`${campaignId ?? m.account.id}/adsets`, { fields: ADSET })).map((o) => adset(o, m.cur));
export const ads = async (m: Meta, parentId?: string) => (await m.all(`${parentId ?? m.account.id}/ads`, { fields: AD })).map((o) => ad(o, m.cur));

export type ObjLevel = 'campaign' | 'adset' | 'ad';
/** Reads one object and checks that it belongs to the selected ad account. */
export async function one(m: Meta, level: ObjLevel, id: string): Promise<Campaign & Partial<AdSet> & Partial<Ad>> {
  const o = await m.get(id, { fields: `account_id,${{ campaign: CAMPAIGN, adset: ADSET, ad: AD }[level]}` });
  if (`act_${o.account_id}` !== m.account.id) throw new HttpError(403, 'That item belongs to a different ad account.');
  return { campaign, adset, ad }[level](o, m.cur) as any;
}
/** What the account can spend per day right now: every active daily budget, wherever it is set. */
export async function dailyCommitment(m: Meta) {
  const [cs, as] = await Promise.all([campaigns(m), adsets(m)]);
  const live = new Map(cs.filter((c) => c.effective === 'ACTIVE').map((c) => [c.id, c]));
  return [...live.values()].reduce((s, c) => s + (c.daily ?? 0), 0) + as.filter((a) => a.effective === 'ACTIVE' && live.has(a.campaignId)).reduce((s, a) => s + (a.daily ?? 0), 0);
}

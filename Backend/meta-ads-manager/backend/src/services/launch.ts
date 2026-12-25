import { Draft, Media, type DraftDoc, type Uid } from '../db';
import { bad, HttpError, missing } from '../lib/http';
import type { Meta } from '../meta/client';
import { adsetSpec, type Assets, campaignSpec, creativeSpec, Plan, problems, type MediaRef } from '../meta/plan';
import { uploadToMeta } from './media';

export const assets = (m: Meta): Assets => ({ pageId: m.conn.page?.id, instagramId: m.conn.instagram?.id, instagramName: m.conn.instagram?.username, pixelId: m.conn.pixel?.id });
export async function draftOf(user: Uid, id: string) { const d = await Draft.findOne({ _id: id, user }); if (!d) throw missing('That draft no longer exists.'); return d; }
export async function planMedia(user: Uid, p: Plan) {
  const ids = p.variations.flatMap((v) => v.mediaId ?? []), docs = await Media.find({ _id: { $in: ids }, user });
  return new Map(docs.map((d) => [String(d._id), d]));
}
export async function checkPlan(m: Meta, user: Uid, raw: unknown) {
  const parsed = Plan.safeParse(raw);
  if (!parsed.success) return { plan: null, problems: parsed.error.issues.map((i) => `${i.path.join('.') || 'Plan'}: ${i.message}`) };
  const media = await planMedia(user, parsed.data);
  return { plan: parsed.data, problems: problems(parsed.data, assets(m), Object.fromEntries([...media].map(([k, d]) => [k, d.kind as 'image' | 'video']))) };
}
/**
 * Builds the campaign on Meta. The campaign stays paused until the very last step, so nothing can spend if a step fails.
 * Every ID is saved as soon as Meta returns it, so trying again continues instead of creating duplicates.
 */
export async function launch(m: Meta, draft: DraftDoc, activate: boolean) {
  const { plan, problems: wrong } = await checkPlan(m, draft.user, draft.plan);
  if (!plan || wrong.length) throw bad(wrong.join(' '));
  if (draft.accountId !== m.account.id) throw new HttpError(409, 'This draft was made for a different ad account.');
  const ids = { ads: {}, creatives: {}, ...(draft.metaIds as any) } as { campaign?: string; adset?: string; ads: Record<string, string>; creatives: Record<string, string>; live?: boolean };
  const keep = () => Draft.updateOne({ _id: draft._id }, { metaIds: ids });
  const a = assets(m), media = await planMedia(draft.user, plan), refs = new Map<string, MediaRef>();
  for (const [k, d] of media) refs.set(k, await uploadToMeta(m, d));
  if (!ids.campaign) { ids.campaign = (await m.post(`${m.account.id}/campaigns`, campaignSpec(plan))).id; await keep(); }
  if (!ids.adset) { ids.adset = (await m.post(`${m.account.id}/adsets`, adsetSpec(plan, a, ids.campaign!, m.cur))).id; await keep(); }
  for (const [i, v] of plan.variations.entries()) {
    if (!ids.creatives[i]) { ids.creatives[i] = (await m.post(`${m.account.id}/adcreatives`, creativeSpec(plan, v, a, refs.get(v.mediaId!)!))).id; await keep(); }
    if (!ids.ads[i]) { ids.ads[i] = (await m.post(`${m.account.id}/ads`, { name: v.name, adset_id: ids.adset, creative: { creative_id: ids.creatives[i] }, status: 'ACTIVE' })).id; await keep(); }
  }
  if (activate) { await m.post(ids.campaign!, { status: 'ACTIVE' }); ids.live = true; }
  await Draft.updateOne({ _id: draft._id }, { metaIds: ids, status: 'published' });
  return { campaignId: ids.campaign!, adsetId: ids.adset!, adIds: Object.values(ids.ads), live: activate };
}
export const FORMATS = { instagram_feed: 'INSTAGRAM_STANDARD', instagram_stories: 'INSTAGRAM_STORY', instagram_reels: 'INSTAGRAM_REELS', facebook_feed: 'MOBILE_FEED_STANDARD', facebook_stories: 'FACEBOOK_STORY_MOBILE', facebook_reels: 'FACEBOOK_REELS_MOBILE', facebook_marketplace: 'MARKETPLACE_MOBILE' } as const;
/** Meta's own rendering of the ad. Only accepted when the frame really points at Facebook. */
export async function preview(m: Meta, user: Uid, raw: unknown, index: number, format: keyof typeof FORMATS) {
  const plan = Plan.parse(raw), v = plan.variations[index]; if (!v?.mediaId) throw bad('Add an image or video to this ad first.');
  const d = (await planMedia(user, plan)).get(v.mediaId); if (!d) throw missing('That image or video no longer exists.');
  const r = await m.get(`${m.account.id}/generatepreviews`, { creative: creativeSpec(plan, v, assets(m), await uploadToMeta(m, d)), ad_format: FORMATS[format] });
  return frameOf(r.data?.[0]?.body);
}
export function frameOf(html: string | undefined) {
  const src = html?.match(/src="([^"]+)"/)?.[1]?.replace(/&amp;/g, '&');
  if (!src || !/(^|\.)facebook\.com$/.test(new URL(src).hostname) || !src.startsWith('https:')) throw new HttpError(502, 'Meta did not return a preview for this placement.');
  return { src, width: Number(html!.match(/width="(\d+)"/)?.[1]) || 320, height: Number(html!.match(/height="(\d+)"/)?.[1]) || 560 };
}

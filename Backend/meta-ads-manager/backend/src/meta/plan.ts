import { z } from 'zod';
import { toMinor } from '../lib/money';

export const OBJECTIVES = ['OUTCOME_AWARENESS', 'OUTCOME_TRAFFIC', 'OUTCOME_ENGAGEMENT', 'OUTCOME_LEADS', 'OUTCOME_APP_PROMOTION', 'OUTCOME_SALES'] as const;
type Need = 'page' | 'link' | 'pixel' | 'leadForm' | 'app' | 'video' | 'instagram';
type Goal = { objective: (typeof OBJECTIVES)[number]; label: string; optimize: string; destination?: string; needs: Need[] };
/** Every supported pairing of objective, destination and optimization goal, from Meta's outcome-driven objective table. */
export const GOALS = {
  awareness_reach: { objective: 'OUTCOME_AWARENESS', label: 'Reach as many people as possible', optimize: 'REACH', needs: ['page'] },
  awareness_impressions: { objective: 'OUTCOME_AWARENESS', label: 'Show ads as often as possible', optimize: 'IMPRESSIONS', needs: ['page'] },
  awareness_video: { objective: 'OUTCOME_AWARENESS', label: 'Get video views', optimize: 'THRUPLAY', needs: ['page', 'video'] },
  traffic_clicks: { objective: 'OUTCOME_TRAFFIC', label: 'Get link clicks', optimize: 'LINK_CLICKS', destination: 'WEBSITE', needs: ['page', 'link'] },
  traffic_page_views: { objective: 'OUTCOME_TRAFFIC', label: 'Get landing page views', optimize: 'LANDING_PAGE_VIEWS', destination: 'WEBSITE', needs: ['page', 'link'] },
  engagement_post: { objective: 'OUTCOME_ENGAGEMENT', label: 'Get likes, comments and shares', optimize: 'POST_ENGAGEMENT', destination: 'ON_POST', needs: ['page'] },
  engagement_video: { objective: 'OUTCOME_ENGAGEMENT', label: 'Get engaged video views', optimize: 'THRUPLAY', destination: 'ON_VIDEO', needs: ['page', 'video'] },
  engagement_messenger: { objective: 'OUTCOME_ENGAGEMENT', label: 'Start Messenger chats', optimize: 'CONVERSATIONS', destination: 'MESSENGER', needs: ['page'] },
  engagement_whatsapp: { objective: 'OUTCOME_ENGAGEMENT', label: 'Start WhatsApp chats', optimize: 'CONVERSATIONS', destination: 'WHATSAPP', needs: ['page'] },
  engagement_instagram: { objective: 'OUTCOME_ENGAGEMENT', label: 'Start Instagram chats', optimize: 'CONVERSATIONS', destination: 'INSTAGRAM_DIRECT', needs: ['page', 'instagram'] },
  leads_form: { objective: 'OUTCOME_LEADS', label: 'Collect leads with an instant form', optimize: 'LEAD_GENERATION', destination: 'ON_AD', needs: ['page', 'leadForm'] },
  leads_website: { objective: 'OUTCOME_LEADS', label: 'Collect leads on your website', optimize: 'OFFSITE_CONVERSIONS', destination: 'WEBSITE', needs: ['page', 'link', 'pixel'] },
  app_installs: { objective: 'OUTCOME_APP_PROMOTION', label: 'Get app installs', optimize: 'APP_INSTALLS', needs: ['page', 'app'] },
  sales_website: { objective: 'OUTCOME_SALES', label: 'Get purchases on your website', optimize: 'OFFSITE_CONVERSIONS', destination: 'WEBSITE', needs: ['page', 'link', 'pixel'] },
} satisfies Record<string, Goal>;
export type GoalKey = keyof typeof GOALS;
export const GOAL_KEYS = Object.keys(GOALS) as [GoalKey, ...GoalKey[]];

export const PLACEMENTS = {
  instagram_feed: ['instagram', 'stream', 'Instagram Feed'], instagram_stories: ['instagram', 'story', 'Instagram Stories'], instagram_reels: ['instagram', 'reels', 'Instagram Reels'],
  facebook_feed: ['facebook', 'feed', 'Facebook Feed'], facebook_stories: ['facebook', 'story', 'Facebook Stories'], facebook_reels: ['facebook', 'facebook_reels', 'Facebook Reels'], facebook_marketplace: ['facebook', 'marketplace', 'Facebook Marketplace'],
} as const;
export const PLACEMENT_KEYS = Object.keys(PLACEMENTS) as [keyof typeof PLACEMENTS, ...(keyof typeof PLACEMENTS)[]];
export const CTAS = ['LEARN_MORE', 'SHOP_NOW', 'SIGN_UP', 'BOOK_NOW', 'CONTACT_US', 'GET_OFFER', 'GET_QUOTE', 'ORDER_NOW', 'SUBSCRIBE', 'APPLY_NOW', 'DOWNLOAD', 'INSTALL_MOBILE_APP'] as const;
export const CATEGORIES = ['EMPLOYMENT', 'HOUSING', 'FINANCIAL_PRODUCTS_SERVICES', 'ISSUES_ELECTIONS_POLITICS', 'ONLINE_GAMBLING_AND_GAMING'] as const;

const id = z.string().regex(/^\d+$/), link = z.url({ protocol: /^https?$/ });
const named = z.object({ id, name: z.string() });
export const Audience = z.object({
  geo: z.array(z.object({ type: z.enum(['country', 'region', 'city']), key: z.string(), name: z.string(), radiusKm: z.number().min(17).max(80).optional() })).max(100),
  ageMin: z.number().int().min(18).max(65), ageMax: z.number().int().min(18).max(65), gender: z.enum(['all', 'male', 'female']),
  interests: z.array(named).max(100).default([]), include: z.array(named).max(50).default([]), exclude: z.array(named).max(50).default([]),
  // Meta may go beyond these settings when this is on.
  advantage: z.boolean().default(false),
});
export const Placements = z.object({ automatic: z.boolean(), list: z.array(z.enum(PLACEMENT_KEYS)).default([]) });
export const Budget = z.object({ type: z.enum(['daily', 'lifetime']), amount: z.number().positive().max(1e9) });
export const Schedule = z.object({ start: z.iso.datetime({ offset: true }).nullable(), end: z.iso.datetime({ offset: true }).nullable() });
export const Variation = z.object({ name: z.string().max(200), primaryText: z.string().max(5000), headline: z.string().max(255), description: z.string().max(255), mediaId: z.string().regex(/^[a-f0-9]{24}$/).nullable().default(null) });
export const Plan = z.object({
  name: z.string().trim().min(1).max(300), goal: z.enum(GOAL_KEYS), categories: z.array(z.enum(CATEGORIES)).default([]),
  budget: Budget, schedule: Schedule, audience: Audience, placements: Placements,
  link: link.nullable().default(null), cta: z.enum(CTAS), leadFormId: id.nullable().default(null), appId: id.nullable().default(null), appStoreUrl: link.nullable().default(null), advertiser: z.string().max(200).default(''),
  variations: z.array(Variation).min(1).max(10),
});
export type Plan = z.infer<typeof Plan>; export type Audience = z.infer<typeof Audience>;
export type Assets = { pageId?: string | null; instagramId?: string | null; instagramName?: string | null; pixelId?: string | null };
export type MediaRef = { kind: 'image' | 'video'; hash?: string; videoId?: string; thumbnail?: string };

const EU = new Set('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE'.split(' '));
/** Everything that would stop this plan from being published, in words the user can act on. */
export function problems(p: Plan, a: Assets, kinds: Record<string, 'image' | 'video'>) {
  const out: string[] = [], needs: Need[] = GOALS[p.goal].needs;
  if (!a.pageId) out.push('Choose a Facebook Page in Settings.');
  if (needs.includes('link') && !p.link) out.push('Add the website link people should land on.');
  if (needs.includes('pixel') && !a.pixelId) out.push('Choose a Meta Pixel in Settings. This goal needs one to count conversions.');
  if (needs.includes('leadForm') && !p.leadFormId) out.push('Choose the instant form that collects the leads.');
  if (needs.includes('app') && (!p.appId || !p.appStoreUrl)) out.push('Add the Meta app ID and the app store link.');
  if (needs.includes('instagram') && !a.instagramId) out.push('This Page has no Instagram business account linked to it.');
  if (!p.audience.geo.length) out.push('Add at least one location.');
  if (p.audience.ageMin > p.audience.ageMax) out.push('The youngest age is above the oldest age.');
  if (!p.placements.automatic && !p.placements.list.length) out.push('Choose at least one placement.');
  if ((p.placements.automatic || p.placements.list.some((x) => x.startsWith('instagram'))) && !a.instagramId && !p.placements.automatic) out.push('Instagram placements need an Instagram business account linked to the Page.');
  const { start, end } = p.schedule;
  if (p.budget.type === 'lifetime' && !end) out.push('A lifetime budget needs an end date.');
  if (end && new Date(end) <= new Date(start ?? Date.now())) out.push('The end date must be after the start date and in the future.');
  if (p.audience.geo.some((g) => g.type === 'country' && EU.has(g.key)) && !p.advertiser) out.push('Ads shown in the EU must name the advertiser. Fill in "Advertiser name".');
  p.variations.forEach((v, i) => {
    const kind = v.mediaId ? kinds[v.mediaId] : undefined, n = `Ad ${i + 1}`;
    if (!kind) out.push(`${n} needs an image or video.`);
    else if (needs.includes('video') && kind !== 'video') out.push(`${n} needs a video, because this goal counts video views.`);
    if (!v.primaryText.trim()) out.push(`${n} needs primary text.`);
  });
  return out;
}
export function targeting(a: Audience, pl: z.infer<typeof Placements>, storeUrl?: string | null) {
  const of = (t: string) => a.geo.filter((g) => g.type === t), t: Record<string, any> = { geo_locations: {} };
  if (of('country').length) t.geo_locations.countries = of('country').map((g) => g.key);
  if (of('region').length) t.geo_locations.regions = of('region').map((g) => ({ key: g.key }));
  if (of('city').length) t.geo_locations.cities = of('city').map((g) => ({ key: g.key, ...(g.radiusKm ? { radius: g.radiusKm, distance_unit: 'kilometer' } : {}) }));
  if (a.advantage) { t.age_min = Math.min(25, a.ageMin); t.age_max = 65; t.age_range = [a.ageMin, a.ageMax]; } else { t.age_min = a.ageMin; t.age_max = a.ageMax; }
  if (a.gender !== 'all') t.genders = [a.gender === 'male' ? 1 : 2];
  if (a.interests.length) t.flexible_spec = [{ interests: a.interests }];
  if (a.include.length) t.custom_audiences = a.include.map(({ id }) => ({ id }));
  if (a.exclude.length) t.excluded_custom_audiences = a.exclude.map(({ id }) => ({ id }));
  if (!pl.automatic) for (const k of pl.list) {
    const [platform, position] = PLACEMENTS[k], f = `${platform}_positions`;
    t.publisher_platforms = [...new Set([...(t.publisher_platforms ?? []), platform])]; (t[f] ??= []).push(position);
  }
  if (storeUrl) t.user_os = [/apple\.com/.test(storeUrl) ? 'iOS' : 'Android'];
  t.targeting_automation = { advantage_audience: a.advantage ? 1 : 0 };
  return t;
}
export const campaignSpec = (p: Plan) => ({
  name: p.name, objective: GOALS[p.goal].objective, special_ad_categories: p.categories, status: 'PAUSED',
  // The budget lives on the ad set, and Meta wants this answered explicitly in that case.
  is_adset_budget_sharing_enabled: false,
});
export function adsetSpec(p: Plan, a: Assets, campaignId: string, cur: string, name = `${p.name} | Ad set`) {
  const g: Goal = GOALS[p.goal], promoted: Record<string, string> =
    g.needs.includes('app') ? { application_id: p.appId!, object_store_url: p.appStoreUrl! }
    : g.needs.includes('pixel') ? { pixel_id: a.pixelId!, custom_event_type: g.objective === 'OUTCOME_SALES' ? 'PURCHASE' : 'LEAD' }
    : ['OUTCOME_AWARENESS'].includes(g.objective) || g.optimize === 'CONVERSATIONS' || g.needs.includes('leadForm') ? { page_id: a.pageId! } : {};
  return {
    name, campaign_id: campaignId, status: 'ACTIVE', billing_event: 'IMPRESSIONS', optimization_goal: g.optimize, bid_strategy: 'LOWEST_COST_WITHOUT_CAP', destination_type: g.destination,
    [p.budget.type === 'daily' ? 'daily_budget' : 'lifetime_budget']: toMinor(p.budget.amount, cur),
    start_time: p.schedule.start ?? undefined, end_time: p.schedule.end ?? undefined, targeting: targeting(p.audience, p.placements, g.needs.includes('app') ? p.appStoreUrl : null),
    promoted_object: Object.keys(promoted).length ? promoted : undefined, ...(p.advertiser ? { dsa_beneficiary: p.advertiser, dsa_payor: p.advertiser } : {}),
  };
}
export function creativeSpec(p: Pick<Plan, 'goal' | 'link' | 'cta' | 'leadFormId' | 'appStoreUrl'>, v: z.infer<typeof Variation>, a: Assets, media: MediaRef) {
  const g: Goal = GOALS[p.goal];
  const chat: Record<string, [string, string, string]> = {
    MESSENGER: ['MESSAGE_PAGE', 'MESSENGER', 'https://fb.com/messenger_doc/'], WHATSAPP: ['WHATSAPP_MESSAGE', 'WHATSAPP', 'https://api.whatsapp.com/send'], INSTAGRAM_DIRECT: ['INSTAGRAM_MESSAGE', 'INSTAGRAM_DIRECT', `https://www.instagram.com/${a.instagramName ?? ''}`],
  };
  let link = p.link, cta: { type: string; value: Record<string, string> } | undefined = p.link ? { type: p.cta, value: { link: p.link } } : undefined;
  const c = g.destination ? chat[g.destination] : undefined;
  if (c) { cta = { type: c[0], value: { app_destination: c[1] } }; link = c[2]; }
  else if (g.needs.includes('leadForm')) { link = 'http://fb.me/'; cta = { type: p.cta, value: { lead_gen_form_id: p.leadFormId! } }; }
  else if (g.needs.includes('app')) { link = p.appStoreUrl; cta = { type: 'INSTALL_MOBILE_APP', value: { link: p.appStoreUrl! } }; }
  const story: Record<string, any> = { page_id: a.pageId, ...(a.instagramId ? { instagram_user_id: a.instagramId } : {}) };
  if (media.kind === 'video') story.video_data = { video_id: media.videoId, image_url: media.thumbnail, message: v.primaryText, title: v.headline, link_description: v.description || undefined, call_to_action: cta };
  else if (link) story.link_data = { link, image_hash: media.hash, message: v.primaryText, name: v.headline, description: v.description || undefined, call_to_action: cta };
  else story.photo_data = { image_hash: media.hash, caption: v.primaryText };
  return {
    name: v.name, object_story_spec: story,
    // Keeps Meta from adding products to an ad the user approved without them (on by default since v27).
    degrees_of_freedom_spec: { creative_features_spec: { product_extensions: { enroll_status: 'OPT_OUT', action_metadata: { type: 'MANUAL' } } } },
  };
}

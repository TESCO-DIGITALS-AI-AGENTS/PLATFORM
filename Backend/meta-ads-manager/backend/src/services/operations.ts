import { z } from 'zod';
import { Action, Draft, log, User, type ActionDoc, type UserDoc, type Uid } from '../db';
import { bad, HttpError, missing } from '../lib/http';
import { money, toMinor } from '../lib/money';
import type { Meta } from '../meta/client';
import { adsetSpec, Audience, creativeSpec, CTAS, GOALS, GOAL_KEYS, Placements, PLACEMENTS, targeting } from '../meta/plan';
import { audienceSpec } from './audiences';
import { ads, adsets, dailyCommitment, one } from './campaigns';
import { assets, checkPlan, draftOf, launch } from './launch';
import { mediaOf, uploadToMeta } from './media';

type Line = { label: string; before?: string; after: string };
export type Preview = { title: string; lines: Line[]; warnings: string[]; risk: 'medium' | 'high' };
type Ctx = { m: Meta; user: UserDoc };
/** `guard` is what the preview was based on. If it is different when the action runs, the approval no longer fits and is refused. */
type Op<S extends z.ZodType> = {
  about: string; schema: S; target: (p: z.infer<S>) => string;
  preview: (c: Ctx, p: z.infer<S>) => Promise<Preview & { guard?: Record<string, unknown> }>;
  run: (c: Ctx, p: z.infer<S>) => Promise<Record<string, unknown>>;
};
const op = <S extends z.ZodType>(o: Op<S>) => o;
const id = z.string().regex(/^\d+$/), level = z.enum(['campaign', 'adset', 'ad']), when = z.iso.datetime({ offset: true });
const word = { campaign: 'campaign', adset: 'ad set', ad: 'ad' } as const;
const nice = (s: string | null | undefined) => (s ? new Date(s).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : 'none');
const title = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();
const VariationIn = z.object({ name: z.string().min(1).max(200), primaryText: z.string().min(1).max(5000), headline: z.string().max(255), description: z.string().max(255).default(''), mediaId: z.string().regex(/^[a-f0-9]{24}$/) });
const AdContent = z.object({ goal: z.enum(GOAL_KEYS), link: z.url({ protocol: /^https?$/ }).nullable().default(null), cta: z.enum(CTAS), leadFormId: id.nullable().default(null), appStoreUrl: z.url({ protocol: /^https?$/ }).nullable().default(null), ad: VariationIn });
const places = (p: z.infer<typeof Placements>) => (p.automatic ? 'Automatic (Advantage+)' : p.list.map((k) => PLACEMENTS[k][2]).join(', '));
const people = (a: Audience) => `${a.gender === 'all' ? 'All genders' : title(a.gender.toUpperCase())}, ${a.ageMin} to ${a.ageMax}${a.ageMax === 65 ? '+' : ''}`;
const audienceLines = (a: Audience): Line[] => [
  { label: 'Locations', after: a.geo.map((g) => g.name).join(', ') || 'none' }, { label: 'People', after: people(a) },
  ...(a.interests.length ? [{ label: 'Interests', after: a.interests.map((i) => i.name).join(', ') }] : []), ...(a.include.length ? [{ label: 'Audiences', after: a.include.map((i) => i.name).join(', ') }] : []), ...(a.exclude.length ? [{ label: 'Excluded', after: a.exclude.map((i) => i.name).join(', ') }] : []),
];
const BROADER = 'Advantage+ audience is on, so Meta may also show ads to people outside these settings.';
async function makeCreative({ m, user }: Ctx, p: z.infer<typeof AdContent>) {
  const ref = await uploadToMeta(m, await mediaOf(user._id, p.ad.mediaId));
  return (await m.post(`${m.account.id}/adcreatives`, creativeSpec(p, p.ad, assets(m), ref))).id as string;
}

export const OPS = {
  set_status: op({
    about: 'Pause or resume a campaign, ad set or ad.', schema: z.object({ level, id, status: z.enum(['ACTIVE', 'PAUSED']) }), target: (p) => p.id,
    async preview({ m }, p) {
      const o = await one(m, p.level, p.id); if (o.status === p.status) throw bad(`"${o.name}" is already ${p.status === 'ACTIVE' ? 'on' : 'paused'}.`);
      const on = p.status === 'ACTIVE';
      return { title: `${on ? 'Resume' : 'Pause'} ${word[p.level]} "${o.name}"`, lines: [{ label: 'Status', before: title(o.status), after: title(p.status) }, ...(on && (o.daily || o.lifetime) ? [{ label: 'Budget', after: o.daily ? `${money(o.daily, m.cur)} a day` : `${money(o.lifetime, m.cur)} in total` }] : [])], warnings: on ? ['This can start spending money as soon as Meta approves the ads.'] : [], risk: on ? 'high' : 'medium', guard: { status: o.status } };
    },
    async run({ m }, p) { await m.post(p.id, { status: p.status }); return { status: p.status }; },
  }),
  set_budget: op({
    about: 'Change the budget of a campaign or ad set. The amount is in the ad account currency, not cents or paise. Keep the budget type it already has.', schema: z.object({ level: z.enum(['campaign', 'adset']), id, type: z.enum(['daily', 'lifetime']), amount: z.number().positive().max(1e9) }), target: (p) => p.id,
    async preview({ m }, p) {
      const o = await one(m, p.level, p.id), now = p.type === 'daily' ? o.daily : o.lifetime;
      if (!now) throw bad(`"${o.name}" has no ${p.type} budget to change. ${p.level === 'campaign' ? 'Its budget is set on the ad sets.' : 'Its budget may be set on the campaign, or it uses the other budget type.'}`);
      if (toMinor(now, m.cur) === toMinor(p.amount, m.cur)) throw bad('That is already the budget.');
      const pct = ((p.amount - now) / now) * 100;
      return { title: `${pct > 0 ? 'Raise' : 'Lower'} the budget of "${o.name}"`, lines: [{ label: p.type === 'daily' ? 'Daily budget' : 'Lifetime budget', before: money(now, m.cur), after: money(p.amount, m.cur) }, { label: 'Change', after: `${pct > 0 ? '+' : ''}${pct.toFixed(0)}%` }],
        warnings: [...(pct > 20 ? ['Raising a budget by more than about 20% at once can restart Meta\'s learning phase.'] : []), ...(p.type === 'daily' ? ['Meta can spend above the daily budget on some days and balances it over the week.'] : [])], risk: pct > 0 ? 'high' : 'medium', guard: { budget: now } };
    },
    async run({ m }, p) { await m.post(p.id, { [`${p.type}_budget`]: toMinor(p.amount, m.cur) }); return { amount: p.amount }; },
  }),
  set_schedule: op({
    about: 'Change the start or end time of an ad set. Times are ISO 8601 with a UTC offset. Use null for "no end date".', schema: z.object({ id, start: when.optional(), end: when.nullable().optional() }).refine((p) => p.start !== undefined || p.end !== undefined, 'Give a start or an end.'), target: (p) => p.id,
    async preview({ m }, p) {
      const o = await one(m, 'adset', p.id);
      if (p.end === null && o.lifetime) throw bad('An ad set with a lifetime budget needs an end date.');
      if (p.end && new Date(p.end) <= new Date(Math.max(Date.now(), +new Date(p.start ?? o.start ?? 0)))) throw bad('The end must be in the future and after the start.');
      return { title: `Change the schedule of "${o.name}"`, lines: [...(p.start ? [{ label: 'Start', before: nice(o.start), after: nice(p.start) }] : []), ...(p.end !== undefined ? [{ label: 'End', before: nice(o.end), after: nice(p.end) }] : [])], warnings: p.end !== undefined && o.end && (!p.end || new Date(p.end) > new Date(o.end)) ? ['Running for longer means spending for longer.'] : [], risk: 'high', guard: { start: o.start, end: o.end } };
    },
    async run({ m }, p) { await m.post(p.id, { start_time: p.start, end_time: p.end === null ? 0 : p.end }); return {}; },
  }),
  rename: op({
    about: 'Rename a campaign, ad set or ad.', schema: z.object({ level, id, name: z.string().trim().min(1).max(300) }), target: (p) => p.id,
    async preview({ m }, p) { const o = await one(m, p.level, p.id); return { title: `Rename ${word[p.level]} "${o.name}"`, lines: [{ label: 'Name', before: o.name, after: p.name }], warnings: [], risk: 'medium', guard: { name: o.name } }; },
    async run({ m }, p) { await m.post(p.id, { name: p.name }); return {}; },
  }),
  update_targeting: op({
    about: 'Replace the audience and placements of an ad set. Location and interest keys must come from the search tools.', schema: z.object({ id, audience: Audience, placements: Placements }), target: (p) => p.id,
    async preview({ m }, p) {
      const o = await one(m, 'adset', p.id), t = o.targeting ?? {};
      if (!p.audience.geo.length || p.audience.ageMin > p.audience.ageMax) throw bad('Give at least one location and a valid age range.');
      if (!p.placements.automatic && !p.placements.list.length) throw bad('Choose at least one placement.');
      return { title: `Change the audience of "${o.name}"`, lines: [{ label: 'Ages', before: `${t.age_min ?? 18} to ${t.age_max ?? 65}`, after: `${p.audience.ageMin} to ${p.audience.ageMax}` }, ...audienceLines(p.audience), { label: 'Placements', after: places(p.placements) }], warnings: ['This replaces the whole audience and restarts Meta\'s learning phase.', ...(p.audience.advantage ? [BROADER] : [])], risk: 'high', guard: { targeting: JSON.stringify(t) } };
    },
    async run({ m }, p) { const os = (await one(m, 'adset', p.id)).targeting?.user_os; await m.post(p.id, { targeting: { ...targeting(p.audience, p.placements), ...(os ? { user_os: os } : {}) } }); return {}; },
  }),
  duplicate: op({
    about: 'Copy a campaign, ad set or ad with everything inside it. The copy is paused.', schema: z.object({ level, id }), target: (p) => p.id,
    async preview({ m }, p) {
      const o = await one(m, p.level, p.id), sets = p.level === 'campaign' ? (await adsets(m, p.id)).length : 0, n = p.level === 'ad' ? 0 : (await ads(m, p.id)).length;
      if (sets + n > 100) throw bad('This has more than 100 ad sets and ads. Duplicate it in Ads Manager instead.');
      return { title: `Duplicate ${word[p.level]} "${o.name}"`, lines: [{ label: 'Copies', after: [p.level === 'campaign' && `${sets} ad sets`, p.level !== 'ad' && `${n} ads`, p.level === 'ad' && '1 ad'].filter(Boolean).join(', ') }, { label: 'Status', after: 'Paused' }], warnings: [], risk: 'medium' };
    },
    async run({ m }, p) {
      // Copied level by level: Meta's one-call deep copy only accepts three children.
      const copy = async (from: string, params: object) => { const r = await m.post(`${from}/copies`, { status_option: 'PAUSED', rename_options: { rename_strategy: 'NO_RENAME' }, ...params }); return (r.copied_campaign_id ?? r.copied_adset_id ?? r.copied_ad_id ?? r.ad_object_ids?.[0]?.copied_id) as string; };
      const top = { rename_options: { rename_strategy: 'ONLY_TOP_LEVEL_RENAME', rename_suffix: ' - Copy' } };
      if (p.level === 'ad') return { id: await copy(p.id, top) };
      const withAds = async (from: string, to: string) => { for (const a of await ads(m, from)) await copy(a.id, { adset_id: to }); };
      if (p.level === 'adset') { const n = await copy(p.id, top); await withAds(p.id, n); return { id: n }; }
      const sets = await adsets(m, p.id), n = await copy(p.id, top);
      for (const s of sets) await withAds(s.id, await copy(s.id, { campaign_id: n }));
      return { id: n };
    },
  }),
  launch_draft: op({
    about: 'Create the campaign from a saved draft on Meta. With activate=false it is created paused; with activate=true it goes live.', schema: z.object({ draftId: z.string().regex(/^[a-f0-9]{24}$/), activate: z.boolean() }), target: (p) => p.draftId,
    async preview({ m, user }, p) {
      const d = await draftOf(user._id, p.draftId); if (d.status === 'published') throw bad('This draft has already been published.');
      if (d.accountId !== m.account.id) throw bad('This draft was made for a different ad account.');
      const { plan, problems } = await checkPlan(m, user._id, d.plan); if (!plan || problems.length) throw bad(problems.join(' '));
      const b = plan.budget;
      return {
        title: `${p.activate ? 'Publish' : 'Create (paused)'} "${plan.name}"`, risk: 'high', guard: { draft: d.updatedAt.toISOString(), page: m.conn.page?.id },
        lines: [{ label: 'Goal', after: `${GOALS[plan.goal].label} (${title(GOALS[plan.goal].objective.replace('OUTCOME_', '').replace('_', ' '))})` }, { label: 'Budget', after: `${money(b.amount, m.cur)} ${b.type === 'daily' ? 'a day' : 'in total'}` }, { label: 'Runs', after: `${plan.schedule.start ? nice(plan.schedule.start) : 'from publishing'} until ${plan.schedule.end ? nice(plan.schedule.end) : 'you stop it'}` },
          ...audienceLines(plan.audience), { label: 'Placements', after: places(plan.placements) }, { label: 'Ads', after: plan.variations.map((v) => v.name).join(', ') }, { label: 'Page', after: m.conn.page?.name ?? '' }, { label: 'Ad account', after: m.account.name }],
        warnings: [...(p.activate ? ['This starts spending money as soon as Meta approves the ads.'] : []), ...(plan.audience.advantage ? [BROADER] : []), ...(plan.categories.length ? [`Declared as a special ad category: ${plan.categories.join(', ').toLowerCase().replaceAll('_', ' ')}.`] : [])],
      };
    },
    async run({ m, user }, p) { return launch(m, await draftOf(user._id, p.draftId), p.activate); },
  }),
  create_adset: op({
    about: 'Add an ad set to an existing campaign. It is created paused.',
    schema: z.object({ campaignId: id, name: z.string().trim().min(1).max(300), goal: z.enum(GOAL_KEYS), budget: z.object({ type: z.enum(['daily', 'lifetime']), amount: z.number().positive().max(1e9) }), start: when.nullable().default(null), end: when.nullable().default(null), audience: Audience, placements: Placements, advertiser: z.string().max(200).default(''), appId: id.nullable().default(null), appStoreUrl: z.url({ protocol: /^https?$/ }).nullable().default(null) }), target: (p) => p.campaignId,
    async preview({ m }, p) {
      const c = await one(m, 'campaign', p.campaignId), needs: string[] = GOALS[p.goal].needs;
      if (c.objective !== GOALS[p.goal].objective) throw bad('That goal does not fit the campaign\'s objective.');
      if (c.daily || c.lifetime) throw bad(`"${c.name}" shares one budget across its ad sets. Add ad sets to it in Ads Manager.`);
      if (needs.includes('pixel') && !m.conn.pixel?.id) throw bad('Choose a Meta Pixel in Settings first.');
      if (needs.includes('app') && (!p.appId || !p.appStoreUrl)) throw bad('Add the Meta app ID and the app store link.');
      if (!m.conn.page?.id) throw bad('Choose a Facebook Page in Settings first.');
      if (!p.audience.geo.length || p.audience.ageMin > p.audience.ageMax) throw bad('Give at least one location and a valid age range.');
      if (p.budget.type === 'lifetime' && !p.end) throw bad('A lifetime budget needs an end date.');
      return { title: `Add ad set "${p.name}" to "${c.name}"`, lines: [{ label: 'Goal', after: GOALS[p.goal].label }, { label: 'Budget', after: `${money(p.budget.amount, m.cur)} ${p.budget.type === 'daily' ? 'a day' : 'in total'}` }, ...audienceLines(p.audience), { label: 'Placements', after: places(p.placements) }, { label: 'Status', after: 'Paused' }], warnings: p.audience.advantage ? [BROADER] : [], risk: 'medium' };
    },
    async run({ m }, p) {
      const spec = adsetSpec({ ...p, categories: [], schedule: { start: p.start, end: p.end }, link: null, cta: 'LEARN_MORE', leadFormId: null, variations: [] }, assets(m), p.campaignId, m.cur, p.name);
      return { id: (await m.post(`${m.account.id}/adsets`, { ...spec, status: 'PAUSED' })).id };
    },
  }),
  create_ad: op({
    about: 'Add an ad to an existing ad set. It is created paused.', schema: AdContent.extend({ adsetId: id }), target: (p) => p.adsetId,
    async preview({ m, user }, p) {
      const s = await one(m, 'adset', p.adsetId); await mediaOf(user._id, p.ad.mediaId); if (!m.conn.page?.id) throw bad('Choose a Facebook Page in Settings first.');
      return { title: `Add ad "${p.ad.name}" to "${s.name}"`, lines: [{ label: 'Primary text', after: p.ad.primaryText }, { label: 'Headline', after: p.ad.headline }, ...(p.link ? [{ label: 'Link', after: p.link }] : []), { label: 'Status', after: 'Paused' }], warnings: [], risk: 'medium' };
    },
    async run(c, p) { const creative = await makeCreative(c, p); return { id: (await c.m.post(`${c.m.account.id}/ads`, { name: p.ad.name, adset_id: p.adsetId, creative: { creative_id: creative }, status: 'PAUSED' })).id }; },
  }),
  replace_creative: op({
    about: 'Replace the text and image or video of an existing ad.', schema: AdContent.extend({ adId: id }), target: (p) => p.adId,
    async preview({ m, user }, p) {
      const a = await one(m, 'ad', p.adId); await mediaOf(user._id, p.ad.mediaId); if (!m.conn.page?.id) throw bad('Choose a Facebook Page in Settings first.');
      return { title: `Change the content of ad "${a.name}"`, lines: [{ label: 'Primary text', before: a.creative?.body ?? '', after: p.ad.primaryText }, { label: 'Headline', before: a.creative?.title ?? '', after: p.ad.headline }], warnings: ['Meta reviews the ad again, and its likes and comments stay with the old version.'], risk: 'high', guard: { creative: a.creative?.id } };
    },
    async run(c, p) { const creative = await makeCreative(c, p); await c.m.post(p.adId, { creative: { creative_id: creative } }); return { creative }; },
  }),
  create_audience: op({
    about: 'Create a retargeting audience (website visitors, Page or Instagram engagers) or a lookalike of an existing audience.',
    schema: z.object({ kind: z.enum(['website', 'page', 'instagram', 'lookalike']), name: z.string().trim().min(1).max(200), days: z.number().int().min(1).max(730).default(30), sourceId: id.optional(), percent: z.number().min(1).max(20).optional() }), target: (p) => p.name,
    async preview({ m }, p) {
      audienceSpec(p, assets(m));
      return { title: `Create audience "${p.name}"`, lines: [{ label: 'Based on', after: { website: `Website visitors in the last ${p.days} days`, page: `People who engaged with ${m.conn.page?.name} in the last ${p.days} days`, instagram: `People who engaged with @${m.conn.instagram?.username} in the last ${p.days} days`, lookalike: `The ${p.percent ?? 1}% of people most similar to the source audience` }[p.kind] }], warnings: [], risk: 'medium' };
    },
    async run({ m }, p) { return { id: (await m.post(`${m.account.id}/customaudiences`, audienceSpec(p, assets(m)))).id }; },
  }),
} as const;
export type OpKey = keyof typeof OPS;
export const OP_KEYS = Object.keys(OPS) as [OpKey, ...OpKey[]];
type Source = 'user' | 'ai' | 'automation';
const sameGuard = (a: unknown, b: unknown) => JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});

/**
 * Decides whether automation may run something without asking. The answer is no unless the user switched on that exact
 * permission and the change is inside the limits. Publishing, resuming and pausing whole campaigns always need approval.
 */
export async function mayRunAlone(c: Ctx, key: OpKey, params: any, guard: any): Promise<{ yes: boolean; why: string }> {
  const s = c.user.settings!, limits = s.limits!, allow = s.allow!, no = (why: string) => ({ yes: false, why });
  if (s.mode !== 'automation') return no('Automation mode is off.');
  const today = await Action.countDocuments({ user: c.user._id, auto: true, createdAt: { $gt: new Date(Date.now() - 864e5) } });
  if (today >= limits.maxActionsPerDay) return no(`The limit of ${limits.maxActionsPerDay} automatic changes a day is reached.`);
  if (key === 'set_status' && params.status === 'PAUSED' && params.level !== 'campaign') return allow.pause ? { yes: true, why: 'Pausing ad sets and ads is allowed.' } : no('Pausing without approval is not allowed in your settings.');
  if (key === 'set_budget' && params.type === 'daily') {
    const pct = ((params.amount - guard.budget) / guard.budget) * 100;
    if (Math.abs(pct) > limits.maxChangePct) return no(`The change is larger than your ${limits.maxChangePct}% limit.`);
    if (pct < 0) return allow.decrease ? { yes: true, why: 'Lowering budgets is allowed.' } : no('Lowering budgets without approval is not allowed in your settings.');
    if (!allow.increase) return no('Raising budgets without approval is not allowed in your settings.');
    if (!limits.maxDailyTotal) return no('Set a maximum daily spend before automation can raise budgets.');
    const total = (await dailyCommitment(c.m)) + params.amount - guard.budget;
    return total <= limits.maxDailyTotal ? { yes: true, why: 'Raising budgets is allowed and stays under your daily maximum.' } : no(`Active daily budgets would reach ${money(total, c.m.cur)}, above your maximum of ${money(limits.maxDailyTotal, c.m.cur)}.`);
  }
  return no('This kind of change always needs your approval.');
}
/** The single door to Meta for changes. Every change becomes a recorded action with a preview before anything happens. */
export async function submit(c: Ctx, input: { op: OpKey; params: unknown; source: Source; reason?: string }): Promise<ActionDoc> {
  const o = OPS[input.op] as unknown as Op<z.ZodType<any>>, parsed = o.schema.safeParse(input.params);
  if (!parsed.success) throw bad(parsed.error.issues.map((i) => `${i.path.join('.') || 'Request'}: ${i.message}`).join('; '));
  if (input.source !== 'user' && c.user.settings!.mode === 'manual') throw new HttpError(403, 'Manual mode is on, so the AI cannot prepare changes. The user can make this change in Campaign Manager or switch the mode in Settings.');
  const params = parsed.data, { guard, ...preview } = await o.preview(c, params), target = o.target(params);
  // Asking for the same thing again replaces the older request instead of piling up.
  await Action.updateMany({ user: c.user._id, status: 'pending', op: input.op, target }, { status: 'expired', error: 'Replaced by a newer request.' });
  const auto = input.source === 'user' ? { yes: false, why: '' } : await mayRunAlone(c, input.op, params, guard);
  if (input.source !== 'user' && !auto.yes && c.user.settings!.mode === 'automation') preview.warnings = [...preview.warnings, `Needs your approval: ${auto.why}`];
  const a = await Action.create({ user: c.user._id, accountId: c.m.account.id, op: input.op, params, target, source: input.source, reason: input.reason, preview, guard: JSON.parse(JSON.stringify(guard ?? {})), auto: auto.yes, expiresAt: new Date(Date.now() + 3 * 864e5) });
  if (input.source !== 'user') await log(c.user._id, input.source, 'proposal', `Proposed: ${preview.title}`, { accountId: c.m.account.id, detail: { reason: input.reason, action: a._id } });
  return auto.yes ? execute(c, String(a._id), input.source) : a;
}
export async function execute(c: Ctx, actionId: string, by: Source): Promise<ActionDoc> {
  // Moves pending to running in one step, so a double click can never run something twice.
  const a = await Action.findOneAndUpdate({ _id: actionId, user: c.user._id, status: 'pending' }, { status: 'running', decidedAt: new Date() }, { returnDocument: 'after' });
  if (!a) { const x = await Action.findOne({ _id: actionId, user: c.user._id }); if (!x) throw missing('That request no longer exists.'); throw new HttpError(409, `This request is already ${x.status}.`); }
  const o = OPS[a.op as OpKey] as unknown as Op<z.ZodType<any>>, name = (a.preview as Preview).title;
  const fail = async (message: string, status: string) => { a.status = status; a.error = message; await a.save(); await log(c.user._id, by, 'change', `${name}: ${message}`, { ok: false, accountId: a.accountId, detail: { action: a._id } }); };
  try {
    if (a.expiresAt! < new Date()) throw new HttpError(409, 'This request is more than three days old. Ask for it again.', 'STALE');
    if (a.accountId !== c.m.account.id) throw new HttpError(409, 'This request was made for a different ad account.', 'STALE');
    const { guard } = await o.preview(c, a.params);
    if (!sameGuard(guard, a.guard)) throw new HttpError(409, 'Something changed on Meta after this preview was made. Review it again before approving.', 'STALE');
    a.result = await o.run(c, a.params); a.status = 'done'; await a.save();
    await log(c.user._id, by, 'change', name, { accountId: a.accountId, detail: { action: a._id, op: a.op, params: a.params, result: a.result, reason: a.reason } });
    return a;
  } catch (e) {
    const known = e instanceof HttpError; if (!known) console.error('[action]', e);
    const partial = a.op === 'launch_draft' ? await Draft.findById(a.params.draftId) : null, made = (partial?.metaIds as any)?.campaign;
    await fail(`${known ? e.message : 'Something went wrong on the server.'}${made ? ' The unfinished campaign is paused on Meta. Publishing this draft again continues where it stopped.' : ''}`, (e as HttpError).code === 'STALE' ? 'expired' : 'failed');
    return a;
  }
}
export async function reject(user: UserDoc, actionId: string) {
  const a = await Action.findOneAndUpdate({ _id: actionId, user: user._id, status: 'pending' }, { status: 'rejected', decidedAt: new Date() }, { returnDocument: 'after' });
  if (!a) throw new HttpError(409, 'This request was already decided.');
  await log(user._id, 'user', 'proposal', `Declined: ${(a.preview as Preview).title}`, { accountId: a.accountId, detail: { action: a._id } });
  return a;
}
/** After a crash, "running" is unknown. Saying so is safer than running it again. */
export async function recoverActions() {
  await Action.updateMany({ status: 'running' }, { status: 'failed', error: 'The app stopped while this was running. Check Ads Manager to see whether it went through.' });
  await Action.updateMany({ status: 'pending', expiresAt: { $lt: new Date() } }, { status: 'expired' });
}
export const freshUser = async (id: Uid) => (await User.findById(id))!;

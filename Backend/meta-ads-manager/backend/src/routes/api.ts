import express, { Router, type Request } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { isValidObjectId } from 'mongoose';
import { z } from 'zod';
import { chat } from '../ai/agent';
import { makeBanner, makePhoto, photoReady, SIZES } from '../ai/banner';
import { aiReady } from '../ai/claude';
import { makeConcepts, planCampaign, researchAudience, studyCompetitor, TONES, writeCopy } from '../ai/generate';
import { config } from '../config';
import { Action, Analysis, Chat, Connection, Draft, log, Log, Media, Report, Saved } from '../db';
import { PRESETS, readRange } from '../lib/dates';
import { bad, HttpError, missing } from '../lib/http';
import { waitingInstagram } from '../instagram/items';
import { waitingLinkedIn } from '../linkedin/items';
import { metaFor } from '../meta/client';
import { describe, disconnect, metaReady, loginUrl, options, redirectUri, select } from '../meta/oauth';
import { Audience, GOALS, Placements, PLACEMENTS, targeting, Plan } from '../meta/plan';
import { customAudiences, leadForms, overlap, reach, searchInterests, searchPlaces } from '../services/audiences';
import { canSignUp, requireUser, signIn, signOut, signUp, whoIs } from '../services/auth';
import { ads, adsets, campaigns, dailyCommitment } from '../services/campaigns';
import { searchLibrary } from '../services/competitors';
import { insights, totals } from '../services/insights';
import { checkPlan, draftOf, FORMATS, preview } from '../services/launch';
import { fileOf, LIMIT, mediaOf, saveMedia } from '../services/media';
import { execute, OP_KEYS, reject, submit } from '../services/operations';
import { buildReport, excel, fileName, pdf, reportOf } from '../services/reports';
import { autopilot } from '../services/workers';
import { instagram } from './instagram';
import { linkedIn } from './linkedin';
import fs from 'node:fs/promises';

const parse = <S extends z.ZodType>(s: S, v: unknown): z.infer<S> => { const r = s.safeParse(v); if (!r.success) throw bad(r.error.issues.map((i) => `${i.path.join('.') || 'Request'}: ${i.message}`).join('; ')); return r.data; };
const idOf = (req: Request) => { const id = String(req.params.id); if (!isValidObjectId(id)) throw missing(); return id; };
const digits = z.string().regex(/^\d+$/), text = (max: number) => z.string().trim().max(max), day = z.iso.date();
const RangeQ = z.object({ preset: z.enum(PRESETS).optional(), since: day.optional(), until: day.optional() });

export const api = Router();
const guess = rateLimit({ windowMs: 10 * 60e3, limit: config.testing ? 1000 : 20, validate: { xForwardedForHeader: false },
  // On Render everyone arrives through the same proxies, so attempts are counted per email there.
  keyGenerator: (req) => (config.hosted ? `email:${String(req.body?.email ?? '').toLowerCase().slice(0, 200)}` : ipKeyGenerator(req.ip ?? '')), standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Wait ten minutes and try again.' } });
api.get('/auth/me', async (req, res) => { const u = await whoIs(req); res.json({ user: u && { email: u.email, name: u.name }, canSignUp: await canSignUp() }); });
api.post('/auth/signup', guess, async (req, res) => { const u = await signUp(res, parse(z.object({ email: z.email().max(200), name: text(80).min(1), password: z.string().min(10, 'Use at least 10 characters.').max(200) }), req.body)); res.json({ user: { email: u.email, name: u.name } }); });
api.post('/auth/signin', guess, async (req, res) => { const u = await signIn(res, parse(z.object({ email: z.string().max(200), password: z.string().max(200) }), req.body)); res.json({ user: { email: u.email, name: u.name } }); });
api.post('/auth/signout', async (req, res) => { await signOut(req, res); res.json({ ok: true }); });
api.use(requireUser);
const ai = rateLimit({ windowMs: 60e3, limit: config.testing ? 1000 : 20, keyGenerator: (req) => String(req.user._id), message: { error: 'That is a lot of AI requests in a minute. Wait a moment.' } });

// ---- LinkedIn has its own sign-in and approval list. It works without Meta.
api.use('/linkedin', linkedIn(ai));
// ---- Instagram content, and the person's own account to read results from. Nothing here can post: the person copies approved texts.
api.use('/instagram', instagram(ai));

// ---- Settings and connections
api.get('/status', async (req, res) => {
  const c = await Connection.findOne({ user: req.user._id });
  res.json({ meta: { appReady: metaReady(), redirectUri: redirectUri(), version: config.meta.version, ...describe(c) }, claude: { ready: aiReady(), model: config.claude.model }, images: { ready: photoReady(), model: config.openai.model }, settings: req.user.settings, pending: (await Action.countDocuments({ user: req.user._id, status: 'pending', expiresAt: { $gt: new Date() } })) + (await waitingLinkedIn(req.user._id)) + (await waitingInstagram(req.user._id)) });
});
api.get('/meta/login', async (req, res) => { res.json({ url: await loginUrl(req.user._id) }); });
api.get('/meta/options', async (req, res) => { res.json(await options(await metaFor(req.user._id))); });
api.post('/meta/select', async (req, res) => { res.json(describe(await select(req.user._id, parse(z.object({ businessId: z.string().optional(), accountId: z.string().regex(/^act_\d+$/).optional(), pageId: digits.optional(), pixelId: digits.optional() }), req.body)))); });
api.post('/meta/disconnect', async (req, res) => { await disconnect(req.user._id); res.json({ ok: true }); });
api.put('/settings', async (req, res) => {
  const b = parse(z.object({ mode: z.enum(['manual', 'assistant', 'automation']), limits: z.object({ maxDailyTotal: z.number().min(0).max(1e9), maxChangePct: z.number().int().min(1).max(50), maxActionsPerDay: z.number().int().min(0).max(50), minSpend: z.number().min(0).max(1e9) }), allow: z.object({ pause: z.boolean(), decrease: z.boolean(), increase: z.boolean() }), reports: z.object({ daily: z.boolean(), weekly: z.boolean(), monthly: z.boolean() }) }), req.body);
  const was = req.user.settings!.mode; req.user.set('settings', b); await req.user.save();
  await log(req.user._id, 'user', 'settings', was === b.mode ? 'Changed settings' : `Switched to ${b.mode} mode`, { detail: b }); res.json(b);
});

// ---- Dashboard and campaign data
api.get('/overview', async (req, res) => {
  const m = await metaFor(req.user._id), { range, before, preset } = readRange(parse(RangeQ, req.query), m.account.timezone);
  const [now, prev, daily, prevDaily, top] = await Promise.all([totals(m, range), totals(m, before), insights(m, { level: 'account', range, daily: true }), insights(m, { level: 'account', range: before, daily: true }), insights(m, { level: 'campaign', range })]);
  res.json({ account: m.account, range, before, preset, now, prev, daily, prevDaily, top: top.sort((a, b) => b.spend - a.spend).slice(0, 8) });
});
api.get('/campaigns', async (req, res) => { const m = await metaFor(req.user._id), { range } = readRange(parse(RangeQ, req.query), m.account.timezone), [items, rows, committed] = await Promise.all([campaigns(m), insights(m, { level: 'campaign', range }), dailyCommitment(m)]); res.json({ items, rows, range, currency: m.cur, committed }); });
api.get('/adsets', async (req, res) => { const m = await metaFor(req.user._id), q = parse(RangeQ.extend({ parent: digits.optional() }), req.query), { range } = readRange(q, m.account.timezone), [items, rows] = await Promise.all([adsets(m, q.parent), insights(m, { level: 'adset', range, within: q.parent ? { level: 'campaign', ids: [q.parent] } : undefined })]); res.json({ items, rows, range, currency: m.cur }); });
api.get('/ads', async (req, res) => { const m = await metaFor(req.user._id), q = parse(RangeQ.extend({ parent: digits.optional() }), req.query), { range } = readRange(q, m.account.timezone), [items, rows] = await Promise.all([ads(m, q.parent), insights(m, { level: 'ad', range, within: q.parent ? { level: 'adset', ids: [q.parent] } : undefined })]); res.json({ items, rows, range, currency: m.cur }); });
const SPLITS = { age_gender: ['age', 'gender'], region: ['region'], placement: ['publisher_platform', 'platform_position'], device: ['device_platform'] } as const;
api.get('/breakdown', async (req, res) => { const m = await metaFor(req.user._id), q = parse(RangeQ.extend({ by: z.enum(['age_gender', 'region', 'placement', 'device']) }), req.query), { range } = readRange(q, m.account.timezone); res.json({ range, currency: m.cur, rows: (await insights(m, { level: 'account', range, breakdowns: [...SPLITS[q.by]] })).sort((a, b) => b.spend - a.spend) }); });

// ---- Changes: preview first, approve second
api.get('/actions', async (req, res) => { const pending = req.query.status === 'pending'; res.json(await Action.find({ user: req.user._id, ...(pending ? { status: 'pending', expiresAt: { $gt: new Date() } } : {}) }).sort({ _id: -1 }).limit(100).select('-guard')); });
api.get('/actions/:id', async (req, res) => { const a = await Action.findOne({ _id: idOf(req), user: req.user._id }).select('-guard'); if (!a) throw missing(); res.json(a); });
api.get('/pending', async (req, res) => { res.json({ count: (await Action.countDocuments({ user: req.user._id, status: 'pending', expiresAt: { $gt: new Date() } })) + (await waitingLinkedIn(req.user._id)) + (await waitingInstagram(req.user._id)) }); });
api.post('/actions', async (req, res) => { const b = parse(z.object({ op: z.enum(OP_KEYS), params: z.unknown(), reason: text(1000).optional() }), req.body); res.json(await submit({ m: await metaFor(req.user._id), user: req.user }, { ...b, params: b.params, source: 'user' })); });
api.post('/actions/:id/approve', async (req, res) => { res.json(await execute({ m: await metaFor(req.user._id), user: req.user }, idOf(req), 'user')); });
api.post('/actions/:id/reject', async (req, res) => { res.json(await reject(req.user, idOf(req))); });

// ---- Campaign builder
api.get('/goals', (_req, res) => { res.json({ goals: GOALS, placements: PLACEMENTS }); });
api.get('/drafts', async (req, res) => { res.json(await Draft.find({ user: req.user._id }).sort({ updatedAt: -1 }).limit(50).select('prompt status plan.name plan.goal plan.budget updatedAt metaIds accountId')); });
api.post('/drafts', ai, async (req, res) => {
  const b = parse(z.object({ prompt: text(4000).min(10, 'Describe the campaign in a sentence or two.') }), req.body), m = await metaFor(req.user._id), { plan, advice } = await planCampaign(m, b.prompt);
  const d = await Draft.create({ user: req.user._id, accountId: m.account.id, prompt: b.prompt, plan, advice }); await log(req.user._id, 'ai', 'draft', `Drafted campaign "${plan.name}"`, { accountId: m.account.id }); res.json(d);
});
/** An empty plan, for building a campaign by hand without AI. */
api.post('/drafts/blank', async (req, res) => {
  const m = await metaFor(req.user._id), plan = { name: 'New campaign', goal: 'traffic_clicks', categories: [], budget: { type: 'daily', amount: 500 }, schedule: { start: null, end: null }, audience: { geo: [], ageMin: 18, ageMax: 65, gender: 'all', interests: [], include: [], exclude: [], advantage: false }, placements: { automatic: true, list: [] }, link: null, cta: 'LEARN_MORE', leadFormId: null, appId: null, appStoreUrl: null, advertiser: '', variations: [{ name: 'Ad 1', primaryText: '', headline: '', description: '', mediaId: null }] };
  res.json(await Draft.create({ user: req.user._id, accountId: m.account.id, prompt: '', plan, advice: null }));
});
api.get('/drafts/:id', async (req, res) => { const d = await draftOf(req.user._id, idOf(req)), m = await metaFor(req.user._id); res.json({ draft: d, currency: m.cur, problems: (await checkPlan(m, req.user._id, d.plan)).problems }); });
api.put('/drafts/:id', async (req, res) => {
  const d = await draftOf(req.user._id, idOf(req)); if (d.status === 'published') throw bad('A published draft cannot be edited. Change the campaign in Campaign Manager.');
  if ((d.metaIds as any)?.campaign) throw bad('This draft is partly on Meta already, so its settings are fixed. Publish it again to continue where it stopped.');
  const plan = parse(Plan, req.body); d.plan = plan; d.markModified('plan'); await d.save();
  res.json({ draft: d, problems: (await checkPlan(await metaFor(req.user._id), req.user._id, plan)).problems });
});
api.post('/drafts/:id/preview', async (req, res) => { const d = await draftOf(req.user._id, idOf(req)), b = parse(z.object({ ad: z.number().int().min(0).max(9), placement: z.enum(Object.keys(FORMATS) as [keyof typeof FORMATS]) }), req.body); res.json(await preview(await metaFor(req.user._id), req.user._id, d.plan, b.ad, b.placement)); });
api.get('/leadforms', async (req, res) => { res.json(await leadForms(await metaFor(req.user._id))); });

// ---- Audiences
const Q = z.object({ q: text(100).min(2) });
api.get('/search/interests', async (req, res) => { res.json(await searchInterests(await metaFor(req.user._id), parse(Q, req.query).q)); });
api.get('/search/places', async (req, res) => { res.json(await searchPlaces(await metaFor(req.user._id), parse(Q, req.query).q)); });
api.post('/reach', async (req, res) => { const b = parse(z.object({ audience: Audience, placements: Placements }), req.body); res.json(await reach(await metaFor(req.user._id), targeting(b.audience, b.placements))); });
api.get('/audiences', async (req, res) => { res.json(await customAudiences(await metaFor(req.user._id))); });
api.post('/audiences/overlap', async (req, res) => { const b = parse(z.object({ a: digits, b: digits, country: z.string().regex(/^[A-Z]{2}$/) }), req.body); res.json(await overlap(await metaFor(req.user._id), b.a, b.b, b.country)); });
api.post('/audiences/research', ai, async (req, res) => { const b = parse(z.object({ product: text(2000).min(5), location: text(200).optional() }), req.body), output = await researchAudience(await metaFor(req.user._id), b); res.json(await Saved.create({ user: req.user._id, kind: 'audience', input: b, output })); });

// ---- Copy, concepts, creatives
api.get('/saved/:kind', async (req, res) => { res.json(await Saved.find({ user: req.user._id, kind: parse(z.enum(['copy', 'concept', 'audience', 'competitor']), req.params.kind) }).sort({ _id: -1 }).limit(30)); });
api.post('/copy', ai, async (req, res) => { const b = parse(z.object({ product: text(3000).min(5), audience: text(500).optional(), offer: text(500).optional(), language: text(50).optional(), tone: z.enum(TONES), count: z.number().int().min(1).max(8) }), req.body); res.json(await Saved.create({ user: req.user._id, kind: 'copy', input: b, output: await writeCopy(b) })); });
api.post('/concepts', ai, async (req, res) => { const b = parse(z.object({ product: text(3000).min(5), audience: text(500).optional(), style: text(500).optional() }), req.body); res.json(await Saved.create({ user: req.user._id, kind: 'concept', input: b, output: await makeConcepts(b) })); });
api.get('/media', async (req, res) => { res.json(await Media.find({ user: req.user._id }).sort({ _id: -1 }).limit(200).select('-svg -file -uploads')); });
api.post('/media', express.raw({ type: () => true, limit: LIMIT.video }), async (req, res) => { if (!Buffer.isBuffer(req.body)) throw bad('Choose a file.'); const { _id, kind, name, width, height } = await saveMedia(req.user._id, req.body, { name: String(req.query.name ?? 'Upload'), source: 'upload' }); res.json({ _id, kind, name, width, height }); });
api.get('/media/:id/file', async (req, res) => { const d = await mediaOf(req.user._id, idOf(req)); res.setHeader('Cache-Control', 'private, max-age=86400'); res.type(d.mime!); if (req.query.download) res.attachment(`${d.name!.replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 60) || 'creative'}.${d.file!.split('.').pop()}`); res.sendFile(fileOf(d), { dotfiles: 'allow', cacheControl: false }); });
const Make = z.object({ brief: text(3000).min(5), text: text(300).optional(), colors: text(200).optional(), ratio: z.enum(Object.keys(SIZES) as [keyof typeof SIZES]), photoId: z.string().refine(isValidObjectId).nullable().optional(), engine: z.enum(['banner', 'photo']) });
api.post('/creatives', ai, async (req, res) => {
  const b = parse(Make, req.body), photo = b.photoId ? await mediaOf(req.user._id, b.photoId) : undefined; if (photo && photo.kind !== 'image') throw bad('Use a photo, not a video.');
  const d = b.engine === 'banner' ? await makeBanner(req.user._id, { ...b, photo }) : await makePhoto(req.user._id, { prompt: b.brief, ratio: b.ratio, photo });
  await log(req.user._id, 'ai', 'creative', `Created "${d.name}"`); res.json({ _id: d._id, name: d.name });
});

// ---- Competitors
api.get('/competitors/ads', async (req, res) => { const q = parse(z.object({ q: text(100).min(2), country: z.string().regex(/^[A-Z]{2}$/) }), req.query), m = await metaFor(req.user._id).catch(() => null); res.json(await searchLibrary(m, q.q, q.country)); });
api.post('/competitors/analyse', ai, async (req, res) => {
  const b = parse(z.object({ brand: text(100).min(2), country: text(60).min(2), mine: text(1500).optional(), ads: z.array(text(4000)).max(40).default([]), web: z.boolean().default(true), imageIds: z.array(z.string().refine(isValidObjectId)).max(6).default([]) }), req.body);
  const images = await Promise.all(b.imageIds.map(async (id) => { const d = await mediaOf(req.user._id, id); if (d.kind !== 'image') throw bad('Use screenshots, not videos.'); return { mime: d.mime!, data: (await fs.readFile(fileOf(d))).toString('base64') }; }));
  const output = await studyCompetitor({ ...b, ads: b.ads.filter(Boolean), images }); if (!output.analysis) throw new HttpError(422, 'Nothing public was found for this brand. Paste some of their ads or add screenshots.');
  res.json(await Saved.create({ user: req.user._id, kind: 'competitor', input: { brand: b.brand, country: b.country, ads: b.ads.length, screenshots: images.length, web: b.web }, output }));
});

// ---- Optimizer, reports, log
api.get('/analysis', async (req, res) => { const m = await metaFor(req.user._id); res.json((await Analysis.findOne({ user: req.user._id, accountId: m.account.id }).sort({ _id: -1 }))?.result ?? null); });
api.post('/analysis', async (req, res) => { res.json(await autopilot(await metaFor(req.user._id), req.user)); });
api.get('/reports', async (req, res) => { res.json(await Report.find({ user: req.user._id }).sort({ until: -1, _id: -1 }).limit(100).select('kind since until accountName auto createdAt')); });
api.post('/reports', ai, async (req, res) => { const b = parse(z.object({ kind: z.enum(['daily', 'weekly', 'monthly']) }), req.body); res.json(await buildReport(await metaFor(req.user._id), req.user, b.kind)); });
api.get('/reports/:id', async (req, res) => { res.json(await reportOf(req.user, idOf(req))); });
api.get('/reports/:id/pdf', async (req, res) => { const r = await reportOf(req.user, idOf(req)); res.attachment(fileName(r, 'pdf')).type('pdf').send(await pdf(r)); });
api.get('/reports/:id/xlsx', async (req, res) => { const r = await reportOf(req.user, idOf(req)); res.attachment(fileName(r, 'xlsx')).type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(await excel(r)); });
api.get('/log', async (req, res) => { const q = parse(z.object({ actor: z.enum(['user', 'ai', 'automation', 'system']).optional() }), req.query); res.json(await Log.find({ user: req.user._id, ...(q.actor ? { actor: q.actor } : {}) }).sort({ _id: -1 }).limit(200)); });

// ---- Assistant
api.get('/chats', async (req, res) => { res.json(await Chat.find({ user: req.user._id }).sort({ updatedAt: -1 }).limit(50).select('title updatedAt')); });
api.post('/chats', async (req, res) => { const c = await Chat.create({ user: req.user._id, title: 'New chat' }); res.json({ _id: c._id, title: c.title, view: [] }); });
api.get('/chats/:id', async (req, res) => { const c = await Chat.findOne({ _id: idOf(req), user: req.user._id }).select('-history'); if (!c) throw missing('That chat no longer exists.'); res.json(c); });
api.post('/chats/:id/messages', ai, async (req, res) => {
  const { text: t } = parse(z.object({ text: text(8000).min(1) }), req.body), id = idOf(req); if (!(await Chat.exists({ _id: id, user: req.user._id }))) throw missing('That chat no longer exists.');
  if (!aiReady()) throw new HttpError(503, 'The Claude API key is not set. Add ANTHROPIC_API_KEY to .env and restart the app.', 'AI_NOT_READY');
  const stop = new AbortController(); res.on('close', () => { if (!res.writableEnded) stop.abort(); });
  const send = (e: object) => { if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' }); if (!res.writableEnded && !res.destroyed) res.write(`data: ${JSON.stringify(e)}\n\n`); };
  const beat = setInterval(() => { if (res.headersSent && !res.destroyed) res.write(': keep\n\n'); }, 15e3);
  try { await chat(req.user, id, t, send, stop.signal); send({ type: 'end' }); } finally { clearInterval(beat); } res.end();
});

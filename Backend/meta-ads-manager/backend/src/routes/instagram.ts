import { Router, type Request, type RequestHandler } from 'express';
import { isValidObjectId } from 'mongoose';
import { z } from 'zod';
import { InstagramConnection, InstagramItem, InstagramVoice, log, Saved, type Uid } from '../db';
import { describeInstagram, instagramDisconnect, instagramLogin, syncInstagram } from '../instagram/client';
import { approveItem, edit, itemOf, markPosted, removeItem, returnItem, submitItem } from '../instagram/items';
import { review, SKILLS, VOICE, voiceFrom, type Ctx, type Voice } from '../instagram/skills';
import { blockers, checkCaption, HOOKS, humanScore, KINDS, LIMITS, prose, scoreHook, stock, type PostNumbers } from '../instagram/tools';
import { bad, missing } from '../lib/http';
import { format } from '../linkedin/text';

const parse = <S extends z.ZodType>(s: S, v: unknown): z.infer<S> => { const r = s.safeParse(v); if (!r.success) throw bad(r.error.issues.map((i) => `${i.path.length ? `${i.path.join('.')}: ` : ''}${i.message}`).join('; ')); return r.data; };
const idOf = (req: Request) => { const id = String(req.params.id); if (!isValidObjectId(id)) throw missing(); return id; };
const text = (max: number) => z.string().trim().max(max), day = z.iso.date(), Clock = z.union([z.literal(''), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time such as 19:30.')]);
const InstagramUrl = z.string().trim().max(1000).refine((u) => { try { const x = new URL(u); return x.protocol === 'https:' && /(^|\.)instagram\.com$/.test(x.hostname); } catch { return false; } }, 'Paste a link that starts with https://www.instagram.com');
const skillOf = (req: Request) => SKILLS.find((x) => x.key === req.params.skill) ?? (() => { throw missing('That skill does not exist.'); })();
const voiceOf = async (user: Uid) => { const p: any = await InstagramVoice.findOne({ user }).lean(); return Object.fromEntries(VOICE.map((k) => [k, p?.[k] ?? ''])) as Voice; };
const FORMAT: Record<string, string> = { reel: 'Reel', carousel: 'Carousel', caption: 'Post', story: 'Story' };

/** What the skills learn from each other: the last trend search, the last audit, recent topics and entered results. */
async function contextOf(user: Uid): Promise<Ctx> {
  const last = (k: string) => Saved.findOne({ user, kind: `instagram_${k}` }).sort({ _id: -1 }).lean() as Promise<any>;
  // Posts of an account that was connected earlier must not be mixed with this one's.
  const mine = await InstagramConnection.findOne({ user }).select('accountId'), own = mine ? { account: { $in: [null, mine.accountId] } } : {};
  const [voice, viral, audit, recent, posted] = await Promise.all([voiceOf(user), last('viral'), last('audit'), InstagramItem.find({ user, topic: { $nin: [null, ''] }, updatedAt: { $gt: new Date(Date.now() - 14 * 864e5) } }).sort({ updatedAt: -1 }).limit(20).select('topic').lean(), InstagramItem.find({ user, status: 'posted', metrics: { $exists: true }, ...own }).sort({ postedAt: -1 }).limit(100).lean()]);
  const evidence = [...(viral ? [`In the niche: ${viral.output.headline} ${viral.output.patterns.map((p: any) => p.pattern).join('; ')}`] : []), ...(audit ? [`On this account: ${audit.output.headline} Do more: ${audit.output.doMore.join('; ')}. Stop: ${audit.output.stop.join('; ')}`] : [])].join('\n').slice(0, 4000);
  const posts: PostNumbers[] = (posted as any[]).map((p) => ({ title: p.hook || p.topic || p.text.replace(/^SCRIPT\n/, '').split('\n')[0].slice(0, 160), format: FORMAT[p.kind] ?? 'Post', date: p.postedAt?.toISOString().slice(0, 10) ?? null, ...p.metrics }));
  return { voice, evidence, recent: recent.map((x) => x.topic!), posts };
}

export function instagram(ai: RequestHandler) {
  const r = Router();
  r.get('/', async (req, res) => {
    const user = req.user._id, [voice, c, counts] = await Promise.all([voiceOf(user), InstagramConnection.findOne({ user }), InstagramItem.aggregate([{ $match: { user } }, { $group: { _id: '$status', n: { $sum: 1 } } }])]);
    res.json({ voice, connection: describeInstagram(c), counts: Object.fromEntries(counts.map((x) => [x._id, x.n])), hooks: HOOKS, limits: LIMITS, skills: SKILLS.map(({ key, name, summary }) => ({ key, name, summary })) });
  });
  r.get('/login', async (req, res) => { res.json({ url: await instagramLogin(req.user._id) }); });
  r.post('/disconnect', async (req, res) => { await instagramDisconnect(req.user._id); res.json({ ok: true }); });
  r.post('/sync', async (req, res) => { res.json(await syncInstagram(req.user._id)); });
  r.put('/voice', async (req, res) => {
    const big = new Set(['samples', 'proof', 'positions', 'offLimits', 'does', 'audience', 'sells', 'sound', 'use', 'avoid', 'keywordSends']), b = parse(z.object(Object.fromEntries(VOICE.map((k) => [k, k === 'pace' ? z.string().trim().regex(/^(|\d{2,3})$/, 'Use a number such as 165.') : text(k === 'samples' ? 12000 : big.has(k) ? 3000 : 300)]))), req.body);
    await InstagramVoice.updateOne({ user: req.user._id }, { $set: b }, { upsert: true }); await log(req.user._id, 'user', 'instagram', 'Saved the Instagram voice'); res.json(b);
  });
  r.post('/voice/read', ai, async (req, res) => { res.json(await voiceFrom(parse(z.object({ samples: text(12000).min(80, 'Paste two or three of your own captions or scripts first.') }), req.body).samples)); });

  // ---- The 13 skills
  r.post('/run/:skill', ai, async (req, res) => {
    const s = skillOf(req), d = parse(s.input, req.body), output = await s.run(d, await contextOf(req.user._id));
    await log(req.user._id, 'ai', 'instagram', `Used ${s.name}`); res.json(await Saved.create({ user: req.user._id, kind: `instagram_${s.key}`, input: d, output }));
  });
  r.get('/saved/:skill', async (req, res) => { res.json(await Saved.find({ user: req.user._id, kind: `instagram_${skillOf(req).key}` }).sort({ _id: -1 }).limit(20)); });
  /** The checks that need no AI, for the counters beside the editor. */
  r.post('/measure', async (req, res) => {
    const b = parse(z.object({ text: z.string().max(20000), kind: z.enum(KINDS) }), req.body), h = humanScore(prose(b.kind, b.text)), known = review(b.text, { voice: await voiceOf(req.user._id) }, '');
    res.json({ characters: b.text.length, limit: LIMITS[b.kind], human: h && { score: h.score, verdict: h.verdict }, stock: stock(b.text), avoided: known.avoided, blockers: blockers(b.kind, b.text), checks: b.kind === 'caption' ? checkCaption(b.text).checks : [] });
  });
  r.post('/hooks', (req, res) => { const b = parse(z.object({ lines: z.array(text(300)).min(1).max(20) }), req.body); res.json(b.lines.filter(Boolean).map((hook) => ({ hook, rating: scoreHook(hook) })).sort((a, c) => (c.rating?.score ?? -1) - (a.rating?.score ?? -1))); });

  // ---- Calendar, drafts and approval
  const Fields = z.object({ text: z.string().max(10000).transform(format), topic: text(300), hook: text(500), type: text(100), plannedFor: day.nullable(), time: Clock, plan: z.object({ hookId: z.number().int().nullable(), hook: text(1000), keyMessage: text(2000), cta: text(1000), why: text(2000), quote: text(2000) }).partial(), context: text(20000) }).partial();
  r.get('/items', async (req, res) => {
    const q = parse(z.object({ status: z.string().regex(/^[a-z,]+$/).optional(), from: day.optional(), to: day.optional() }), req.query);
    const where: any = { user: req.user._id, ...(q.status ? { status: { $in: q.status.split(',') } } : {}), ...(q.from || q.to ? { plannedFor: { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) } } : {}) };
    res.json(await InstagramItem.find(where).sort(q.from ? { plannedFor: 1, time: 1 } : { updatedAt: -1 }).limit(200).select('-approvedHash'));
  });
  /** With "submit", a text that has nothing missing goes straight to the approval list. */
  r.post('/items', async (req, res) => {
    const { submit, ...b } = parse(Fields.extend({ kind: z.enum(KINDS), submit: z.boolean().default(false) }), req.body), i = await InstagramItem.create({ ...b, user: req.user._id, status: b.text ? 'draft' : 'idea' });
    res.json(submit && !blockers(b.kind, i.text).length ? await submitItem(i) : i);
  });
  /** Puts a planned or repurposed week into the calendar. Pressing it twice adds nothing twice. */
  r.post('/calendar', async (req, res) => {
    const b = parse(z.object({ planId: z.string().refine(isValidObjectId) }), req.body), user = req.user._id, p: any = await Saved.findOne({ _id: b.planId, user, kind: { $in: ['instagram_plan', 'instagram_repurpose'] } }); if (!p) throw missing('That plan no longer exists.');
    const posts = (p.output.posts as any[]).map((x, n) => ({ x, source: `${p._id}:${n}` })), there = new Set((await InstagramItem.find({ user, source: { $in: posts.map((y) => y.source) } }).select('source')).map((y) => y.source)), add = posts.filter((y) => !there.has(y.source));
    await InstagramItem.insertMany(add.map(({ x, source }) => ({ user, source, kind: x.format, status: 'idea', topic: x.topic, hook: x.hook, type: x.type, plannedFor: x.date, time: x.time, plan: { hookId: x.hookId, hook: x.hook, keyMessage: x.keyMessage, cta: x.cta, why: x.why, quote: x.quote } })));
    if (add.length) await log(user, 'user', 'instagram', `Added ${add.length} planned posts to the Instagram calendar`); res.json({ added: add.length, kept: posts.length - add.length });
  });
  r.get('/items/:id', async (req, res) => { res.json(await itemOf(req.user._id, idOf(req))); });
  r.put('/items/:id', async (req, res) => { res.json(await edit(await itemOf(req.user._id, idOf(req)), parse(Fields, req.body))); });
  r.delete('/items/:id', async (req, res) => { await removeItem(await itemOf(req.user._id, idOf(req))); res.json({ ok: true }); });
  r.post('/items/:id/submit', async (req, res) => { res.json(await submitItem(await itemOf(req.user._id, idOf(req)))); });
  r.post('/items/:id/approve', async (req, res) => { res.json(await approveItem(await itemOf(req.user._id, idOf(req)), parse(z.object({ text: z.string().max(10000) }), req.body).text)); });
  r.post('/items/:id/return', async (req, res) => { res.json(await returnItem(await itemOf(req.user._id, idOf(req)))); });
  r.post('/items/:id/posted', async (req, res) => { const b = parse(z.object({ url: z.union([z.literal(''), InstagramUrl]).optional() }), req.body); res.json(await markPosted(await itemOf(req.user._id, idOf(req)), b.url)); });
  // ---- Results, for people who copy them from Instagram Insights themselves
  const n = z.number().int().min(0).max(1e10), Metrics = z.object({ views: n, reach: n.nullable(), likes: n.nullable(), comments: n.nullable(), saves: n.nullable(), shares: n.nullable(), follows: n.nullable() });
  r.put('/items/:id/metrics', async (req, res) => { const i = await itemOf(req.user._id, idOf(req)); if (i.status !== 'posted' || !(i.kind in FORMAT)) throw bad('Results belong to posts that are on Instagram.'); i.metrics = parse(Metrics, req.body); await i.save(); res.json(i); });
  return r;
}

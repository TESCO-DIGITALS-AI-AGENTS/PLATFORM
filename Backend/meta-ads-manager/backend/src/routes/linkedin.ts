import { Router, type Request, type RequestHandler } from 'express';
import { isValidObjectId } from 'mongoose';
import { z } from 'zod';
import { LinkedInConnection, LinkedInItem, LinkedInProfile, log, Saved, type LinkedInItemDoc, type Uid } from '../db';
import { bad, missing } from '../lib/http';
import { describeLinkedIn, linkedInDisconnect, linkedInLogin } from '../linkedin/client';
import { approveItem, edit, itemOf, markPosted, notPosted, publishItem, removeItem, returnItem, saveChecked, submitItem } from '../linkedin/items';
import { fill, growthReview, HOOKS, OBJECTIVES, performance, SKILLS, WEEK, type Profile } from '../linkedin/skills';
import { blockers, format, LIMITS, measure } from '../linkedin/text';

const parse = <S extends z.ZodType>(s: S, v: unknown): z.infer<S> => { const r = s.safeParse(v); if (!r.success) throw bad(r.error.issues.map((i) => `${i.path.length ? `${i.path.join('.')}: ` : ''}${i.message}`).join('; ')); return r.data; };
const idOf = (req: Request) => { const id = String(req.params.id); if (!isValidObjectId(id)) throw missing(); return id; };
const text = (max: number) => z.string().trim().max(max), day = z.iso.date();
const PROFILE = ['name', 'background', 'company', 'industry', 'audience', 'expertise', 'style', 'sample', 'objective', 'language'] as const;
const LinkedInUrl = z.string().trim().max(1000).refine((u) => { try { const x = new URL(u); return x.protocol === 'https:' && /(^|\.)(linkedin\.com|lnkd\.in)$/.test(x.hostname); } catch { return false; } }, 'Paste a link that starts with https://www.linkedin.com');
const profileOf = async (user: Uid) => { const p: any = await LinkedInProfile.findOne({ user }).lean(); return { profile: Object.fromEntries(PROFILE.map((k) => [k, p?.[k] ?? ''])) as Profile, templates: (p?.templates ?? {}) as Record<string, string> }; };
const skillOf = (req: Request) => SKILLS.find((x) => x.key === req.params.skill) ?? (() => { throw missing('That skill does not exist.'); })();

export function linkedIn(ai: RequestHandler) {
  const r = Router();
  r.get('/', async (req, res) => {
    const user = req.user._id, [{ profile, templates }, c, counts] = await Promise.all([profileOf(user), LinkedInConnection.findOne({ user }), LinkedInItem.aggregate([{ $match: { user } }, { $group: { _id: '$status', n: { $sum: 1 } } }])]);
    res.json({ profile, connection: describeLinkedIn(c), counts: Object.fromEntries(counts.map((x) => [x._id, x.n])), hooks: HOOKS, week: WEEK, objectives: OBJECTIVES, limits: LIMITS, skills: SKILLS.map(({ key, name, summary, template }) => ({ key, name, summary, template: templates[key] ?? template, original: template, own: key in templates })) });
  });
  r.get('/login', async (req, res) => { res.json({ url: await linkedInLogin(req.user._id) }); });
  r.post('/disconnect', async (req, res) => { await linkedInDisconnect(req.user._id); res.json({ ok: true }); });
  r.put('/profile', async (req, res) => {
    const b = parse(z.object({ name: text(100), background: text(1500), company: text(1000), industry: text(200), audience: text(600), expertise: text(1000), style: text(1000), sample: text(4000), objective: text(300), language: text(50) }), req.body);
    await LinkedInProfile.updateOne({ user: req.user._id }, { $set: b }, { upsert: true }); await log(req.user._id, 'user', 'linkedin', 'Saved the LinkedIn profile details'); res.json(b);
  });
  /** null puts the original template back. */
  r.put('/templates/:skill', async (req, res) => {
    const s = skillOf(req), b = parse(z.object({ template: text(6000).min(20, 'The template is too short.').nullable() }), req.body), at = `templates.${s.key}`;
    await LinkedInProfile.updateOne({ user: req.user._id }, b.template === null || b.template === s.template ? { $unset: { [at]: 1 } } : { $set: { [at]: b.template } }, { upsert: true }); res.json({ ok: true });
  });

  // ---- The 11 skills
  r.post('/run/:skill', ai, async (req, res) => {
    const s = skillOf(req), d: any = parse(s.input, req.body), user = req.user._id, { profile, templates } = await profileOf(user), c = { profile, prompt: (details: string) => fill(templates[s.key] ?? s.template, profile, details) };
    let item: LinkedInItemDoc | null = null;
    if (s.key === 'publish' && d.itemId) { if (!isValidObjectId(d.itemId)) throw missing(); item = await itemOf(user, d.itemId); if (item.kind !== 'post') throw bad('Only posts are prepared here.'); item = await edit(item, { text: d.text }); }
    const output: any = s.key === 'growth' ? await growthReview(d, c, await LinkedInItem.find({ user, kind: 'post', status: 'published', metrics: { $exists: true } }).sort({ publishedAt: -1 }).limit(100)) : await s.run(d, c);
    if (s.key === 'publish') {
      const checks = { confirm: output.confirm, warnings: output.warnings, firstComment: output.firstComment, visual: output.visual }, one = await saveChecked(item ?? await LinkedInItem.create({ user, kind: 'post', text: output.text }), output.text, checks);
      output.itemId = one._id; output.status = one.status;
    }
    await log(user, 'ai', 'linkedin', `Used ${s.name}`); res.json(await Saved.create({ user, kind: `linkedin_${s.key}`, input: d, output }));
  });
  r.get('/saved/:skill', async (req, res) => { res.json(await Saved.find({ user: req.user._id, kind: `linkedin_${skillOf(req).key}` }).sort({ _id: -1 }).limit(20)); });
  /** The checks that need no AI, for the counters beside the editor. */
  r.post('/measure', (req, res) => { const b = parse(z.object({ text: z.string().max(20000), kind: z.enum(['post', 'comment', 'reply']).default('post') }), req.body); res.json({ ...measure(b.text), blockers: blockers(b.kind, b.text) }); });

  // ---- Calendar, drafts, approval and publishing
  const Fields = z.object({ text: z.string().max(10000).transform(format), topic: text(300), type: text(100), plannedFor: day.nullable(), time: z.union([z.literal(''), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time such as 09:00.')]), plan: z.object({ format: text(300), hook: text(1000), keyMessage: text(2000), cta: text(1000), why: text(2000) }).partial(), context: text(10000) }).partial();
  r.get('/items', async (req, res) => {
    const q = parse(z.object({ status: z.string().regex(/^[a-z,]+$/).optional(), from: day.optional(), to: day.optional() }), req.query);
    const where: any = { user: req.user._id, ...(q.status ? { status: { $in: q.status.split(',') } } : {}), ...(q.from || q.to ? { plannedFor: { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) } } : {}) };
    res.json(await LinkedInItem.find(where).sort(q.from ? { plannedFor: 1, time: 1 } : { updatedAt: -1 }).limit(200).select('-approvedHash'));
  });
  r.post('/items', async (req, res) => {
    const b = parse(Fields.extend({ kind: z.enum(['post', 'comment', 'reply']) }), req.body), i = await LinkedInItem.create({ ...b, user: req.user._id, status: b.text ? 'draft' : 'idea' });
    // Comments and replies have no later writing step, so they go straight to the approval list when nothing is missing.
    res.json(b.kind !== 'post' && !blockers(b.kind, i.text).length ? await submitItem(i) : i);
  });
  /** Puts a planned week into the calendar. Days that already hold something keep it. */
  r.post('/calendar', async (req, res) => {
    const b = parse(z.object({ planId: z.string().refine(isValidObjectId) }), req.body), p: any = await Saved.findOne({ _id: b.planId, user: req.user._id, kind: 'linkedin_plan' }); if (!p) throw missing('That plan no longer exists.');
    const days = p.output.days as any[], taken = new Set((await LinkedInItem.find({ user: req.user._id, kind: 'post', plannedFor: { $in: days.map((d) => d.date) } }).select('plannedFor')).map((x) => x.plannedFor)), free = days.filter((d) => !taken.has(d.date));
    await LinkedInItem.insertMany(free.map((d) => ({ user: req.user._id, kind: 'post', status: 'idea', topic: d.topic, type: d.type, plannedFor: d.date, time: /^([01]\d|2[0-3]):[0-5]\d$/.test(d.time) ? d.time : '', plan: { format: d.format, hook: d.hook, keyMessage: d.keyMessage, cta: d.cta, why: d.why } })));
    if (free.length) await log(req.user._id, 'user', 'linkedin', `Added ${free.length} planned posts to the calendar`); res.json({ added: free.length, kept: days.length - free.length });
  });
  r.get('/items/:id', async (req, res) => { res.json(await itemOf(req.user._id, idOf(req))); });
  r.put('/items/:id', async (req, res) => { res.json(await edit(await itemOf(req.user._id, idOf(req)), parse(Fields, req.body))); });
  r.delete('/items/:id', async (req, res) => { await removeItem(await itemOf(req.user._id, idOf(req))); res.json({ ok: true }); });
  r.post('/items/:id/submit', async (req, res) => { res.json(await submitItem(await itemOf(req.user._id, idOf(req)))); });
  r.post('/items/:id/approve', async (req, res) => { res.json(await approveItem(await itemOf(req.user._id, idOf(req)), parse(z.object({ text: z.string().max(10000) }), req.body).text)); });
  r.post('/items/:id/return', async (req, res) => { res.json(await returnItem(await itemOf(req.user._id, idOf(req)))); });
  r.post('/items/:id/publish', async (req, res) => { res.json(await publishItem(await itemOf(req.user._id, idOf(req)))); });
  r.post('/items/:id/posted', async (req, res) => { const b = parse(z.object({ url: z.union([z.literal(''), LinkedInUrl]).optional() }), req.body); res.json(await markPosted(await itemOf(req.user._id, idOf(req)), b.url)); });
  r.post('/items/:id/not-posted', async (req, res) => { res.json(await notPosted(await itemOf(req.user._id, idOf(req)))); });

  // ---- Results. LinkedIn shares them with approved partners only, so the person copies them from the post.
  const n = z.number().int().min(0).max(1e9), Metrics = z.object({ impressions: n, reactions: n, comments: n, reposts: n });
  r.put('/items/:id/metrics', async (req, res) => { const i = await itemOf(req.user._id, idOf(req)); if (i.kind !== 'post' || i.status !== 'published') throw bad('Results belong to published posts.'); i.metrics = { ...parse(Metrics, req.body), at: new Date() }; await i.save(); res.json(i); });
  /** A post from before this app was used. */
  r.post('/past', async (req, res) => { const b = parse(z.object({ text: text(LIMITS.post).min(10, 'Paste the text of the post.'), type: text(100).optional(), date: day.refine((d) => Date.parse(d) <= Date.now() + 864e5, 'Use a date that has passed.'), metrics: Metrics }), req.body); res.json(await LinkedInItem.create({ user: req.user._id, kind: 'post', status: 'published', via: 'past', text: b.text, type: b.type, publishedAt: new Date(`${b.date}T12:00:00Z`), metrics: { ...b.metrics, at: new Date() } })); });
  r.get('/performance', async (req, res) => { res.json(performance(await LinkedInItem.find({ user: req.user._id, kind: 'post', status: 'published', metrics: { $exists: true } }).sort({ publishedAt: -1 }).limit(100))); });
  return r;
}

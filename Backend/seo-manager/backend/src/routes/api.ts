import { Router, type Request } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { isValidObjectId } from 'mongoose';
import { z } from 'zod';
import { aiReady } from '../ai/claude';
import { keywordIdeas, writeArticle } from '../ai/generate';
import { config } from '../config';
import { Audit, Backlink, Keyword, log, Log, Rank, Report, Saved, Site, Speed, Task, type ReportDoc, type SiteDoc } from '../db';
import { analytics, openings, properties, searchPerformance } from '../google/data';
import { describe, disconnect, loginUrl } from '../google/oauth';
import { bad, HttpError, missing } from '../lib/http';
import { startAudit } from '../services/audit';
import { canSignUp, requireUser, signIn, signOut, signUp, whoIs } from '../services/auth';
import { get, publicUrl, sameSite } from '../services/crawler';
import { backlinkSummary, COUNTRIES, ideas, marketReady, overview, serp } from '../services/market';
import { buildReport, excel, pdf } from '../services/reports';
import { runSpeed } from '../services/speed';
import { checkBacklinks, competitor, local, onPage, rankTable, readRanks, refreshTasks } from '../services/studies';

const parse = <S extends z.ZodType>(s: S, v: unknown): z.infer<S> => { const r = s.safeParse(v); if (!r.success) throw bad(r.error.issues.map((i) => `${i.path.join('.') || 'Request'}: ${i.message}`).join('; ')); return r.data; };
const T = (max: number) => z.string().trim().max(max), id = (v: unknown) => { if (typeof v !== 'string' || !isValidObjectId(v)) throw missing(); return v; };
const address = (raw: string) => (/^https?:\/\//i.test(raw) ? raw : `https://${raw}`), yes = z.boolean().default(false), days = (q: any) => z.coerce.number().int().min(7).max(180).catch(28).parse(q.days);
export const api = Router();
const guess = rateLimit({ windowMs: 10 * 60e3, limit: config.testing ? 1000 : 20, validate: { xForwardedForHeader: false },
  // On Render everyone arrives through the same proxies, so attempts are counted per email there.
  keyGenerator: (req) => (config.hosted ? `email:${String(req.body?.email ?? '').toLowerCase().slice(0, 200)}` : ipKeyGenerator(req.ip ?? '')), standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Wait ten minutes and try again.' } });
api.get('/auth/me', async (req, res) => { const u = await whoIs(req); res.json({ user: u && { email: u.email, name: u.name }, canSignUp: await canSignUp() }); });
api.post('/auth/signup', guess, async (req, res) => { const u = await signUp(res, parse(z.object({ email: z.email().max(200), name: T(80).min(1), password: z.string().min(10, 'Use at least 10 characters.').max(200) }), req.body)); res.json({ user: { email: u.email, name: u.name } }); });
api.post('/auth/signin', guess, async (req, res) => { const u = await signIn(res, parse(z.object({ email: z.string().max(200), password: z.string().max(200) }), req.body)); res.json({ user: { email: u.email, name: u.name } }); });
api.post('/auth/signout', async (req, res) => { await signOut(req, res); res.json({ ok: true }); });
api.use(requireUser);
const heavy = rateLimit({ windowMs: 60e3, limit: config.testing ? 1000 : 15, keyGenerator: (req) => String(req.user._id), message: { error: 'That is a lot of requests in a minute. Wait a moment.' } });

api.get('/status', async (req, res) => { res.json({ google: await describe(req.user._id), claude: { ready: aiReady(), model: config.claude.model }, market: { ready: marketReady() }, countries: Object.fromEntries(Object.entries(COUNTRIES).map(([k, [n]]) => [k, n])), sites: await Site.find({ user: req.user._id }).sort({ _id: 1 }) }); });
api.get('/google/login', async (req, res) => { res.json({ url: await loginUrl(req.user._id) }); });
api.get('/google/properties', async (req, res) => { res.json(await properties(req.user._id)); });
api.post('/google/disconnect', async (req, res) => { await disconnect(req.user._id); res.json({ ok: true }); });
api.post('/sites', heavy, async (req, res) => {
  const b = parse(z.object({ url: T(300).min(4), name: T(80).default(''), country: z.enum(Object.keys(COUNTRIES) as [string, ...string[]]).default('IN') }), req.body), g = await get(await publicUrl(address(b.url)));
  if (g.status >= 400) throw new HttpError(422, `The site answered with error ${g.status}.`); const url = `${new URL(g.finalUrl).origin}/`;
  if (await Site.exists({ user: req.user._id, url })) throw new HttpError(409, 'That site is already here.');
  const s = await Site.create({ user: req.user._id, url, name: b.name || new URL(url).hostname.replace(/^www\./, ''), country: b.country }); await log(req.user._id, 'user', 'site', `Added ${s.name}`, { site: s._id }); res.json(s);
});

// ---- Everything below belongs to one site
const one = Router({ mergeParams: true });
type R = Request & { site: SiteDoc };
api.use('/sites/:site', async (req, _res, next) => { const s = await Site.findOne({ _id: id(req.params.site), user: req.user._id }); if (!s) throw missing('That site was not found.'); (req as unknown as R).site = s; next(); }, one);
const S = (req: Request) => (req as unknown as R).site;
one.put('/', async (req, res) => {
  const b = parse(z.object({ name: T(80).min(1), country: z.enum(Object.keys(COUNTRIES) as [string, ...string[]]), language: z.string().regex(/^[a-z]{2}$/), gsc: T(300).nullish(), ga4: z.object({ id: z.string().regex(/^\d+$/), name: T(200) }).nullish(), business: z.object({ name: T(120), address: T(300), phone: T(40), category: T(120), area: T(120) }).partial(), auto: z.object({ audit: z.boolean(), rankings: z.boolean(), speed: z.boolean(), report: z.boolean() }) }).partial(), req.body), s = S(req);
  if (b.gsc) { const h = b.gsc.replace(/^sc-domain:/, 'https://'); if (!URL.canParse(h) || !(sameSite(h, s.url) || new URL(s.url).hostname.endsWith(`.${new URL(h).hostname}`))) throw bad('That Search Console property belongs to a different site.'); }
  for (const [k, v] of Object.entries(b)) s.set(k, v ?? undefined); await s.save(); await log(s.user, 'user', 'settings', `Changed the settings of ${s.name}`, { site: s._id }); res.json(s);
});
one.get('/overview', async (req, res) => {
  const s = S(req), [audit, before, speed, tasks, saved, words, activity] = await Promise.all([Audit.findOne({ site: s._id, status: 'done' }).sort({ _id: -1 }).select('-pages -issues.pages'), Audit.find({ site: s._id, status: 'done' }).sort({ _id: -1 }).limit(12).select('score finishedAt'), Speed.findOne({ site: s._id, strategy: 'mobile' }).sort({ _id: -1 }), Task.countDocuments({ site: s._id, status: 'open' }), Saved.countDocuments({ site: s._id, kind: 'article' }), Keyword.countDocuments({ site: s._id }), Log.find({ site: s._id }).sort({ _id: -1 }).limit(8)]);
  res.json({ audit, history: before.reverse(), speed, tasks, articles: saved, keywords: words, activity });
});
one.post('/audits', heavy, async (req, res) => { const b = parse(z.object({ limit: z.number().int().min(5).max(300).default(50) }), req.body), { audit, done } = await startAudit(S(req), b.limit); done.then(() => refreshTasks(S(req), false)).catch((e) => console.error('[tasks]', e)); res.json({ _id: audit._id }); });
one.get('/audits', async (req, res) => { res.json(await Audit.find({ site: S(req)._id }).sort({ _id: -1 }).limit(20).select('-pages -issues')); });
one.get('/audits/latest', async (req, res) => { res.json(await Audit.findOne({ site: S(req)._id }).sort({ _id: -1 }) ?? null); });
one.get('/audits/:id', async (req, res) => { const a = await Audit.findOne({ _id: id(req.params.id), site: S(req)._id }); if (!a) throw missing(); res.json(a); });
one.get('/search', async (req, res) => { const p = await searchPerformance(S(req), days(req.query)); res.json({ ...p, openings: openings(p.queries) }); });
one.get('/analytics', async (req, res) => { res.json(await analytics(S(req), days(req.query))); });
one.post('/speed', heavy, async (req, res) => { const b = parse(z.object({ url: T(500).min(4), strategy: z.enum(['mobile', 'desktop']) }), req.body); res.json(await runSpeed(S(req), address(b.url), b.strategy)); });
one.get('/speed', async (req, res) => { res.json(await Speed.find({ site: S(req)._id }).sort({ _id: -1 }).limit(20)); });

const phrases = z.array(T(80).min(1).transform((s) => s.toLowerCase().replace(/\s+/g, ' '))).min(1).max(100);
one.post('/keywords/research', heavy, async (req, res) => {
  const b = parse(z.object({ seeds: phrases.max(10), ai: yes, market: yes }), req.body), s = S(req), out: any = { own: [], ownNote: '', ideas: null, market: null }, parts = b.seeds.flatMap((x) => x.split(' ')).filter((w) => w.length > 2);
  try { out.own = (await searchPerformance(s, 90)).queries.filter((q) => parts.some((w) => q.key.includes(w))).slice(0, 100); } catch (e) { if (!(e instanceof HttpError)) throw e; out.ownNote = e.message; }
  if (b.market) out.market = await ideas(s, b.seeds);
  if (b.ai) { out.ideas = await keywordIdeas(s, b.seeds, out.own.slice(0, 40)); if (b.market) { const all = [...new Set(out.ideas.groups.flatMap((g: any) => g.keywords.map((k: string) => k.toLowerCase())) as string[])].slice(0, 100); out.volumes = Object.fromEntries((await overview(s, all)).map((k: any) => [k.phrase, k])); } }
  res.json(await Saved.create({ user: s.user, site: s._id, kind: 'keywords', title: b.seeds.join(', '), input: b, output: out }));
});
one.get('/keywords', async (req, res) => { res.json(await rankTable(S(req))); });
one.post('/keywords', async (req, res) => { const s = S(req), b = parse(z.object({ phrases }), req.body), n = await Keyword.countDocuments({ site: s._id }); if (n + b.phrases.length > 500) throw bad('A site can track up to 500 keywords.'); const r = await Keyword.bulkWrite(b.phrases.map((phrase) => ({ updateOne: { filter: { site: s._id, phrase }, update: { $setOnInsert: { user: s.user } }, upsert: true } })) as any); res.json({ added: r.upsertedCount }); });
one.delete('/keywords/:id', async (req, res) => { const k = await Keyword.findOneAndDelete({ _id: id(req.params.id), site: S(req)._id }); if (k) await Rank.deleteMany({ keyword: k._id }); res.json({ ok: true }); });
one.post('/keywords/read', heavy, async (req, res) => { res.json(await readRanks(S(req), parse(z.object({ live: yes }), req.body).live)); });

one.post('/content', heavy, async (req, res) => { const b = parse(z.object({ url: T(500).optional(), text: T(60_000).optional(), keyword: T(100).min(2), ai: yes }), req.body); if (!b.url && !b.text) throw bad('Enter a page address or paste the text.'); res.json(await onPage(S(req), { ...b, url: b.url ? address(b.url) : undefined })); });
one.post('/articles', heavy, async (req, res) => { const s = S(req), b = parse(z.object({ topic: T(300).min(3), keyword: T(100).min(2), words: z.number().int().min(300).max(3000), tone: T(60).default('Friendly and clear'), audience: T(200).default(''), notes: T(3000).default(''), web: yes }), req.body), a = await writeArticle(s, b); await log(s.user, 'ai', 'article', `Wrote "${a.title}"`, { site: s._id }); res.json(await Saved.create({ user: s.user, site: s._id, kind: 'article', title: a.title, input: b, output: a })); });
one.put('/articles/:id', async (req, res) => { const b = parse(z.object({ title: T(200).min(1), metaTitle: T(200), description: T(400), slug: T(200), body: T(100_000) }), req.body), a = await Saved.findOne({ _id: id(req.params.id), site: S(req)._id, kind: 'article' }); if (!a) throw missing(); a.set({ title: b.title, output: { ...(a.output as any), ...b } }); a.markModified('output'); await a.save(); res.json(a); });
one.post('/competitors', heavy, async (req, res) => { const b = parse(z.object({ url: T(300).min(4), ai: yes }), req.body), u = address(b.url); if (!URL.canParse(u)) throw bad('That is not a valid web address.'); res.json(await competitor(S(req), u, b.ai)); });
one.post('/competitors/serp', heavy, async (req, res) => { const b = parse(z.object({ phrase: T(80).min(2) }), req.body); res.json(await serp(S(req), b.phrase, 20)); });
one.post('/local', heavy, async (req, res) => { res.json(await local(S(req), parse(z.object({ ai: yes }), req.body).ai)); });
one.get('/saved/:kind', async (req, res) => { const q = Saved.find({ site: S(req)._id, kind: String(req.params.kind) }).sort({ _id: -1 }).limit(50); res.json(req.query.full ? await q.limit(1) : await q.select('-output')); });
one.get('/saved/:kind/:id', async (req, res) => { const s = await Saved.findOne({ _id: id(req.params.id), site: S(req)._id, kind: String(req.params.kind) }); if (!s) throw missing(); res.json(s); });

one.get('/backlinks', async (req, res) => { const s = S(req); res.json({ list: await Backlink.find({ site: s._id }).sort({ _id: -1 }).limit(500), market: marketReady(), summary: await Saved.findOne({ site: s._id, kind: 'backlinks' }).sort({ _id: -1 }) }); });
one.post('/backlinks', async (req, res) => {
  const s = S(req), b = parse(z.object({ text: z.string().max(300_000) }), req.body), found = [...new Set((b.text.match(/https?:\/\/[^\s,"'<>;]+/g) ?? []).filter((u) => URL.canParse(u) && !sameSite(u, s.url)))].slice(0, 500); if (!found.length) throw bad('No addresses of other sites were found in that text.');
  const r = await Backlink.bulkWrite(found.map((url) => ({ updateOne: { filter: { site: s._id, url }, update: { $setOnInsert: { user: s.user, source: 'added' } }, upsert: true } })) as any); res.json({ added: r.upsertedCount, found: found.length });
});
one.post('/backlinks/check', heavy, async (req, res) => { res.json(await checkBacklinks(S(req))); });
one.post('/backlinks/market', heavy, async (req, res) => { const s = S(req), out = await backlinkSummary(new URL(s.url).hostname.replace(/^www\./, '')); res.json(await Saved.create({ user: s.user, site: s._id, kind: 'backlinks', title: s.name, input: {}, output: out })); });
one.delete('/backlinks/:id', async (req, res) => { await Backlink.deleteOne({ _id: id(req.params.id), site: S(req)._id }); res.json({ ok: true }); });

one.get('/tasks', async (req, res) => { res.json(await Task.find({ site: S(req)._id }).sort({ _id: 1 })); });
one.post('/tasks/refresh', heavy, async (req, res) => { res.json(await refreshTasks(S(req), parse(z.object({ ai: yes }), req.body).ai)); });
one.put('/tasks/:id', async (req, res) => { const b = parse(z.object({ status: z.enum(['open', 'done', 'dismissed']) }), req.body), t = await Task.findOneAndUpdate({ _id: id(req.params.id), site: S(req)._id }, b, { returnDocument: 'after' }); if (!t) throw missing(); res.json(t); });
one.get('/activity', async (req, res) => { res.json(await Log.find({ site: S(req)._id }).sort({ _id: -1 }).limit(100)); });
one.get('/reports', async (req, res) => { res.json(await Report.find({ site: S(req)._id }).sort({ _id: -1 }).limit(50).select('-data')); });
one.post('/reports', heavy, async (req, res) => { const r = await buildReport(S(req), parse(z.object({ ai: yes }), req.body)); res.json({ _id: r._id, title: r.title }); });
one.get('/reports/:id/:type', async (req, res) => {
  const r = (await Report.findOne({ _id: id(req.params.id), site: S(req)._id })) as ReportDoc | null; if (!r) throw missing(); const x = req.params.type; if (x !== 'pdf' && x !== 'xlsx') throw missing();
  res.setHeader('Content-Type', x === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); res.setHeader('Content-Disposition', `attachment; filename="seo-report-${r.createdAt.toISOString().slice(0, 10)}.${x}"`); res.end(x === 'pdf' ? await pdf(r) : await excel(r));
});

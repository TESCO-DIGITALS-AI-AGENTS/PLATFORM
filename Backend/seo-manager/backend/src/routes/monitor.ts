import { Router, type Request } from 'express';
import { isValidObjectId } from 'mongoose';
import { z } from 'zod';
import { Alert, Check, log, Monitor, Site, User, type MonitorDoc, type SiteDoc } from '../db';
import { bad, HttpError, missing } from '../lib/http';
import { parse, address } from '../lib/input';
import { sameSite } from '../services/crawler';
import { mailReady, sendMail } from '../services/mail';
import { nextRun, wake } from '../services/monitor';
import { addSite, opened } from '../services/sites';

export const monitoring = Router();
const MOST = 30, zone = z.string().max(60).refine((z) => { try { new Intl.DateTimeFormat('en', { timeZone: z }); return true; } catch { return false; } }, 'That time zone is not known.');
const plan = { every: z.enum(['daily', 'weekly']), day: z.number().int().min(0).max(6), hour: z.number().int().min(0).max(23), zone, limit: z.number().int().min(5).max(100) };
const find = async (req: Request) => { const m = isValidObjectId(req.params.id) ? ((await Monitor.findOne({ _id: String(req.params.id), user: req.user._id })) as MonitorDoc | null) : null; if (!m) throw missing('That website is not being monitored.'); return m; };

monitoring.get('/monitors', async (req, res) => {
  const user = req.user._id, list = await Monitor.find({ user }).sort({ kind: -1, _id: 1 }).lean(), u = await User.findById(user);
  const rows = await Promise.all(list.map(async (m) => {
    const c = await Check.find({ monitor: m._id }).sort({ _id: -1 }).limit(30).select('-pages -issues').lean(), done = c.filter((x) => x.status === 'done');
    return { ...m, running: Boolean(m.lease && +m.lease > Date.now()), last: c[0] ?? null, done: done[0] ?? null, before: done[1] ? { score: done[1].score, speed: done[1].speed } : null, trend: done.map((x) => x.score).reverse(), unread: await Alert.countDocuments({ monitor: m._id, readAt: null }) };
  }));
  res.json({ monitors: rows, mail: { ready: mailReady(), on: Boolean(u?.alerts?.email), to: u?.alerts?.to || u?.email } });
});
monitoring.post('/monitors', async (req, res) => {
  const user = req.user._id, b = parse(z.object({ kind: z.enum(['own', 'competitor']), site: z.string().refine(isValidObjectId).optional(), url: z.string().trim().min(4).max(300).optional(), name: z.string().trim().max(80).default(''), ...plan, every: plan.every.default('weekly'), day: plan.day.default(1), hour: plan.hour.default(6), zone: plan.zone.default('Asia/Kolkata'), limit: plan.limit.default(50) }), req.body);
  if ((await Monitor.countDocuments({ user })) >= MOST) throw bad(`Up to ${MOST} websites can be monitored.`);
  let site = b.site ? ((await Site.findOne({ _id: b.site, user })) as SiteDoc | null) : null, url: string, name: string; if (b.site && !site) throw missing('That site was not found.');
  if (b.kind === 'own') { if (!site) { if (!b.url) throw bad('Enter the address of the website.'); const o = await opened(address(b.url)); site = ((await Site.findOne({ user, url: o })) as SiteDoc | null) ?? (await addSite(user, { url: o, name: b.name, country: 'IN' })); } url = site.url; name = site.name; }
  else { if (!site) throw bad('Choose which of your websites this competitor belongs to.'); if (!b.url) throw bad('Enter the address of the competitor.'); url = await opened(address(b.url)); if (sameSite(url, site.url)) throw bad('That is your own site. Enter a competitor.'); name = b.name || new URL(url).hostname.replace(/^www\./, ''); }
  if (await Monitor.exists({ user, site: site._id, url })) throw new HttpError(409, 'That website is already being monitored.');
  const { every, day, hour, limit } = b, m = await Monitor.create({ user, site: site._id, kind: b.kind, url, name, every, day, hour, zone: b.zone, limit, nextAt: new Date() });
  await log(user, 'user', 'monitor', `Started monitoring ${name}`, { site: site._id }); wake(); res.json(m);
});
monitoring.get('/monitors/:id', async (req, res) => {
  const m = await find(req), checks = await Check.find({ monitor: m._id }).sort({ _id: -1 }).limit(120).select('-pages -issues').lean(), latest = await Check.findOne({ monitor: m._id, status: 'done' }).sort({ _id: -1 }).select('issues').lean();
  res.json({ monitor: m, checks, issues: ((latest?.issues ?? []) as any[]).map(({ pages, ...i }) => i) });
});
monitoring.put('/monitors/:id', async (req, res) => {
  const m = await find(req), b = parse(z.object({ active: z.boolean(), ...plan }).partial(), req.body); m.set(b); m.nextAt = nextRun(m as any);
  // Only these fields, so that a check that is running right now keeps its lease.
  await Monitor.updateOne({ _id: m._id }, { ...b, nextAt: m.nextAt }); await log(m.user, 'user', 'monitor', `${b.active === false ? 'Paused' : b.active ? 'Resumed' : 'Changed'} the monitoring of ${m.name}`, { site: m.site }); res.json(await Monitor.findById(m._id));
});
monitoring.post('/monitors/:id/run', async (req, res) => { const m = await find(req); if (m.lease && +m.lease > Date.now()) throw new HttpError(409, 'This website is being checked right now.'); await Monitor.updateOne({ _id: m._id }, { asked: true }); wake(); res.json({ ok: true }); });
monitoring.delete('/monitors/:id', async (req, res) => { const m = await find(req); await Monitor.deleteOne({ _id: m._id }); await Promise.all([Check.deleteMany({ monitor: m._id }), Alert.deleteMany({ monitor: m._id })]); await log(m.user, 'user', 'monitor', `Stopped monitoring ${m.name}`, { site: m.site }); res.json({ ok: true }); });

monitoring.get('/alerts', async (req, res) => { const user = req.user._id; res.json({ unread: await Alert.countDocuments({ user, readAt: null }), list: await Alert.find({ user }).sort({ _id: -1 }).limit(req.query.count ? 1 : 100).lean() }); });
monitoring.post('/alerts/read', async (req, res) => { const b = parse(z.object({ ids: z.array(z.string().refine(isValidObjectId)).max(200).optional() }), req.body ?? {}); await Alert.updateMany({ user: req.user._id, readAt: null, ...(b.ids ? { _id: { $in: b.ids } } : {}) }, { readAt: new Date() }); res.json({ ok: true }); });
monitoring.put('/alerts/email', async (req, res) => { const b = parse(z.object({ on: z.boolean(), to: z.email().max(200) }), req.body); if (b.on && !mailReady()) throw new HttpError(503, 'No email account is set up on the server yet.', 'MAIL_NOT_READY'); await User.updateOne({ _id: req.user._id }, { alerts: { email: b.on, to: b.to } }); res.json({ ok: true }); });
monitoring.post('/alerts/email/test', async (req, res) => { const u = (await User.findById(req.user._id))!; await sendMail(u.alerts?.to || u.email, 'Test from SEO Manager Agent', 'Alert emails from SEO Manager Agent reach this address.'); res.json({ ok: true }); });

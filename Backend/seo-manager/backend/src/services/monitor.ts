import { Cron } from 'croner';
import { config } from '../config';
import { Alert, Audit, Check, log, Monitor, Site, Speed, User, type MonitorDoc, type SiteDoc, type Uid } from '../db';
import { HttpError } from '../lib/http';
import { inspect, startAudit } from './audit';
import { certificate, type Certificate } from './certificate';
import { certificateWarning, compare, refusal, warnings, type Change, type Snapshot, type Warning } from './changes';
import { get } from './crawler';
import { mailReady, sendMail } from './mail';
import { measure, runSpeed } from './speed';
import { refreshTasks } from './studies';

const MINUTE = 60e3, LEASE = 40 * MINUTE, wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const nextRun = (m: { every: string; day: number; hour: number; zone: string }, from = new Date()) => new Cron(`0 ${m.hour} * * ${m.every === 'weekly' ? m.day : '*'}`, { timezone: m.zone, paused: true }).nextRun(from)!;

/** Two servers can share one database, such as this computer and Render. Whoever writes the lease first does the check. */
const claim = () => { const now = new Date(); return Monitor.findOneAndUpdate({ $and: [{ $or: [{ active: true, nextAt: { $lte: now } }, { asked: true }] }, { $or: [{ lease: null }, { lease: { $lt: now } }] }] }, { lease: new Date(+now + LEASE), asked: false }, { sort: { asked: -1, nextAt: 1 }, returnDocument: 'after' }) as Promise<MonitorDoc | null>; };
/** False when this server itself is offline. Then nothing is known about the sites, and nobody should be alarmed. */
const online = () => (config.testing ? Promise.resolve(true) : fetch('https://www.gstatic.com/generate_204', { signal: AbortSignal.timeout(8000) }).then(() => true, () => false));

type Reach = { ok: true } | { ok: false; reason: string; down: boolean };
async function reach(url: string): Promise<Reach> {
  let last: Reach = { ok: true };
  for (let i = 0; i < 2; i++) {
    // One failed attempt is often a short hiccup, so an alarm needs two, half a minute apart.
    if (i) await wait(config.testing ? 10 : 30_000);
    try { const g = await get(url); if (g.status < 400) return { ok: true }; last = { ok: false, reason: `The home page answered with error ${g.status}.`, down: g.status >= 500 || g.status === 404 }; }
    catch (e) { if (!(e instanceof HttpError)) throw e; last = { ok: false, reason: e.message, down: true }; }
  }
  return last;
}
async function read(m: MonitorDoc): Promise<{ shot: Snapshot; audit?: Uid; speedNote: string }> {
  const site = m.kind === 'own' ? ((await Site.findById(m.site)) as SiteDoc | null) : null; if (m.kind === 'own' && !site) throw new HttpError(404, 'The website is no longer in the app.');
  let r, audit: Uid | undefined; if (site) { const run = await startAudit(site, m.limit, 'automation'), end = await run.done; if (end.error) throw end.error; r = end.result!; audit = run.audit._id; } else r = await inspect(m.url, m.limit);
  let speed: number | null = null, speedNote = '';
  try { const s: any = site ? (await runSpeed(site, m.url, 'mobile', 'automation')).result : await measure(m.url, 'mobile'); speed = s.scores.performance; } catch (e) { if (!(e instanceof HttpError)) throw e; speedNote = e.message; }
  return { audit, speedNote, shot: { score: r.score, issues: r.issues, summary: r.summary, speed, pages: r.pages.map((p) => ({ url: p.url, title: p.title, description: p.description, h1: p.h1[0] ?? '', words: p.words, noindex: p.noindex, schema: p.schema })) } };
}
/** Saves only alerts that are new. The same expired certificate is reported once, not every day. */
async function raise(m: MonitorDoc, check: unknown, list: Warning[]) {
  const fresh: Warning[] = [];
  for (const w of list) { const r = await Alert.updateOne({ monitor: m._id, key: w.key }, { $setOnInsert: { ...w, user: m.user, name: m.name, check } }, { upsert: true }); if (r.upsertedCount) fresh.push(w); }
  if (!fresh.length) return; const u = await User.findById(m.user); if (!u?.alerts?.email || !mailReady()) return;
  const worst = fresh.find((w) => w.level === 'high') ?? fresh[0], text = `${m.name} (${m.url})\n\n${fresh.map((w) => `- ${w.title}${w.detail ? `\n  ${w.detail}` : ''}${w.pages.slice(0, 5).map((p) => `\n  ${p.url}${p.note ? ` (${p.note})` : ''}`).join('')}`).join('\n\n')}\n\nSee all alerts: ${config.publicUrl}/monitoring\nYou can switch these emails off on the same page.`;
  try { await sendMail(u.alerts.to || u.email, `${m.name}: ${worst.title}${fresh.length > 1 ? ` and ${fresh.length - 1} more` : ''}`, text); await log(m.user, 'automation', 'mail', `Sent ${fresh.length === 1 ? 'an alert' : `${fresh.length} alerts`} about ${m.name} by email`, { site: m.site }); }
  catch (e) { if (!(e instanceof HttpError)) throw e; await log(m.user, 'system', 'mail', `The alert email about ${m.name} was not sent: ${e.message}`, { ok: false, site: m.site }); }
}
async function look(m: MonitorDoc): Promise<Date | null> {
  const last = await Check.findOne({ monitor: m._id }).sort({ _id: -1 }), before = await Check.findOne({ monitor: m._id, status: 'done' }).sort({ _id: -1 });
  const base = { user: m.user, monitor: m._id, site: m.site }, own = m.kind === 'own', soon = (n: number) => new Date(Date.now() + n * MINUTE);
  // A page that redirects from http to https still has a certificate worth reading, but only the address that is watched counts.
  const ssl: Certificate | null = await certificate(m.url).catch((e) => { if (!(e instanceof HttpError)) throw e; return null; }), cert = own ? certificateWarning(ssl) : null;
  const fail = async (reason: string, down: boolean) => {
    // One outage is one row in the history, however often it is looked at.
    const row = last?.status === 'failed' ? last : new Check({ ...base, status: 'failed' }); row.set({ error: reason, down, ssl, finishedAt: new Date() }); if (!(await Monitor.exists({ _id: m._id }))) return null; await row.save();
    // A bad certificate is the cause then, so it is named instead of a general outage.
    const bad = cert?.level === 'high' ? cert : refusal(reason), about = bad && { ...bad, key: bad.key.startsWith('ssl-refused') ? `${bad.key}:${row._id}` : bad.key };
    if (own) await raise(m, row._id, about ? [about] : [{ key: `down:${row._id}`, kind: 'down', level: 'high', title: down ? 'The website is not opening' : 'The website could not be checked', detail: reason, pages: [{ url: m.url }] }]);
    return soon(60);
  };
  const r = await reach(m.url); if (!r.ok) { if (!(await online())) return soon(15); return fail(r.reason, r.down); }
  let got; try { got = await read(m); } catch (e) { if (!(e instanceof HttpError)) throw e; if (e.status === 409) return soon(10); return fail(e.message, false); }
  const { shot, audit, speedNote } = got, old = before && ({ score: before.score, issues: before.issues, pages: before.pages, summary: before.summary, speed: before.speed ?? null } as Snapshot), changes: Change[] = old ? compare(old, shot) : [];
  // Speed can be missing for a day when Google's quota is used up. The last known score then stays the one to compare with.
  if (old && old.speed === null && shot.speed !== null) { const s = await Check.findOne({ monitor: m._id, speed: { $ne: null } }).sort({ _id: -1 }).select('speed'); if (s) changes.push(...compare({ ...shot, speed: s.speed! }, shot)); }
  if (!(await Monitor.exists({ _id: m._id }))) return null;
  const c = await Check.create({ ...base, status: 'done', ...shot, ssl, audit, speedNote, changes, first: !old, finishedAt: new Date() });
  const list: Warning[] = warnings(m.kind as 'own' | 'competitor', changes).map((w) => ({ ...w, key: `${c._id}:${w.kind}` })); if (cert) list.unshift(cert);
  if (own && last?.status === 'failed') list.push({ key: `up:${last._id}`, kind: 'up', level: 'good', title: 'The website can be checked again', detail: `It had failed since ${last.get('createdAt').toLocaleString('en-IN', { timeZone: m.zone, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}.`, pages: [] });
  await raise(m, c._id, list);
  // Scores and changes stay for the trend. The bulky page lists are only needed for the next comparison.
  await Check.updateMany({ monitor: m._id, _id: { $lt: c._id } }, { $unset: { pages: 1, issues: 1 } });
  if (own) {
    const keep = await Audit.find({ site: m.site, auto: true }).sort({ _id: -1 }).skip(9).limit(1).select('_id'); if (keep[0]) await Audit.updateMany({ site: m.site, auto: true, _id: { $lt: keep[0]._id } }, { $unset: { pages: 1 } });
    const site = await Site.findById(m.site); if (site) await refreshTasks(site as SiteDoc, false).catch((e) => console.error('[tasks]', e));
  } else await log(m.user, 'automation', 'monitor', `Checked competitor ${m.name}. Score ${shot.score}`, { site: m.site });
  return null;
}
async function runOne(m: MonitorDoc) {
  let again: Date | null = null;
  try { again = await look(m); } catch (e) { console.error('[monitor]', e); again = new Date(Date.now() + 60 * MINUTE); await log(m.user, 'system', 'monitor', `The check of ${m.name} stopped because of a server error. It is tried again in an hour.`, { ok: false, site: m.site }); }
  // Read again, because the schedule may have been changed while the check was running.
  const now = await Monitor.findById(m._id); if (!now) return; const due = nextRun(now as any);
  await Monitor.updateOne({ _id: m._id }, { lease: null, nextAt: again && again < due ? again : due });
}
let going: Promise<void> | null = null, more = false;
/** One site after the other, so that a small server is never asked to read several at once. */
export function runDue(): Promise<void> {
  if (going) { more = true; return going; }
  return (going = (async () => { try { do { more = false; for (let m = await claim(); m; m = await claim()) await runOne(m); } while (more); } finally { going = null; } })());
}
/** After adding a site or pressing "Check now". The person does not wait for it. */
export const wake = () => void runDue().catch((e) => console.error('[monitor]', e));
/** Every five minutes, and shortly after the start, so that checks missed while the server was off or asleep are caught up. */
export function startMonitor() { if (config.testing) return null; const first = setTimeout(wake, 10_000), job = new Cron('*/5 * * * *', wake); return { stop: () => { clearTimeout(first); job.stop(); } }; }

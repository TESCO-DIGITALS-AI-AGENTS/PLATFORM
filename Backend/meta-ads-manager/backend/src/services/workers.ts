import { Cron } from 'croner';
import { config } from '../config';
import { Action, Analysis, Connection, Log, log, Report, User, type UserDoc } from '../db';
import { hourIn } from '../lib/dates';
import { HttpError } from '../lib/http';
import { Meta } from '../meta/client';
import { checkToken } from '../meta/oauth';
import { submit } from './operations';
import { runAnalysis } from './optimizer';
import { buildReport, period, type Kind } from './reports';

/** Checks the account and turns findings into requests. What may run without asking is decided in operations.ts, not here. */
export async function autopilot(m: Meta, user: UserDoc, now = new Date()) {
  const r = await runAnalysis(m, user, now); let made = 0;
  if (user.settings!.mode === 'manual') return { ...r, made };
  for (const f of r.findings) {
    if (!f.proposal) continue;
    // Leaves alone what is already waiting, and does not repeat something decided or tried in the last seven days.
    const target = String(f.proposal.params.id), recent = await Action.exists({ user: user._id, accountId: m.account.id, target, op: f.proposal.op, source: { $ne: 'user' }, status: { $ne: 'expired' }, createdAt: { $gt: new Date(+now - 7 * 864e5) } });
    if (recent) continue;
    try { await submit({ m, user }, { op: f.proposal.op, params: f.proposal.params, source: 'automation', reason: `${f.why} ${f.advice}` }); made++; } catch (e) { if (!(e instanceof HttpError)) throw e; }
  }
  return { ...r, made };
}
/** Runs every hour. Each piece checks whether it is due, so a computer that slept through the morning catches up later. */
export async function tick(now = new Date()) {
  for (const conn of await Connection.find({ status: 'ok', 'account.id': { $exists: true } })) {
    const user = await User.findById(conn.user); if (!user) continue;
    try {
      const m = new Meta(conn), tz = m.account.timezone;
      if (+(conn.checkedAt ?? 0) < +now - 20 * 36e5) await checkToken(conn);
      if (conn.expiresAt && +conn.expiresAt - +now < 7 * 864e5) await onceADay(user, now, 'Your Meta sign-in expires within a week. Reconnect in Settings to keep reports and analysis running.');
      if (hourIn(tz, now) < 6) continue;
      for (const kind of ['daily', 'weekly', 'monthly'] as Kind[]) if (user.settings!.reports![kind] && !(await Report.exists({ user: user._id, accountId: m.account.id, kind, ...period(kind, tz, now) }))) await buildReport(m, user, kind, true, now);
      const last = await Analysis.findOne({ user: user._id, accountId: m.account.id }).sort({ _id: -1 });
      const gap = user.settings!.mode === 'automation' ? 4 : 24;
      if (user.settings!.mode !== 'manual' && (!last || +last.createdAt < +now - gap * 36e5)) await autopilot(m, user, now);
    } catch (e) {
      const known = e instanceof HttpError; if (!known) console.error('[worker]', e);
      await onceADay(user, now, `Background work stopped: ${known ? e.message : 'something went wrong on the server.'}`);
    }
  }
  await Action.updateMany({ status: 'pending', expiresAt: { $lt: now } }, { status: 'expired' });
}
async function onceADay(user: UserDoc, now: Date, summary: string) {
  if (!(await Log.exists({ user: user._id, type: 'worker', summary, createdAt: { $gt: new Date(+now - 864e5) } }))) await log(user._id, 'system', 'worker', summary, { ok: false });
}
export function startWorkers() { if (config.testing) return null; return new Cron('5 * * * *', { protect: true, catch: (e) => console.error('[worker]', e) }, () => tick()); }

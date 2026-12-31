import { Cron } from 'croner';
import { config } from '../config';
import { Audit, Log, log, Monitor, Report, Site, Speed, type SiteDoc } from '../db';
import { HttpError } from '../lib/http';
import { startAudit } from './audit';
import { buildReport } from './reports';
import { runSpeed } from './speed';
import { readRanks, refreshTasks } from './studies';

const WEEK = 7 * 864e5;
/** Runs every hour while the agent is on. Each job checks whether it is due, so work missed while the computer was off is caught up. */
export async function tick(now = new Date()) {
  const old = (d?: Date | null, gap = WEEK) => !d || +d < +now - gap;
  for (const s of (await Site.find()) as SiteDoc[]) {
    const watched = await Monitor.exists({ site: s._id, kind: 'own', active: true }); // Monitoring already runs the audit and the speed test of these.
    const jobs: [boolean | undefined, string, () => Promise<boolean>][] = [
      [s.auto?.rankings, 'keyword positions', async () => { const l = await Log.findOne({ site: s._id, type: 'rankings' }).sort({ _id: -1 }); if (!old(l?.createdAt as any, 864e5)) return false; await readRanks(s, false, 'automation'); return true; }],
      [s.auto?.audit && !watched, 'site audit', async () => { const a = await Audit.findOne({ site: s._id }).sort({ _id: -1 }); if (!old(a?.createdAt as any)) return false; const { done } = await startAudit(s, a?.limit ?? 50, 'automation'); await done; await refreshTasks(s, false); return true; }],
      [s.auto?.speed && !watched, 'speed test', async () => { const p = await Speed.findOne({ site: s._id, strategy: 'mobile' }).sort({ _id: -1 }); if (!old(p?.createdAt as any)) return false; await runSpeed(s, s.url, 'mobile', 'automation'); return true; }],
      // Last, so that it includes the fresh results above. The summary by Claude is left out of automatic reports because it costs credit.
      [s.auto?.report, 'report', async () => { const r = await Report.findOne({ site: s._id, auto: true }).sort({ _id: -1 }); if (!old(r?.createdAt as any)) return false; await buildReport(s, { ai: false, auto: true }); return true; }],
    ];
    for (const [on, name, run] of jobs) if (on) try { await run(); } catch (e) {
      const known = e instanceof HttpError; if (!known) console.error('[worker]', e); const summary = `The automatic ${name} did not run: ${known ? (e as Error).message : 'something went wrong on the server.'}`;
      if (!(await Log.exists({ site: s._id, type: 'worker', summary, createdAt: { $gt: new Date(+now - 864e5) } }))) await log(s.user, 'system', 'worker', summary, { ok: false, site: s._id });
    }
  }
}
export const startWorkers = () => (config.testing ? null : new Cron('20 * * * *', { protect: true, catch: (e) => console.error('[worker]', e) }, () => tick()));

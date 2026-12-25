import catalogue from '../../../Backend/agents.json';

export type Agent = { id: string; name: string; summary: string; features: string[]; folder: string; url: string; state: 'starting' | 'online' | 'stopped' | 'problem'; message: string; keys: { name: string; label: string; optional: boolean; ready: boolean }[] };
/** On this computer the platform server starts the agents and reports on them. On Vercel there is no such server, so the page asks each agent on Render itself. */
export const HOSTED = import.meta.env.VITE_HOSTED === 'true';
const quiet = new Map<string, number>(), known = new Map<string, Record<string, boolean>>();

async function ask(a: (typeof catalogue)[number]): Promise<Agent> {
  let ok = false;
  try { const r = await fetch(`/${a.id}/api/health`, { signal: AbortSignal.timeout(10_000) }), j = await r.json(); ok = r.ok && j.ok === true; if (j.keys) known.set(a.id, j.keys); } catch { /* asleep, starting or down */ }
  if (ok) quiet.delete(a.id); else if (!quiet.has(a.id)) quiet.set(a.id, Date.now());
  const down = !ok && Date.now() - quiet.get(a.id)! > 4 * 60e3, keys = known.get(a.id);
  return { id: a.id, name: a.name, summary: a.summary, features: a.features, folder: a.dir, url: `/${a.id}/`, state: ok ? 'online' : down ? 'problem' : 'starting', message: down ? 'It is not answering. Open its service on Render and look at the logs.' : '',
    // Until an agent has answered once, nothing is known about its keys, so nothing is reported as missing.
    keys: a.keys.map((k) => ({ name: k.name, label: k.label, optional: Boolean((k as { optional?: boolean }).optional), ready: keys ? Boolean(keys[k.name]) : true })) };
}
export const loadAgents = (): Promise<Agent[]> => (HOSTED ? Promise.all(catalogue.map(ask)) : fetch('/api/agents').then((r) => r.json()));
/** A free service on Render needs about a minute to wake up, so ask often only until everything answers. */
export const pause = (list: Agent[] | null) => (!HOSTED ? 3000 : list?.every((a) => a.state === 'online') ? 30_000 : 5000);

import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
type Key = { name: string; label: string; vars: string[]; optional?: boolean };
export type Agent = { id: string; name: string; summary: string; features: string[]; dir: string; port: number; keys: Key[] };
/** The same list is built into the hosted dashboard, where this server does not run. */
const LIST: Agent[] = JSON.parse(fs.readFileSync(path.join(ROOT, 'Backend/agents.json'), 'utf8'));
const envOf = (dir: string): Record<string, string> => { try { return dotenv.parse(fs.readFileSync(path.join(ROOT, dir, '.env'))); } catch { return {}; } };
export const agents: Agent[] = LIST.map((a) => ({ ...a, port: Number(envOf(a.dir).PORT) || a.port }));

type State = 'starting' | 'online' | 'stopped' | 'problem';
type Run = { child: ChildProcess | null; state: State; message: string; crashes: number[]; since: number; busy: boolean };
const runs = new Map<string, Run>(agents.map((a) => [a.id, { child: null, state: 'stopped', message: '', crashes: [], since: 0, busy: false }]));
export const urlOf = (a: Agent) => `http://localhost:${a.port}`;
const healthy = (a: Agent) => fetch(`http://127.0.0.1:${a.port}/api/health`, { signal: AbortSignal.timeout(2500) }).then(async (r) => r.ok && (await r.json()).ok === true, () => false);
let closing = false;

function launch(a: Agent) {
  const r = runs.get(a.id)!, dir = path.join(ROOT, a.dir); if (r.child) return;
  if (!fs.existsSync(path.join(dir, 'node_modules')) || !fs.existsSync(path.join(dir, '.env')) || !fs.existsSync(path.join(ROOT, 'Frontend', a.id, 'dist/index.html'))) { r.state = 'problem'; r.message = 'This agent is not installed yet. Run "npm run setup" in the main folder.'; return; }
  fs.mkdirSync(path.join(ROOT, 'logs'), { recursive: true });
  const file = path.join(ROOT, 'logs', `${a.id}.log`), out = fs.openSync(file, 'a'); fs.writeSync(out, `\n--- ${new Date().toISOString()} started\n`);
  // Each agent is its own program with its own packages and settings, so one cannot break another.
  const child = spawn(process.execPath, ['--import', 'tsx', 'backend/src/server.ts'], { cwd: dir, stdio: ['ignore', out, out], windowsHide: true }); fs.closeSync(out);
  Object.assign(r, { child, state: 'starting', message: '', since: Date.now() });
  child.once('error', (e) => { r.child = null; r.state = 'problem'; r.message = e.message; });
  child.once('exit', () => {
    if (r.child !== child) return; r.child = null; if (closing || r.busy) return;
    r.crashes = [...r.crashes.filter((t) => t > Date.now() - 5 * 60e3), Date.now()];
    if (r.crashes.length > 3) { r.state = 'problem'; r.message = `It stopped several times. The reason is in logs/${a.id}.log.`; return; }
    r.state = 'starting'; r.message = 'Restarting after it stopped.'; setTimeout(() => { if (!closing && !r.child) launch(a); }, 1500 * r.crashes.length);
  });
}
async function check(a: Agent) {
  const r = runs.get(a.id)!; if (r.busy) return; const ok = await healthy(a); if (r.busy) return;
  if (ok) { r.state = 'online'; r.message = ''; }
  else if (r.child) { const slow = Date.now() - r.since > 90_000; r.state = slow ? 'problem' : 'starting'; if (slow) r.message = `It is not answering. The reason may be in logs/${a.id}.log.`; }
  else if (r.state === 'online') { r.state = 'stopped'; r.message = ''; }
}
export async function startAll(start: boolean) {
  await Promise.all(agents.map(async (a) => { if (await healthy(a)) runs.get(a.id)!.state = 'online'; else if (start) launch(a); }));
  const t = setInterval(() => { for (const a of agents) void check(a); }, 3000); t.unref();
}
export async function restart(id: string) {
  const a = agents.find((x) => x.id === id), r = a && runs.get(id); if (!a || !r) return { ok: false, status: 404, error: 'There is no such agent.' }; if (r.busy) return { ok: false, status: 409, error: 'It is already restarting.' };
  if (!r.child && (await healthy(a))) return { ok: false, status: 409, error: 'This agent was started outside the platform. Close its own window first.' };
  r.busy = true; r.state = 'starting'; r.message = ''; r.crashes = [];
  try { const c = r.child; if (c) await new Promise<void>((done) => { c.once('exit', () => done()); c.kill(); }); r.child = null; } finally { r.busy = false; }
  launch(a); return { ok: true, status: 200 };
}
export const stopAll = () => { closing = true; for (const r of runs.values()) r.child?.kill(); };
/** What the dashboard may know. For keys that is only whether they are filled in. */
export const describe = () => agents.map((a) => { const e = envOf(a.dir), r = runs.get(a.id)!; return { id: a.id, name: a.name, summary: a.summary, features: a.features, folder: a.dir, url: urlOf(a), state: r.state, message: r.message, keys: a.keys.map((k) => ({ name: k.name, label: k.label, optional: Boolean(k.optional), ready: k.vars.every((v) => Boolean(e[v]?.trim())) })) }; });

// The one server for all three agents, on Render. On your own computer Backend/server is used instead.
// It runs each agent as its own program inside this service, so one that stops cannot take the others with it,
// and passes /video-editing/api, /meta-ads-manager/api and /seo-manager/api on to the right one.
// It needs no packages of its own.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const fail = (m) => { console.error(`\n${m}\n`); process.exit(1); };
const need = (k) => process.env[k]?.trim() || fail(`${k} is missing. Add it on Render under Environment.`);

const SITE = need('SITE_URL').replace(/\/+$/, '');
if (!URL.canParse(SITE) || new URL(SITE).origin !== SITE || !(SITE.startsWith('https://') || SITE.startsWith('http://localhost:'))) fail('SITE_URL has to be the address of your Vercel site only, such as https://name.vercel.app');
if (need('APP_SECRET').length < 32) fail('APP_SECRET has to be at least 32 characters.');
const mongo = /^(mongodb(?:\+srv)?:\/\/[^/?]+)(?:\/[^?]*)?(?:\?(.*))?$/.exec(need('MONGODB_URI'));
if (!mongo) fail('MONGODB_URI is not a MongoDB connection string.');
/** One connection string for all three. Each agent still gets a database of its own. */
function database(name) {
  const q = mongo[2] ? mongo[2].split('&') : [];
  if (mongo[1].includes('@') && !q.some((x) => /^authSource=/i.test(x))) q.push('authSource=admin'); // otherwise the user would be looked up in the agent's own database
  return `${mongo[1]}/${name}${q.length ? `?${q.join('&')}` : ''}`;
}
const STORAGE = path.resolve(process.env.STORAGE_DIR || path.join(ROOT, 'storage'));
const agents = [
  { id: 'video-editing', port: 4501, db: 'tesco_video_editing', cookie: 'tesco_video_session', open: ['api', 'media', 'ws'] },
  { id: 'meta-ads-manager', port: 4502, db: 'tesco_meta_ads', cookie: 'tesco_meta_session', open: ['api'] },
  { id: 'seo-manager', port: 4503, db: 'tesco_seo', cookie: 'tesco_seo_session', open: ['api'] },
].map((a) => ({ ...a, port: a.port + (Number(process.env.AGENT_PORT_SHIFT) || 0), child: null, crashes: 0 }));

/** What this service may use, as the system enforces it. A server program sees the whole machine it runs on, which is much larger. */
const memoryMb = (() => { for (const f of ['/sys/fs/cgroup/memory.max', '/sys/fs/cgroup/memory/memory.limit_in_bytes']) { try { const n = Number(fs.readFileSync(f, 'utf8')); if (n > 0 && n < 2 ** 50) return Math.round(n / 2 ** 20); } catch { /* not this kind of system */ } } return null; })();
/** Video tools start one thread for every processor of the whole machine unless told otherwise, and that alone can fill the memory. */
const gentle = { FFMPEG_THREADS: '2', OMP_NUM_THREADS: '2', OPENBLAS_NUM_THREADS: '2', MALLOC_ARENA_MAX: '2' };

let closing = false;
function launch(a) {
  const storage = path.join(STORAGE, a.id), since = Date.now(); fs.mkdirSync(storage, { recursive: true });
  const env = { ...gentle, ...process.env, NODE_ENV: 'production', HOSTED: 'true', HOST: '127.0.0.1', PORT: String(a.port), PUBLIC_URL: `${SITE}/${a.id}`, PLATFORM_URL: '', MONGODB_URI: database(process.env.DB_PREFIX ? `${process.env.DB_PREFIX}${a.db}` : a.db), STORAGE_DIR: storage, SESSION_COOKIE: a.cookie };
  const child = (a.child = spawn(process.execPath, ['--import', 'tsx', 'backend/src/server.ts'], { cwd: path.join(ROOT, 'Backend', a.id), env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }));
  for (const [from, to] of [[child.stdout, console.log], [child.stderr, console.error]]) readline.createInterface({ input: from }).on('line', (l) => to(`[${a.id}] ${l}`));
  let ended = false;
  const over = (why) => {
    if (ended) return; ended = true; a.child = null; if (closing) return;
    a.crashes = Date.now() - since > 5 * 60e3 ? 1 : a.crashes + 1;
    const wait = Math.min(60, 2 ** a.crashes); console.error(`[${a.id}] stopped (${why}). Starting it again in ${wait} seconds.`); setTimeout(() => { if (!closing) launch(a); }, wait * 1000);
  };
  child.once('error', (e) => over(e.message)); child.once('exit', (code, signal) => over(signal ?? `code ${code}`));
}
const healthy = (a) => fetch(`http://127.0.0.1:${a.port}/api/health`, { signal: AbortSignal.timeout(3000) }).then(async (r) => r.ok && (await r.json()).ok === true, () => false);

/** /video-editing/api/me becomes /api/me for the video agent. Anything else belongs to Vercel. */
function target(url) {
  const m = /^\/([a-z-]+)(\/([a-z]+)(?:[/?].*)?)$/.exec(url ?? ''), a = m && agents.find((x) => x.id === m[1]);
  return a && a.open.includes(m[3]) ? { a, path: m[2] } : null;
}
const say = (res, status, body) => { if (res.headersSent) return void res.destroy(); res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
const to = (t, req) => ({ host: '127.0.0.1', port: t.a.port, method: req.method, path: t.path, headers: req.headers });

const server = http.createServer(async (req, res) => {
  if (req.url === '/api/health') {
    // One agent that is down must not make Render restart the other two, so the service counts as up while any of them answers.
    const up = await Promise.all(agents.map(healthy)); return say(res, up.some(Boolean) ? 200 : 503, { ok: up.some(Boolean), memoryMb, agents: Object.fromEntries(agents.map((a, i) => [a.id, up[i]])) });
  }
  const t = target(req.url); if (!t || t.path.startsWith('/ws')) return say(res, 404, { error: 'That address does not exist.' });
  const up = http.request({ ...to(t, req), agent: false }, (r) => {
    const headers = { ...r.headers }; delete headers.connection; delete headers['keep-alive'];
    res.writeHead(r.statusCode, headers); r.on('error', () => res.destroy()); r.pipe(res);
  });
  up.on('error', () => say(res, 503, { error: 'This agent is starting. Try again in a moment.' }));
  res.on('close', () => { if (!res.writableFinished) up.destroy(); });
  req.on('error', () => up.destroy()); req.pipe(up);
});
/** Live progress of video exports. */
server.on('upgrade', (req, socket, head) => {
  socket.on('error', () => socket.destroy());
  const t = target(req.url); if (!t || !t.path.startsWith('/ws')) return socket.destroy();
  const up = http.request({ ...to(t, req), agent: false });
  up.on('error', () => socket.destroy()); up.on('response', (r) => { r.resume(); socket.end(`HTTP/1.1 ${r.statusCode} ${r.statusMessage}\r\nConnection: close\r\n\r\n`); });
  up.on('upgrade', (r, other, first) => {
    const lines = []; for (let i = 0; i < r.rawHeaders.length; i += 2) lines.push(`${r.rawHeaders[i]}: ${r.rawHeaders[i + 1]}`);
    socket.write(`HTTP/1.1 101 Switching Protocols\r\n${lines.join('\r\n')}\r\n\r\n`); if (first.length) socket.write(first); if (head.length) other.write(head);
    other.on('error', () => socket.destroy()); other.on('close', () => socket.destroy()); socket.on('close', () => other.destroy()); other.pipe(socket); socket.pipe(other);
  });
  up.end();
});
server.requestTimeout = 0; server.keepAliveTimeout = 75_000; // long uploads, and Render's own connections
const port = Number(process.env.PORT) || 10000;
server.on('error', (e) => fail(e.message));
server.listen(port, '0.0.0.0', () => { console.log(`One server for three agents, on port ${port}, for ${SITE}`); if (memoryMb && memoryMb < 1900) console.warn(`This service has ${memoryMb} MB of memory. Video editing needs 2 GB, so larger videos and exports can fail.`); agents.forEach(launch); });

function stop() {
  if (closing) return; closing = true; server.close(); const left = agents.filter((a) => a.child);
  const done = () => { if (!agents.some((a) => a.child)) process.exit(0); };
  for (const a of left) { a.child.once('exit', () => setImmediate(done)); a.child.kill('SIGTERM'); } done(); setTimeout(() => process.exit(0), 20_000).unref();
}
process.on('SIGTERM', stop); process.on('SIGINT', stop);

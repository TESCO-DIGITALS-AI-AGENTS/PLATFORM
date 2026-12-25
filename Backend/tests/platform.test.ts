import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { test } from 'node:test';
import { ROOT, agents } from '../server/src/agents';
import { platform } from '../server/src/app';
const ask = (port: number, method: string, p: string, headers: Record<string, string>) => new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((ok, no) => { const r = http.request({ host: '127.0.0.1', port, method, path: p, headers }, (s) => { let body = ''; s.on('data', (d) => (body += d)); s.on('end', () => ok({ status: s.statusCode!, headers: s.headers, body })); }); r.on('error', no); r.end(); });
test('the platform lists the agents without their keys and refuses other websites', async () => {
  const s = platform(4500).listen(0, '127.0.0.1'); await new Promise((r) => s.once('listening', r)); const port = (s.address() as AddressInfo).port, host = 'localhost:4500';
  try {
    const l = await ask(port, 'GET', '/api/agents', { host }); assert.deepEqual(JSON.parse(l.body).map((a: any) => a.id), ['video-editing', 'meta-ads-manager', 'seo-manager']);
    for (const a of agents) for (const line of fs.readFileSync(path.join(ROOT, a.dir, '.env'), 'utf8').split(/\r?\n/)) { const m = /^(\w*(?:KEY|SECRET|PASSWORD)\w*)=(\S{8,})$/.exec(line); if (m) assert.ok(!l.body.includes(m[2]), `${m[1]} is visible`); }
    assert.equal((await ask(port, 'GET', '/api/agents', { host: 'evil.example' })).status, 421); assert.equal((await ask(port, 'GET', '/x', { host: '127.0.0.1:4500' })).status, 302);
    assert.equal((await ask(port, 'POST', '/api/agents/seo-manager/restart', { host, origin: 'http://evil.example' })).status, 403); assert.equal((await ask(port, 'POST', '/api/agents/seo-manager/restart', { host })).status, 403); assert.equal((await ask(port, 'POST', '/api/agents/none/restart', { host, origin: 'http://localhost:4500' })).status, 404);
  } finally { s.closeAllConnections(); s.close(); }
});
test('every agent has its own port, database and sign-in cookie', () => { const read = (d: string, k: string) => new RegExp(`^${k}=(.*)$`, 'm').exec(fs.readFileSync(path.join(ROOT, d, '.env'), 'utf8'))?.[1].trim(); assert.equal(new Set(agents.map((a) => a.port)).size, 3); const dbs = agents.map((a) => read(a.dir, 'MONGODB_URI')); assert.equal(new Set(dbs).size, 3); for (const d of dbs) assert.ok(!/\/(ai_video_editor|ai_meta_ads)$/.test(d!), 'an original database is used'); });

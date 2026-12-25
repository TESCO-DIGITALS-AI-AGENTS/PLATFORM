import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { resetMeta, startClaude, startMeta } from './fakes';

/** Starts the real app against a throwaway database and the stand-in servers. */
export async function boot(extra: Record<string, string> = {}) {
  const [meta, claude] = await Promise.all([startMeta(), startClaude()]), storage = await fs.mkdtemp(path.join(os.tmpdir(), 'metaads-')), db = `ai_meta_ads_test_${process.pid}_${Date.now()}`;
  Object.assign(process.env, { NODE_ENV: 'test', APP_SECRET: 'x'.repeat(64), MONGODB_URI: `mongodb://127.0.0.1:27017/${db}`, STORAGE_DIR: storage, META_APP_ID: '424242', META_APP_SECRET: 'test-app-secret', META_GRAPH_BASE: meta.url, META_API_VERSION: 'v27.0', ANTHROPIC_API_KEY: 'test-claude-key', CLAUDE_TEST_BASE: claude.url, PUBLIC_URL: 'http://localhost:4100', ...extra });
  resetMeta();
  const mongoose = (await import('mongoose')).default; await mongoose.connect(process.env.MONGODB_URI!);
  const { app } = await import('../backend/src/app'); await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  const server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const client = () => {
    let cookie = '';
    const call = async (method: string, p: string, body?: unknown, headers: Record<string, string> = {}) => {
      const r = await fetch(url + p, { method, redirect: 'manual', headers: { ...(cookie ? { cookie } : {}), ...(body !== undefined && !Buffer.isBuffer(body) ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body === undefined ? undefined : Buffer.isBuffer(body) ? new Uint8Array(body) : JSON.stringify(body) });
      const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
      const buf = Buffer.from(await r.arrayBuffer()); let json: any; try { json = JSON.parse(buf.toString()); } catch { /* files and streams */ }
      return { status: r.status, json, buf, headers: r.headers };
    };
    return { call, get: (p: string) => call('GET', p), post: (p: string, b: unknown = {}) => call('POST', p, b), put: (p: string, b: unknown) => call('PUT', p, b) };
  };
  const c = client();
  const signUp = () => c.post('/api/auth/signup', { email: 'Owner@Example.com', name: 'Owner', password: 'long-enough-password' });
  const connect = async () => { const { json } = await c.get('/api/meta/login'); const state = new URL(json.url).searchParams.get('state'); return c.get(`/api/meta/callback?code=abc&state=${state}`); };
  const stop = async () => { server.closeAllConnections(); server.close(); await mongoose.connection.dropDatabase(); await mongoose.disconnect(); meta.close(); claude.close(); await fs.rm(storage, { recursive: true, force: true }); };
  return { url, client, c, signUp, connect, stop, mongoose };
}

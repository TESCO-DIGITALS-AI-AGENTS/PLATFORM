/** Drives the real server over HTTP and WebSocket, with its own database and storage folder. */
import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { WebSocket } from 'ws';
import { ROOT, ffmpeg, probe } from '@ave/video-engine';
import { makeMedia } from './make-media';

const PORT = 4177, BASE = `http://127.0.0.1:${PORT}`, DIR = path.join(ROOT, 'tests/output/api'), DB = 'mongodb://127.0.0.1:27017/ai_video_editor_test';
let server: ChildProcess, log = '', M = '';
async function boot() {
  server = spawn(process.execPath, ['--import', 'tsx', 'backend/src/server.ts'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', MONGODB_URI: DB, STORAGE_DIR: path.join(DIR, 'storage'), STORAGE_DRIVER: 'local', ANTHROPIC_API_KEY: '', SESSION_COOKIE: 'ave_session' } });
  server.stdout!.on('data', (d) => (log += d)); server.stderr!.on('data', (d) => (log += d));
  for (let i = 0; i < 200; i++) { if (await fetch(`${BASE}/api/health`).then((r) => r.ok).catch(() => false)) return; if (server.exitCode !== null) break; await new Promise((r) => setTimeout(r, 200)); } throw new Error(`Server did not start:\n${log}`);
}
const halt = () => new Promise<void>((r) => { if (server.exitCode !== null) return r(); server.once('exit', () => r()); server.kill(); });
class User {
  cookie = ''; events: any[] = [];
  async raw(method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
    const bin = body instanceof Uint8Array;
    const r = await fetch(BASE + url, { method, headers: { cookie: this.cookie, ...(body && !bin ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? (bin ? (body as any) : JSON.stringify(body)) : undefined });
    const c = r.headers.getSetCookie().find((x) => x.startsWith('ave_session=')); if (c) this.cookie = c.split(';')[0]; return r;
  }
  async call(method: string, url: string, body?: unknown, want = 200) { const r = await this.raw(method, url, body), j: any = await r.json(); assert.equal(r.status, want, `${method} ${url}: ${JSON.stringify(j).slice(0, 300)}`); return j; }
  listen() { return new Promise<void>((ok, no) => { const w = new WebSocket(`ws://127.0.0.1:${PORT}/ws`, { headers: { cookie: this.cookie } }); w.on('open', () => ok()); w.on('error', no); w.on('message', (d) => this.events.push(JSON.parse(String(d)))); }); }
  async upload(file: string, o: object, chunk = 3_000_000) {
    const data = fs.readFileSync(file), { id, received } = await this.call('POST', '/api/uploads', { name: path.basename(file), size: data.length, ...o }); let at = received, last: any;
    while (at < data.length) { last = await this.call('PUT', `/api/uploads/${id}?offset=${at}`, new Uint8Array(data.subarray(at, at + chunk))); at = last.received; } return last.asset;
  }
}
const until = async <T,>(fn: () => Promise<T | false | undefined | null>, secs = 90): Promise<T> => { const end = Date.now() + secs * 1000; while (Date.now() < end) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 400)); } throw new Error(`Timed out.\n${log.slice(-1500)}`); };
const a = new User(), b = new User(); let pid = '', vid = '', jobId = '';

before(async () => { M = await makeMedia(); fs.rmSync(DIR, { recursive: true, force: true }); const c = await mongoose.createConnection(DB).asPromise(); await c.dropDatabase(); await c.close(); await boot(); });
after(async () => { await halt(); });

test('accounts: sign-up, sign-in, wrong password, private by default', async () => {
  await a.call('GET', '/api/projects', undefined, 401);
  await a.call('POST', '/api/auth/register', { email: 'a@example.com', password: 'short', name: 'A' }, 400);
  await a.call('POST', '/api/auth/register', { email: 'A@example.com', password: 'long enough', name: 'Asha' });
  await b.call('POST', '/api/auth/register', { email: 'b@example.com', password: 'long enough', name: 'Bala' });
  await new User().call('POST', '/api/auth/register', { email: 'a@example.com', password: 'long enough', name: 'A' }, 409);
  await new User().call('POST', '/api/auth/login', { email: 'a@example.com', password: 'wrong one' }, 401);
  const c = new User(); await c.call('POST', '/api/auth/login', { email: 'a@example.com', password: 'long enough' }); await c.call('GET', '/api/auth/me'); const old = c.cookie; await c.call('POST', '/api/auth/logout'); c.cookie = old; await c.call('GET', '/api/auth/me', undefined, 401);
  assert.equal((await a.raw('POST', '/api/projects', { name: 'x' }, { origin: 'http://evil.example' })).status, 403);
  await a.listen();
});
test('uploads: unsupported files refused, resumes after a break, original kept byte for byte', async () => {
  pid = (await a.call('POST', '/api/projects', { name: 'First film' })).id;
  await a.call('POST', '/api/uploads', { name: 'notes.exe', size: 10, projectId: pid }, 400);
  await b.call('POST', '/api/uploads', { name: 'x.mp4', size: 10, projectId: pid }, 404);
  const f = path.join(M, 'footage.mp4'), data = fs.readFileSync(f), o = { name: 'footage.mp4', size: data.length, projectId: pid };
  const { id } = await a.call('POST', '/api/uploads', o); await a.call('PUT', `/api/uploads/${id}?offset=0`, new Uint8Array(data.subarray(0, 100_000)));
  const again = await a.call('POST', '/api/uploads', o); assert.deepEqual([again.id, again.received], [id, 100_000]);
  assert.equal((await a.call('PUT', `/api/uploads/${id}?offset=5`, new Uint8Array(10))).received, 100_000, 'a wrong offset changes nothing');
  vid = (await a.upload(f, { projectId: pid })).id; assert.equal(vid, id);
  const p = await until(async () => { const p = await a.call('GET', `/api/projects/${pid}`); return p.timeline.clips.length && p; });
  const s = p.assets.find((x: any) => x.id === vid); assert.ok(s.analysis.scenes.length >= 4); assert.equal(p.timeline.clips[0].assetId, vid, 'footage lands on the timeline');
  assert.ok(Buffer.from(await (await a.raw('GET', s.url)).arrayBuffer()).equals(data));
  const r = await a.raw('GET', s.proxyUrl, undefined, { range: 'bytes=0-99' }); assert.equal(r.status, 206); await r.arrayBuffer();
  for (const u of [s.thumbUrl, s.analysis.sprite.url, s.analysis.scenes[0].thumb]) { const x = await a.raw('GET', u); assert.equal(x.status, 200, u); await x.arrayBuffer(); }
  assert.equal((await b.raw('GET', s.url)).status, 404, 'other people cannot open it');
  assert.ok(a.events.some((e) => e.type === 'asset' && e.asset.stage) && a.events.some((e) => e.type === 'timeline'), 'progress arrives live');
  const mp3 = await a.raw('GET', `/api/assets/${vid}/audio`); assert.equal(mp3.status, 200); assert.ok((await mp3.arrayBuffer()).byteLength > 10_000);
});
test('an .mpeg voice note is converted to MP3', async () => {
  const src = path.join(M, 'speech.wav'), make = async (n: string, args: string[]) => { const f = path.join(DIR, n); await ffmpeg([...args, f]); return f; };
  const ready = (id: string) => until(async () => (await a.call('GET', '/api/library')).find((y: any) => y.id === id && y.status !== 'processing'));
  // MP3 sound under an .mpeg name (WhatsApp), MP2 sound, and a real MPEG video used for its sound.
  const files = [await make('WhatsApp Audio 1.mpeg', ['-i', src, '-c:a', 'libmp3lame', '-f', 'mp3']), await make('mp2.mpeg', ['-i', src, '-c:a', 'mp2', '-f', 'mp2']), await make('film.mpeg', ['-i', path.join(M, 'clip.mov'), '-c:v', 'mpeg2video', '-c:a', 'mp2', '-f', 'mpeg'])];
  for (const f of files) {
    const x = await ready((await a.upload(f, { projectId: null, role: 'voiceover' })).id); assert.equal(x.status, 'ready', x.error); assert.equal(x.kind, 'audio'); assert.equal(x.name, path.basename(f).replace('.mpeg', '.mp3'));
    const out = path.join(DIR, 'converted.bin'); fs.writeFileSync(out, Buffer.from(await (await a.raw('GET', x.url)).arrayBuffer())); const p = await probe(out); assert.deepEqual([p.format, p.audioCodec, p.kind], ['mp3', 'mp3', 'audio']); assert.ok(Math.abs(p.duration - (await probe(f)).duration) < 0.3);
    const dir = path.join(DIR, 'storage'), left = (fs.readdirSync(dir, { recursive: true }) as string[]).filter((n) => n.includes(x.id) && /original/.test(n)); assert.deepEqual(left.map((n) => path.basename(n)), ['original.mp3']);
    await a.call('DELETE', `/api/assets/${x.id}`);
  }
  const v = await ready((await a.upload(files[2], { projectId: null, role: 'footage' })).id); assert.equal(v.status, 'failed'); assert.match(v.error, /MP4/); await a.call('DELETE', `/api/assets/${v.id}`);
});
test('a damaged file fails with a clear message', async () => {
  const f = path.join(DIR, 'broken.mp4'); fs.writeFileSync(f, Buffer.alloc(5000, 7)); const x = await a.upload(f, { projectId: pid });
  const d = await until(async () => (await a.call('GET', `/api/projects/${pid}`)).assets.find((y: any) => y.id === x.id && y.status === 'failed')); assert.ok(d.error.length > 10); assert.ok(!/ffmpeg|Error:/i.test(d.error), d.error); await a.call('DELETE', `/api/assets/${x.id}`);
});
test('editing: operations, history, undo, redo, refused edits', async () => {
  const u = `/api/projects/${pid}`; const len0 = (await a.call('GET', u)).timeline.clips[0].end;
  const e = await a.call('POST', `${u}/ops`, { ops: [{ op: 'remove_range', input: { from: 0, to: 2 } }] }); assert.ok(Math.abs(e.timeline.clips[0].start - 2) < 0.05); assert.ok(e.canUndo);
  assert.equal((await a.call('POST', `${u}/undo`)).timeline.clips[0].start, 0); assert.ok(Math.abs((await a.call('POST', `${u}/redo`)).timeline.clips[0].start - 2) < 0.05); await a.call('POST', `${u}/redo`, undefined, 409);
  assert.match((await a.call('POST', `${u}/ops`, { ops: [{ op: 'split_clip', input: { at: 999 } }] }, 422)).error, /\w/); await a.call('POST', `${u}/ops`, { ops: [{ op: 'nope', input: {} }] }, 422);
  await b.call('POST', `${u}/ops`, { ops: [{ op: 'split_clip', input: { at: 1 } }] }, 404);
  const many = await Promise.all([1, 2, 3].map((n) => a.call('POST', `${u}/ops`, { ops: [{ op: 'add_text', input: { text: `T${n}`, start: 0, duration: 1 } }] }))); assert.equal(Math.max(...many.map((m) => m.timeline.texts.length)), 3, 'simultaneous edits are all kept');
  const h = await a.call('GET', `${u}/history`); assert.equal(h.items[0].index, h.head); assert.equal((await a.call('POST', `${u}/goto`, { index: 1 })).timeline.clips[0].end, len0);
  await a.call('DELETE', `/api/assets/${vid}`, undefined, 409); assert.match((await a.call('POST', `${u}/chat`, { text: 'hi' }, 503)).error, /ANTHROPIC_API_KEY/);
});
test('template project: brand kit, automatic first cut, export, quality report, download', async () => {
  const logo = await until(async () => { const l = (await a.call('GET', '/api/library')).find((x: any) => x.role === 'logo'); if (!l) { await a.upload(path.join(M, 'logo.png'), { role: 'logo' }); return null; } return l.status === 'ready' && l; });
  await a.call('PUT', '/api/brand', { name: 'REDVEIN', tagline: 'Bleed bold', primary: '#ffffff', accent: '#c8102e', background: '#0a0a0a', font: 'Anton', logoAssetId: logo.id, cardStyle: 'bold_slam' });
  await until(async () => (await a.call('GET', '/api/library')).filter((x: any) => x.builtin).every((x: any) => x.status === 'ready'), 120);
  const id = (await a.call('POST', '/api/projects', { name: 'Drop: "01"', templateId: 'street-drop', seconds: 8 })).id; await a.upload(path.join(M, 'footage.mp4'), { projectId: id }); await a.call('POST', `/api/projects/${id}/start`);
  const p = await until(async () => { const p = await a.call('GET', `/api/projects/${id}`); return p.recipe.done && p; }); assert.equal(p.recipe.error, ''); assert.equal(p.timeline.height, 1920);
  assert.equal(p.timeline.clips.at(-1).card.title, 'REDVEIN'); assert.equal(p.timeline.audio.length, 1); assert.ok(p.timeline.clips.length >= 4);
  jobId = (await a.call('POST', `/api/projects/${id}/exports`, { width: 360, height: 640, fps: 24, quality: 'draft', container: 'mp4' })).id;
  // The first export after a code change also builds the title renderer.
  const j = await until(async () => (await a.call('GET', '/api/exports')).find((x: any) => x.id === jobId && !['queued', 'rendering', 'checking'].includes(x.status)), 300); assert.equal(j.status, 'done', `${j.error}\n${log.slice(-1500)}`); assert.ok(j.report.passed, JSON.stringify(j.report)); assert.ok(Math.abs(j.duration - 8) < 0.3, String(j.duration));
  const r = await a.raw('GET', `${j.url}?download=1`), out = path.join(DIR, 'download.mp4'); assert.match(r.headers.get('content-disposition')!, /Drop 01 360x640\.mp4/); fs.writeFileSync(out, Buffer.from(await r.arrayBuffer())); const i = await probe(out); assert.deepEqual([i.width, i.height], [360, 640]);
  assert.ok(a.events.filter((e) => e.type === 'job' && e.job.status === 'rendering').length > 3); assert.equal((await b.raw('GET', j.url)).status, 404);
});
test('a restart in the middle of an export picks it up again', async () => {
  const id = (await a.call('POST', `/api/projects/${pid}/exports`, { width: 640, height: 360, fps: 24, quality: 'draft', container: 'mp4', maxDuration: 3 })).id;
  await until(async () => (await a.call('GET', '/api/exports')).find((x: any) => x.id === id && x.status === 'rendering')); await halt(); await boot();
  const j = await until(async () => (await a.call('GET', '/api/exports')).find((x: any) => x.id === id && ['done', 'failed'].includes(x.status))); assert.equal(j.status, 'done');
  const c = (await a.call('POST', `/api/projects/${pid}/exports`, { width: 1280, height: 720, fps: 30, quality: 'high', container: 'mp4' })).id; await new Promise((r) => setTimeout(r, 1500)); await a.call('POST', `/api/exports/${c}/cancel`);
  await until(async () => (await a.call('GET', '/api/exports')).find((x: any) => x.id === c && x.status === 'cancelled')); await a.call('DELETE', `/api/exports/${c}`); await a.call('DELETE', `/api/projects/${pid}`); await a.call('GET', `/api/projects/${pid}`, undefined, 404); assert.ok((await a.call('GET', '/api/exports')).length >= 2, 'finished exports stay');
});
test('older projects, prepared previews, sound syncing and sound exports', async () => {
  await a.listen(); // the server was restarted by the test before
  const id = (await a.call('POST', '/api/projects', { name: 'Tools', format: 'youtube' })).id, u = `/api/projects/${id}`; await a.upload(path.join(M, 'footage.mp4'), { projectId: id }); await a.upload(path.join(M, 'recorder.wav'), { projectId: id, role: 'voiceover' });
  let p = await until(async () => { const p = await a.call('GET', u); return p.timeline.clips.length && p.assets.filter((x: any) => x.projectId === id).every((x: any) => x.status === 'ready') && p; });
  // Take every field added by the upgrade out of the stored project, as if it had been saved by the first version.
  const db = await mongoose.createConnection(DB).asPromise(), rev = db.collection('revisions'), doc: any = await rev.findOne({ projectId: new mongoose.Types.ObjectId(id), index: p.revision });
  for (const c of doc.timeline.clips) for (const k of Object.keys(c)) if (!['id', 'kind', 'assetId', 'start', 'end', 'speed', 'ramp', 'volume', 'fadeIn', 'fadeOut', 'denoise', 'fit', 'focusX', 'focusY', 'motion', 'grade', 'transition', 'background', 'card', 'label'].includes(k)) delete c[k];
  await rev.updateOne({ _id: doc._id }, { $set: { timeline: doc.timeline } }); await db.close(); const old = await a.call('GET', u); assert.deepEqual(old.timeline, p.timeline, 'an old project opens unchanged');
  const clip = p.timeline.clips[0].id, vid2 = p.timeline.clips[0].assetId; await a.call('POST', `${u}/ops`, { ops: [{ op: 'trim_clip', input: { clipId: clip, start: 1, end: 7 } }, { op: 'set_reverse', input: { items: [clip], reverse: true } }] });
  const e = await until(async () => a.events.find((x) => x.type === 'prepared' && x.assetId === vid2 && x.key.startsWith('v_') && x.copy.status === 'ready')); const f = await a.raw('GET', e.copy.url, undefined, { range: 'bytes=0-99' }); assert.equal(f.status, 206); await f.arrayBuffer(); assert.equal((await b.raw('GET', e.copy.url)).status, 404);
  p = await a.call('GET', u); assert.equal(p.prepared[`${vid2}/${e.key}`].status, 'ready'); await a.call('POST', `${u}/ops`, { ops: [{ op: 'set_reverse', input: { items: [clip], reverse: false } }] });
  const rec = p.assets.find((x: any) => x.name === 'recorder.wav').id, s = await a.call('POST', `${u}/sync-audio`, { clipId: clip, assetId: rec }); assert.ok(Math.abs(s.timeline.audio[0].offset - 2.37) < 0.02, String(s.timeline.audio[0].offset)); assert.equal(s.timeline.clips[0].volume, 0);
  const job = (await a.call('POST', `${u}/exports`, { width: 1280, height: 720, fps: 30, quality: 'high', container: 'mp3', audioBitrate: 192 })).id, j = await until(async () => (await a.call('GET', '/api/exports')).find((x: any) => x.id === job && ['done', 'failed'].includes(x.status))); assert.equal(j.status, 'done', j.error); assert.ok(j.report.passed); assert.equal((await a.raw('GET', j.thumbUrl)).status, 200);
  const r = await a.raw('GET', `${j.url}?download=1`), out = path.join(DIR, 'sound.mp3'); assert.match(r.headers.get('content-disposition')!, /\.mp3/); fs.writeFileSync(out, Buffer.from(await r.arrayBuffer())); const i = await probe(out); assert.equal(i.kind, 'audio'); assert.ok(Math.abs(i.duration - 6) < 0.2);
  const me = await a.call('PATCH', '/api/auth/me', { approval: 'always', analyseUploads: false }); assert.deepEqual(me.user.settings, { approval: 'always', analyseUploads: false, askFirst: true, checkExports: true });
});

test('brief, style guides, following a subject, approval and files for other programs', async () => {
  await a.listen(); const id = (await a.call('POST', '/api/projects', { name: 'Studio', format: 'youtube' })).id, u = `/api/projects/${id}`; await a.upload(path.join(M, 'green.mp4'), { projectId: id });
  let p = await until(async () => { const p = await a.call('GET', u); return p.timeline.clips.length && p.assets.filter((x: any) => x.projectId === id).every((x: any) => x.status === 'ready') && p; });
  await a.call('PUT', `${u}/brief`, { brief: { platform: 'Instagram', audience: 'Runners' } }); p = await a.call('GET', u); assert.equal(p.brief.platform, 'Instagram'); assert.equal(p.guideId, null); assert.ok(a.events.some((e) => e.type === 'project' && e.projectId === id && e.brief.audience === 'Runners'));
  await b.call('PUT', `${u}/brief`, { brief: { platform: 'X' } }, 404); await a.call('PUT', `${u}/brief`, { guideId: 'nope' }, 404);
  // A guide put in place by hand, since studying a reference needs the AI.
  const db = await mongoose.createConnection(DB).asPromise(); await db.collection('users').updateOne({ email: 'a@example.com' }, { $set: { guides: [{ id: 'g1', name: 'Fast sport', points: ['Cut on every beat'], sourceName: 'ref.mp4', styleId: null, shotLength: 1.2, createdAt: new Date().toISOString() }] } }); await db.close();
  await a.call('PUT', `${u}/brief`, { guideId: 'g1' }); let g = await a.call('PATCH', '/api/guides/g1', { name: 'Sport', points: ['Cut on every beat', ' ', 'Bold type'] }); assert.deepEqual([g.guides[0].name, g.guides[0].points], ['Sport', ['Cut on every beat', 'Bold type']]); await b.call('PATCH', '/api/guides/g1', { name: 'X' }, 404);
  assert.equal((await a.call('GET', u)).guideId, 'g1'); g = await a.call('DELETE', '/api/guides/g1'); assert.equal(g.guides.length, 0); assert.equal((await a.call('GET', u)).guideId, null);
  const clip = p.timeline.clips[0], s = 2, box = { x: (640 + 160 * Math.sin(s * 2)) / 1280, y: (350 + 40 * Math.cos(s * 3)) / 720, w: 0.4, h: 0.7 };
  const f = await a.call('POST', `${u}/track`, { clipId: clip.id, at: s - clip.start, box, use: 'blur' }); assert.ok(f.timeline.clips[0].keys.areaX.length > 3); assert.equal(f.timeline.clips[0].blur.where, 'inside'); await a.call('POST', `${u}/track`, { clipId: clip.id, at: 999, box, use: 'blur' }, 400);
  await a.call('POST', `${u}/ops`, { ops: [{ op: 'approve_shots', input: { clips: [clip.id], approved: true } }] }); await a.call('POST', `${u}/ops`, { ops: [{ op: 'set_speed', input: { clips: [clip.id], speed: 2 } }] }, 422);
  await a.call('POST', `${u}/ops`, { ops: [{ op: 'add_cue', input: { start: 0.5, end: 1.5, text: 'Hello there' } }] });
  for (const [name, has] of [['cuts.csv', 'green'], ['cuts.edl', 'TITLE'], ['captions.srt', 'Hello there'], ['guide.md', 'green']] as const) { const r = await a.raw('GET', `${u}/files/${name}`), t = await r.text(); assert.equal(r.status, 200, name); assert.match(r.headers.get('content-disposition')!, /attachment/); assert.ok(t.includes(has), `${name}: ${t.slice(0, 200)}`); assert.equal((await b.raw('GET', `${u}/files/${name}`)).status, 404); }
  assert.equal((await a.raw('GET', `${u}/files/other.txt`)).status, 404);
});

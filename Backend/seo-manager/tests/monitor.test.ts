import assert from 'node:assert/strict';
import net, { type AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { startGoogle, startSite, type Later } from './fakes';
let url = '', cookie = '', mongoose: any, server: any, M: any, W: any, own: any, rival: any, google: any, post: any, S = '', id = '', other = '';
const mine: Later = {}, theirs: Later = {}, mails: string[] = [];
const call = async (method: string, p: string, body?: unknown) => { const r = await fetch(`${url}/api${p}`, { method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }), set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0]; return { status: r.status, json: (await r.json()) as any }; };
const ok = (r: any) => { assert.equal(r.status, 200, JSON.stringify(r.json)); return r.json; };
/** A mail server that keeps what it is given. */
const startPost = () => new Promise<any>((done) => { const s = net.createServer((c) => { let data = false, text = ''; c.write('220 test\r\n'); c.on('error', () => {}); c.on('data', (d) => { if (data) { text += d; if (text.endsWith('\r\n.\r\n')) { mails.push(text); text = ''; data = false; c.write('250 ok\r\n'); } return; } for (const l of String(d).split('\r\n').filter(Boolean)) { if (/^DATA/i.test(l)) { data = true; c.write('354 go\r\n'); } else if (/^QUIT/i.test(l)) c.end('221 bye\r\n'); else c.write('250 ok\r\n'); } }); }); s.listen(0, '127.0.0.1', () => done(s)); });
before(async () => {
  [own, rival, google, post] = await Promise.all([startSite('', mine), startSite('', theirs), startGoogle(), startPost()]); rival.url = rival.url.replace('127.0.0.1', 'localhost');
  Object.assign(process.env, { NODE_ENV: 'test', APP_SECRET: 'x'.repeat(64), MONGODB_URI: `mongodb://127.0.0.1:27017/tesco_seo_test_m${process.pid}`, GOOGLE_TEST_BASE: google.url, SMTP_HOST: '127.0.0.1', SMTP_PORT: String((post.address() as AddressInfo).port), MAIL_FROM: 'agent@example.test', PUBLIC_URL: 'http://localhost:4503' });
  mongoose = (await import('mongoose')).default; await mongoose.connect(process.env.MONGODB_URI!); const { app } = await import('../backend/src/app'); M = await import('../backend/src/db'); W = await import('../backend/src/services/monitor'); await Promise.all(Object.values(mongoose.models).map((m: any) => m.init()));
  server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  ok(await call('POST', '/auth/signup', { email: 'a@b.co', name: 'A', password: 'long-enough-password' })); S = ok(await call('POST', '/sites', { url: own.url, name: 'Mine' }))._id;
});
after(async () => { server?.closeAllConnections(); server?.close(); post?.close(); await mongoose?.connection.dropDatabase(); await mongoose?.disconnect(); for (const s of [own, rival, google]) s?.close(); });
const due = async (m = id) => { await M.Monitor.updateOne({ _id: m }, { nextAt: new Date(0) }); await W.runDue(); }, row = async (m = id) => ok(await call('GET', '/monitors')).monitors.find((x: any) => x._id === m), alerts = async () => ok(await call('GET', '/alerts')).list;

test('a monitored site is checked by itself, right away and then on its schedule', async () => {
  id = ok(await call('POST', '/monitors', { kind: 'own', site: S, every: 'daily', hour: 6, zone: 'Asia/Kolkata' }))._id; assert.equal((await call('POST', '/monitors', { kind: 'own', site: S })).status, 409); await W.runDue();
  const m = await row(); assert.equal(m.last.status, 'done', m.last.error); assert.equal(m.done.speed, 42); assert.equal(m.running, false); assert.equal(m.last.first, true); assert.deepEqual(m.last.changes, []); assert.equal(new Date(m.nextAt).toISOString().slice(11, 16), '00:30'); assert.ok(+new Date(m.nextAt) > Date.now()); assert.deepEqual(await alerts(), []);
  assert.equal(await M.Audit.countDocuments({ auto: true, status: 'done' }), 1); assert.ok(await M.Task.countDocuments()); await W.runDue(); assert.equal(await M.Check.countDocuments(), 1);
});
test('an unchanged site gives no changes and no alerts', async () => { await due(); assert.equal(await M.Check.countDocuments(), 2); assert.deepEqual((await row()).last.changes, []); assert.deepEqual(await alerts(), []); });
test('changes are found, serious ones become alerts, and one email is sent', async () => {
  assert.equal((await call('PUT', '/alerts/email', { on: true, to: 'nonsense' })).status, 400); ok(await call('PUT', '/alerts/email', { on: true, to: 'owner@example.test' })); mine.changed = true; await due();
  const c = (await row()).last.changes, at = (k: string) => c.find((x: any) => x.id === k); assert.match(at('new:broken').pages[0].url, /gone-too/); assert.equal(at('new:broken').level, 'high'); assert.equal(at('fixed:description').level, 'good'); assert.match(at('text:title').pages[0].note, /Before: .*Now: /);
  const a = await alerts(); assert.deepEqual(a.map((x: any) => x.kind).sort().filter((k: string) => k.startsWith('new:')).slice(0, 1), ['new:broken']); assert.ok(!a.some((x: any) => x.kind.startsWith('fixed') || x.level === 'info')); assert.equal(mails.length, 1); assert.match(mails[0], /owner@example\.test/); assert.match(mails[0], /gone-too/);
  assert.equal(await M.Check.countDocuments({ pages: { $exists: true } }), 1); await due(); assert.equal((await alerts()).length, a.length); assert.equal(mails.length, 1);
});
test('a short hiccup is ignored, an outage is one alert, and the recovery is reported', async () => {
  const n = (await alerts()).length; mine.hiccup = 1; await due(); assert.equal((await alerts()).length, n); mine.down = true; await due(); await due(); const m = await row(); assert.equal(m.last.status, 'failed'); assert.ok(m.done.score > 0); assert.ok(+new Date(m.nextAt) - Date.now() <= 3600e3);
  assert.equal((await alerts()).filter((x: any) => x.kind === 'down').length, 1); assert.equal(await M.Check.countDocuments({ status: 'failed' }), 1); mine.down = false; await due(); assert.equal((await alerts())[0].kind, 'up'); assert.equal((await alerts()).length, n + 2);
});
test('a competitor is followed, and its changes come as one quiet notice', async () => {
  assert.equal((await call('POST', '/monitors', { kind: 'competitor', site: S, url: own.url })).status, 400); other = ok(await call('POST', '/monitors', { kind: 'competitor', site: S, url: rival.url, name: 'Rival' }))._id; await W.runDue(); assert.ok((await row(other)).done.score > 0); theirs.changed = true; await due(other);
  const a = (await alerts()).filter((x: any) => x.name === 'Rival'); assert.equal(a.length, 1); assert.deepEqual([a[0].kind, a[0].level], ['competitor', 'info']); assert.equal(await M.Audit.countDocuments({ status: 'done' }), await M.Check.countDocuments({ monitor: id, status: 'done' }));
});
test('pausing stops the schedule, but a check can still be asked for', async () => { ok(await call('PUT', `/monitors/${id}`, { active: false })); const n = await M.Check.countDocuments(); await due(); assert.equal(await M.Check.countDocuments(), n); ok(await call('POST', `/monitors/${id}/run`)); await W.runDue(); assert.equal(await M.Check.countDocuments(), n + 1); assert.equal((await call('PUT', `/monitors/${id}`, { zone: 'Mars/Base' })).status, 400); });
test('two servers never do the same check', async () => { ok(await call('PUT', `/monitors/${id}`, { active: true })); await M.Monitor.updateOne({ _id: id }, { nextAt: new Date(0), lease: new Date(Date.now() + 1e6) }); const n = await M.Check.countDocuments(); await W.runDue(); assert.equal(await M.Check.countDocuments(), n); assert.equal((await row()).running, true); assert.equal((await call('POST', `/monitors/${id}/run`)).status, 409); });
test('alerts can be read, monitoring is private, and removing it removes its history', async () => {
  assert.ok(ok(await call('GET', '/alerts?count=1')).unread > 0); ok(await call('POST', '/alerts/read', {})); assert.equal(ok(await call('GET', '/alerts')).unread, 0);
  const { token, sha } = await import('../backend/src/lib/crypto'), u = await M.User.create({ email: 'x@y.zz', name: 'X', passHash: 'a:b' }), t = token(); await M.Session.create({ hash: sha(t), user: u._id, expires: new Date(Date.now() + 1e6) }); const me = cookie; cookie = `tesco_seo_session=${t}`; for (const [k, p] of [['GET', ''], ['POST', '/run'], ['DELETE', '']]) assert.equal((await call(k, `/monitors/${id}${p}`)).status, 404); assert.deepEqual([ok(await call('GET', '/monitors')).monitors, ok(await call('GET', '/alerts')).list], [[], []]); cookie = me;
  ok(await call('DELETE', `/monitors/${other}`)); assert.equal(await M.Check.countDocuments({ monitor: other }), 0); assert.equal(await M.Alert.countDocuments({ monitor: other }), 0); assert.ok(await M.Check.countDocuments({ monitor: id }));
});
test('certificates: expired, invalid, ending soon, and short-lived ones', async () => {
  const { certificateWarning: w } = await import('../backend/src/services/changes'), now = Date.now(), c = (from: number, to: number, error: string | null = null) => ({ validFrom: new Date(now + from * 864e5).toISOString(), validTo: new Date(now + to * 864e5).toISOString(), issuer: 'x', error });
  assert.match(w(c(-90, -1, 'CERT_HAS_EXPIRED'), now)!.title, /expired/); assert.match(w(c(-1, 80, 'SELF_SIGNED'), now)!.title, /not valid/); assert.equal(w(c(-80, 10), now)!.level, 'medium'); assert.equal(w(c(-88, 2), now)!.level, 'high'); assert.equal(w(c(-30, 60), now), null); assert.equal(w(c(-3, 4), now), null); assert.equal(w(null), null);
});
test('one slow answer is not an alarm', async () => { const { compare } = await import('../backend/src/services/changes'), shot = (score: number, ids: string[]): any => ({ score, speed: null, summary: {}, pages: [], issues: ids.map((id) => ({ id, level: 'medium', title: id, pages: [] })) }), level = (a: any, b: any) => compare(a, b)[0].level; assert.equal(level(shot(80, []), shot(73, ['slow'])), 'info'); assert.equal(level(shot(80, []), shot(73, ['x'])), 'medium'); assert.equal(level(shot(80, []), shot(60, ['slow'])), 'medium'); assert.equal(level(shot(80, []), shot(83, [])), 'info'); });
test('a refused connection names a bad certificate', async () => { const { refusal } = await import('../backend/src/services/changes'); assert.match(refusal('x.y could not be reached (CERT_HAS_EXPIRED).')!.title, /expired/); assert.match(refusal('x.y could not be reached (DEPTH_ZERO_SELF_SIGNED_CERT).')!.title, /not valid/); assert.equal(refusal('x.y could not be reached (ECONNREFUSED).'), null); });
test('a limited audit does not call unseen pages new, fixed or gone', async () => {
  const { compare } = await import('../backend/src/services/changes'), page = (url: string) => ({ url, title: url, description: '', h1: '', words: 1, noindex: false, schema: [] }), shot = (urls: string[], bad: string[], limited: boolean): any => ({ score: 80, speed: null, summary: { limited }, pages: urls.map(page), issues: bad.length ? [{ id: 'title', level: 'high', title: 'No page title', pages: bad.map((url) => ({ url })) }] : [] });
  assert.deepEqual(compare(shot(['a', 'b'], ['b'], true), shot(['a', 'c'], ['c'], true)), []); assert.deepEqual(compare(shot(['a'], [], false), shot(['a', 'c'], ['c'], false)).map((c) => c.id), ['new:title', 'pages-new']);
});

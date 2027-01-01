import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { boot } from './harness';

// A stand-in for Instagram. It never contacts the real one.
const start = { user: { user_id: '17841400000000001', username: 'asha.steel' }, perms: 'instagram_business_basic,instagram_business_manage_insights', plain: false, dead: false, refreshed: 0 }, ig = { ...start };
const MEDIA = [{ id: '1', media_type: 'VIDEO', media_product_type: 'REELS', caption: 'We lost 2 lakh on one bolt', permalink: 'https://www.instagram.com/reel/AAA/', timestamp: '2026-12-20T10:00:00+0000', like_count: 5, comments_count: 1 }, { id: '2', media_type: 'CAROUSEL_ALBUM', media_product_type: 'FEED', permalink: 'https://www.instagram.com/p/BBB/', timestamp: '2026-12-21T10:00:00+0000' }, { id: '3', media_type: 'IMAGE', media_product_type: 'FEED', caption: 'Old', permalink: 'https://www.instagram.com/p/CCC/', timestamp: '2020-12-21T10:00:00+0000' }, { id: '4', media_type: 'IMAGE', media_product_type: 'FEED', caption: 'On Instagram', permalink: 'https://www.instagram.com/p/DDD/?x=1', timestamp: '2026-12-22T10:00:00+0000' }];
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => {
    const u = new URL(req.url!, 'http://x'), q = u.searchParams, send = (s: number, o: unknown) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); }, no = (code: number) => send(400, { error: { message: 'refused by test', code } });
    if (u.pathname === '/oauth/access_token') { const p = new URLSearchParams(b); return p.get('client_secret') === 'ig-secret' && p.get('code') === 'abc' && p.get('redirect_uri')!.endsWith('/api/instagram/callback') ? send(200, { data: [{ access_token: 'SHORT', user_id: 1, permissions: ig.perms }] }) : send(400, { error_type: 'OAuthException', code: 400, error_message: 'bad code' }); }
    if (u.pathname === '/access_token') return q.get('access_token') === 'SHORT' && q.get('client_secret') === 'ig-secret' ? send(200, { access_token: 'IG_TOKEN', token_type: 'bearer', expires_in: 5183944 }) : no(190);
    if (u.pathname === '/refresh_access_token') { ig.refreshed++; return send(200, { access_token: 'IG_TOKEN', expires_in: 5183944 }); }
    if (ig.dead || req.headers.authorization !== 'Bearer IG_TOKEN') return no(190);
    if (u.pathname === '/v27.0/me') return send(200, { data: [{ ...ig.user, followers_count: 1200, media_count: 4 }] });
    if (u.pathname === '/v27.0/me/media') { const all = q.get('fields')!.includes('caption'); return ig.plain && all ? no(100) : send(200, { data: all ? MEDIA : MEDIA.map(({ caption, media_product_type, ...m }) => m) }); }
    const id = /^\/v27\.0\/(\d)\/insights$/.exec(u.pathname)?.[1]; if (!id) return send(404, {}); if (id === '3' || (id === '1' && q.get('metric')!.includes('follows'))) return no(100);
    send(200, { data: q.get('metric')!.split(',').map((name, i) => ({ name, period: 'lifetime', values: [{ value: +id * 100 + i }] })) });
  });
});
let t: Awaited<ReturnType<typeof boot>>, c: typeof t.c;
before(async () => { await new Promise<void>((ok) => fake.listen(0, '127.0.0.1', ok)); t = await boot({ INSTAGRAM_APP_ID: 'ig-app', INSTAGRAM_APP_SECRET: 'ig-secret', INSTAGRAM_TEST_BASE: `http://127.0.0.1:${(fake.address() as AddressInfo).port}` }); c = t.c; await t.signUp(); });
after(async () => { await t.stop(); fake.closeAllConnections(); fake.close(); });
const state = async () => new URL((await c.get('/api/instagram/login')).json.url).searchParams.get('state'), back = async (q: string, who = c) => (await who.get(`/api/instagram/callback?${q}`)).headers.get('location')!;
const connect = async () => back(`code=abc&state=${await state()}`), account = async () => (await c.get('/api/instagram')).json.connection, posted = async () => (await c.get('/api/instagram/items?status=posted')).json as any[];

test('the sign-in asks for reading only, and each link works once and for one person', async () => {
  const u = new URL((await c.get('/api/instagram/login')).json.url); assert.equal(u.origin + u.pathname, 'https://www.instagram.com/oauth/authorize'); assert.equal(u.searchParams.get('client_id'), 'ig-app'); assert.equal(u.searchParams.get('scope'), 'instagram_business_basic,instagram_business_manage_insights'); assert.equal(u.searchParams.get('redirect_uri'), 'http://localhost:4100/api/instagram/callback');
  assert.match((await c.get('/api/instagram/start')).headers.get('location')!, /^https:\/\/www\.instagram\.com\/oauth/); assert.match((await t.client().get('/api/instagram/start')).headers.get('location')!, /\/instagram\/setup\?instagram=error/); assert.equal((await t.client().post('/api/instagram/sync')).status, 401);
  assert.match(await back(`error=access_denied&state=${await state()}`), /cancelled/); assert.match(await back(`code=bad&state=${await state()}`), /bad\+code/); assert.match(await back('code=abc&state=nope'), /expired/);
  assert.equal((await account()).connected, false); assert.equal((await c.post('/api/instagram/sync')).json.code, 'INSTAGRAM_NOT_CONNECTED');
  const s = await state(); assert.equal(await back(`code=abc&state=${s}`), 'http://localhost:4100/instagram/setup?instagram=connected'); assert.match(await back(`code=abc&state=${s}`), /expired/);
});
test('the browser sees the account but never the token, which is stored encrypted', async () => {
  const r = await c.get('/api/instagram'), a = r.json.connection; assert.deepEqual([a.live, a.username, a.followers, a.canReadResults], [true, 'asha.steel', 1200, true]); assert.ok(!r.buf.toString().includes('IG_TOKEN'));
  const { InstagramConnection } = await import('../backend/src/db'); assert.ok(!JSON.stringify(await InstagramConnection.find().lean()).includes('IG_TOKEN')); assert.equal((await c.get('/api/health')).json.keys.instagram, true);
});
test('posts come in once with their numbers, and a post written here keeps its text', async () => {
  const i = (await c.post('/api/instagram/items', { kind: 'caption', text: 'My own text.', submit: true })).json, at = `/api/instagram/items/${i._id}`; await c.post(`${at}/approve`, { text: i.text }); await c.post(`${at}/posted`, { url: 'https://www.instagram.com/p/DDD/' });
  assert.deepEqual((await c.post('/api/instagram/sync')).json, { added: 3, updated: 1, withoutNumbers: 1, total: 4 }); assert.deepEqual((await c.post('/api/instagram/sync')).json, { added: 0, updated: 4, withoutNumbers: 1, total: 4 });
  const l = await posted(), by = (s: string) => l.find((x) => x.url.includes(s)); assert.equal(l.length, 4); assert.equal(by('DDD').text, 'My own text.'); assert.equal(by('DDD').metrics.views, 400); assert.equal(by('AAA').kind, 'reel'); assert.deepEqual(by('AAA').metrics, { views: 100, reach: 101, likes: 102, comments: 103, saves: 104, shares: 105, follows: null }); assert.equal(by('BBB').kind, 'carousel'); assert.equal(by('BBB').metrics.follows, 206); assert.equal(by('BBB').hook, 'Carousel without a caption'); assert.equal(by('CCC').metrics, undefined); assert.ok((await account()).syncedAt);
});
test('the auditor uses these posts, and not those of an account connected before', async () => {
  const { claudeState, json } = await import('./fakes'); claudeState.reply = () => json({ headline: 'h', confidence: 'c', findings: [], doMore: [], stop: [], problem: 'hook', next: [] }); const audit = () => c.post('/api/instagram/run/audit', {});
  assert.equal((await audit()).json.output.numbers.posts.length, 3); ig.user = { user_id: '17841400000000002', username: 'other' }; await connect(); assert.equal((await audit()).json.code, 'NO_RESULTS'); ig.user = start.user; await connect(); assert.equal((await audit()).json.output.numbers.posts.length, 3);
});
test('works without captions, renews an older sign-in, and says when it ended or a permission is missing', async () => {
  const { InstagramConnection } = await import('../backend/src/db'); ig.plain = true; await InstagramConnection.updateOne({}, { tokenAt: new Date(Date.now() - 8 * 864e5), expiresAt: new Date(Date.now() + 864e5) }); assert.equal((await c.post('/api/instagram/sync')).json.total, 4); assert.equal(ig.refreshed, 1); assert.ok(Date.parse((await account()).expiresAt) > Date.now() + 50 * 864e5);
  ig.dead = true; const r = await c.post('/api/instagram/sync'); assert.equal(r.status, 409); assert.equal(r.json.code, 'INSTAGRAM_TOKEN'); assert.equal((await account()).live, false); ig.dead = false;
  ig.perms = 'instagram_business_basic'; await connect(); assert.equal((await c.post('/api/instagram/sync')).json.code, 'INSTAGRAM_SCOPE');
});
test('disconnecting forgets the sign-in and keeps the posts', async () => { await c.post('/api/instagram/disconnect'); assert.equal((await account()).connected, false); assert.equal((await posted()).length, 4); });

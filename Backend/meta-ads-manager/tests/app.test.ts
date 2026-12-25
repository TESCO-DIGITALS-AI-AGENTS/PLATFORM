import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { claudeState, json, metaState, resetMeta } from './fakes';
import { boot } from './harness';

let t: Awaited<ReturnType<typeof boot>>, c: typeof t.c, imageId = '';
const settings = (x: any = {}) => ({ mode: 'assistant', limits: { maxDailyTotal: 0, maxChangePct: 20, maxActionsPerDay: 5, minSpend: 500 }, allow: { pause: false, decrease: false, increase: false }, reports: { daily: false, weekly: true, monthly: true }, ...x });
const writes = () => metaState.calls.filter((x) => x.method === 'POST' && !x.path.startsWith('oauth'));
const png = async () => { const { render } = await import('../backend/src/ai/banner'); return render('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="red"/></svg>', 400); };
before(async () => { t = await boot(); c = t.c; });
after(() => t.stop());
beforeEach(() => { resetMeta(); claudeState.requests = []; });

const AI_PLAN = { campaignName: 'Glow Serum Launch', goal: 'traffic_clicks', goalReason: 'r', specialCategories: [], budgetType: 'daily', budgetAmount: 1000, budgetReason: 'r', startDate: null, endDate: null, places: [{ type: 'region', name: 'Tamil Nadu', country: 'India' }, { type: 'city', name: 'Atlantis', country: 'India' }], ageMin: 18, ageMax: 35, gender: 'all', interestIdeas: ['Skin care', 'Moon dust'], audienceReason: 'r', segments: [], automaticPlacements: false, placements: ['instagram_feed', 'instagram_stories'], placementReason: 'r', websiteUrl: 'https://shop.example/serum', callToAction: 'SHOP_NOW', ads: [1, 2, 3].map((i) => ({ name: `Ad ${i}`, primaryText: `Text ${i}`, headline: 'H', description: 'D' })), concepts: [], assumptions: [], questions: [] };

test('accounts: sign up once, sign in, other sites are refused', async () => {
  assert.equal((await c.get('/api/status')).status, 401);
  assert.equal((await c.post('/api/auth/signup', { email: 'a@b.co', name: 'x', password: 'short' })).status, 400);
  const r = await t.signUp(); assert.equal(r.status, 200); assert.match(r.headers.get('set-cookie')!, /HttpOnly.*SameSite=Lax/);
  assert.equal((await t.client().post('/api/auth/signup', { email: 'b@b.co', name: 'x', password: 'long-enough-password' })).status, 403);
  assert.equal((await t.client().post('/api/auth/signin', { email: 'owner@example.com', password: 'wrong-password' })).status, 401);
  assert.equal((await t.client().post('/api/auth/signin', { email: 'owner@example.com', password: 'long-enough-password' })).status, 200);
  assert.equal((await c.call('POST', '/api/meta/disconnect', {}, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await c.call('POST', '/api/auth/signin', { email: { $ne: null }, password: 'x' })).status, 400);
});
test('without Meta the app says so and shows no numbers', async () => { const r = await c.get('/api/overview'); assert.equal(r.status, 409); assert.equal(r.json.code, 'META_NOT_CONNECTED'); assert.equal((await c.get('/api/status')).json.meta.connected, false); });
test('Meta sign-in: state is single use, the token is encrypted and never leaves the server', async () => {
  assert.match((await c.get('/api/meta/callback?code=x&state=made-up')).headers.get('location')!, /meta=error/);
  const go = await c.get('/api/meta/start'); assert.equal(go.status, 302); assert.match(go.headers.get('location')!, /^https:\/\/www\.facebook\.com\/v[\d.]+\/dialog\/oauth\?.*state=/); assert.match((await t.client().get('/api/meta/start')).headers.get('location')!, /\/settings\?meta=error/);
  const { json: j } = await c.get('/api/meta/login'), u = new URL(j.url), state = u.searchParams.get('state'); assert.equal(u.hostname, 'www.facebook.com'); assert.equal(u.searchParams.get('scope'), 'ads_management,ads_read,business_management,pages_show_list,pages_read_engagement'); assert.ok(!j.url.includes('test-app-secret'));
  assert.match((await c.get(`/api/meta/callback?code=abc&state=${state}`)).headers.get('location')!, /meta=connected/); assert.match((await c.get(`/api/meta/callback?code=abc&state=${state}`)).headers.get('location')!, /meta=error/);
  const s = await c.get('/api/status'); assert.equal(s.json.meta.account.name, 'Test Shop'); assert.equal(s.json.meta.instagram.username, 'testshop');
  for (const secret of ['USER_LONG_TOKEN', 'test-app-secret', 'test-claude-key']) assert.ok(!s.buf.toString().includes(secret));
  const raw = await t.mongoose.connection.collection('connections').findOne({}); assert.ok(!JSON.stringify(raw).includes('USER_LONG_TOKEN'));
  assert.equal((await c.post('/api/meta/select', { pixelId: '444' })).json.pixel.name, 'Shop pixel'); assert.equal((await c.post('/api/meta/select', { accountId: 'act_999' })).status, 400);
});
test('an app without the Instagram and lead permissions still loads its Pages and says what is missing', async () => {
  const no = { code: 10, message: 'permission' }; metaState.failNext = { path: /^me\/accounts$/, times: 1, error: no }; const o = await c.get('/api/meta/options'); assert.equal(o.status, 200); assert.equal(o.json.pages[0].name, 'Test Page');
  metaState.failNext = { path: /leadgen_forms$/, times: 1, error: no }; const l = await c.get('/api/leadforms'); assert.equal(l.status, 422); assert.match(l.json.error, /leads_retrieval/);
});
test('dashboard numbers are Meta\'s numbers', async () => {
  const { json: o } = await c.get('/api/overview?preset=last_7d'); assert.equal(o.now.spend, 15000); assert.equal(o.now.reach, 41000); assert.equal(o.now.leads, 80); assert.equal(o.now.linkClicks, 1200); assert.equal(o.now.cpc, 12.5); assert.equal(o.now.costPerResult, 187.5); assert.equal(o.daily.length, 7); assert.equal(o.now.roas, null);
  metaState.insights = () => []; const { json: e } = await c.get('/api/overview'); assert.equal(e.now.empty, true); assert.equal(e.now.spend, 0); assert.equal(e.now.cpc, null);
});
test('a change needs a preview and an approval, and runs only once', async () => {
  const { json: a } = await c.post('/api/actions', { op: 'set_budget', params: { level: 'campaign', id: '1002', type: 'daily', amount: 3000 } });
  assert.equal(a.status, 'pending'); assert.equal(a.preview.risk, 'high'); assert.match(a.preview.lines[0].before, /2,000/); assert.equal(writes().length, 0);
  const both = await Promise.all([c.post(`/api/actions/${a._id}/approve`), c.post(`/api/actions/${a._id}/approve`)]); assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  assert.equal(writes().length, 1); assert.equal(metaState.objects.get('1002').daily_budget, '300000'); assert.match((await c.get('/api/log')).buf.toString(), /Raise the budget/);
});
test('an approval is refused when Meta changed after the preview', async () => {
  const { json: a } = await c.post('/api/actions', { op: 'set_budget', params: { level: 'campaign', id: '1002', type: 'daily', amount: 3000 } }); metaState.objects.get('1002').daily_budget = '900000';
  const { json: r } = await c.post(`/api/actions/${a._id}/approve`); assert.equal(r.status, 'expired'); assert.match(r.error, /changed on Meta/); assert.equal(writes().length, 0);
});
test('declined changes, foreign campaigns and deletes never reach Meta', async () => {
  const { json: a } = await c.post('/api/actions', { op: 'set_status', params: { level: 'campaign', id: '1001', status: 'PAUSED' } }); await c.post(`/api/actions/${a._id}/reject`); assert.equal((await c.post(`/api/actions/${a._id}/approve`)).status, 409);
  assert.equal((await c.post('/api/actions', { op: 'set_status', params: { level: 'campaign', id: '7777', status: 'PAUSED' } })).status, 403);
  assert.equal((await c.post('/api/actions', { op: 'set_status', params: { level: 'campaign', id: '1001', status: 'DELETED' } })).status, 400); assert.equal((await c.post('/api/actions', { op: 'delete', params: {} })).status, 400); assert.equal(writes().length, 0);
});
test('duplicate copies ad sets and ads, all paused', async () => {
  const { json: a } = await c.post('/api/actions', { op: 'duplicate', params: { level: 'campaign', id: '1001' } }); const { json: r } = await c.post(`/api/actions/${a._id}/approve`); assert.equal(r.status, 'done', r.error);
  const made = [...metaState.objects.values()].filter((x) => +x.id > 9000); assert.deepEqual(made.map((x) => x.kind), ['campaign', 'adset', 'ad', 'ad']); assert.ok(made.every((x) => x.status === 'PAUSED')); assert.equal(made[0].name, 'Diwali Sale - Copy'); assert.equal(made[1].campaign_id, made[0].id); assert.equal(made[3].adset_id, made[1].id);
});
test('schedule, rename, targeting, new ad set, new ad and new creative work', async () => {
  imageId = (await c.call('POST', '/api/media?name=serum.png', await png(), { 'Content-Type': 'image/png' })).json._id;
  const audience = { geo: [{ type: 'region', key: '1753', name: 'Tamil Nadu' }], ageMin: 20, ageMax: 40, gender: 'female' }, placements = { automatic: true, list: [] }, ad = { name: 'New ad', primaryText: 'Hi', headline: 'H', description: '', mediaId: imageId };
  const go = async (op: string, params: object) => { const a = await c.post('/api/actions', { op, params }); assert.equal(a.status, 200, a.json?.error); const r = (await c.post(`/api/actions/${a.json._id}/approve`)).json; assert.equal(r.status, 'done', r.error); return r; };
  await go('set_schedule', { id: '2001', end: '2027-02-01T10:00:00+05:30' }); assert.equal(metaState.objects.get('2001').end_time, '2027-02-01T10:00:00+05:30');
  await go('rename', { level: 'ad', id: '3001', name: 'Video A2' }); assert.equal(metaState.objects.get('3001').name, 'Video A2');
  await go('update_targeting', { id: '2001', audience, placements }); assert.deepEqual(metaState.objects.get('2001').targeting.genders, [2]);
  const s = await go('create_adset', { campaignId: '1001', name: 'New set', goal: 'leads_form', budget: { type: 'daily', amount: 500 }, audience, placements }); assert.equal(metaState.objects.get(s.result.id).status, 'PAUSED');
  const n = await go('create_ad', { adsetId: '2001', goal: 'traffic_clicks', link: 'https://shop.example', cta: 'SHOP_NOW', ad }); assert.equal(metaState.objects.get(n.result.id).status, 'PAUSED');
  await go('replace_creative', { adId: '3001', goal: 'traffic_clicks', link: 'https://shop.example', cta: 'SHOP_NOW', ad }); assert.ok(metaState.objects.get('3001').creative.creative_id);
  await go('create_audience', { kind: 'lookalike', name: 'Like buyers', sourceId: '52', percent: 2 }); await go('create_audience', { kind: 'instagram', name: 'IG', days: 90 });
  assert.equal(writes().filter((x) => x.path === 'act_111/adimages').length, 1, 'an image is uploaded once and reused');
});
test('builder: one sentence becomes a checked draft, then a paused campaign', async () => {
  claudeState.reply = () => json(AI_PLAN); const { json: d, status } = await c.post('/api/drafts', { prompt: 'Create an Instagram campaign to promote our new product. Target people aged 18-35 in Tamil Nadu with a daily budget of ₹1,000.' }); assert.equal(status, 200, d?.error);
  assert.deepEqual(d.plan.audience.geo, [{ type: 'region', key: '1753', name: 'Tamil Nadu, India' }]); assert.deepEqual(d.plan.audience.interests, [{ id: '6003', name: 'Skin care' }]); assert.deepEqual(d.advice.unmatched, ['Location "Atlantis"', 'Interest "Moon dust"']); assert.equal(d.plan.budget.amount, 1000); assert.equal(d.advice.reach.low, 2000000); assert.equal(writes().length, 0);
  assert.equal((await c.post('/api/actions', { op: 'launch_draft', params: { draftId: d._id, activate: false } })).status, 400);
  d.plan.variations.forEach((v: any) => (v.mediaId = imageId)); const saved = await c.put(`/api/drafts/${d._id}`, d.plan); assert.deepEqual(saved.json.problems, []);
  assert.match((await c.post(`/api/drafts/${d._id}/preview`, { ad: 0, placement: 'instagram_feed' })).json.src, /^https:\/\/www\.facebook\.com/);
  const { json: a } = await c.post('/api/actions', { op: 'launch_draft', params: { draftId: d._id, activate: false } }); const { json: r } = await c.post(`/api/actions/${a._id}/approve`); assert.equal(r.status, 'done', r.error);
  const camp = metaState.objects.get(r.result.campaignId), set = metaState.objects.get(r.result.adsetId); assert.equal(camp.status, 'PAUSED'); assert.equal(set.daily_budget, '100000'); assert.equal(set.targeting.age_max, 35); assert.deepEqual(set.targeting.publisher_platforms, ['instagram']); assert.equal(r.result.adIds.length, 3);
  assert.equal((await c.post('/api/actions', { op: 'launch_draft', params: { draftId: d._id, activate: true } })).status, 400);
});
test('builder: a failed publish stays paused and continues without duplicates', async () => {
  claudeState.reply = () => json(AI_PLAN); const { json: d } = await c.post('/api/drafts', { prompt: 'Promote the serum in Tamil Nadu' }); d.plan.variations.forEach((v: any) => (v.mediaId = imageId)); await c.put(`/api/drafts/${d._id}`, d.plan);
  const go = async () => { const { json: a } = await c.post('/api/actions', { op: 'launch_draft', params: { draftId: d._id, activate: true } }); return (await c.post(`/api/actions/${a._id}/approve`)).json; };
  metaState.failNext = { path: /adsets$/, times: 1, error: { code: 100, message: 'x', error_user_msg: 'Budget is too low' } }; const f = await go(); assert.equal(f.status, 'failed'); assert.match(f.error, /Budget is too low.*paused/);
  assert.equal([...metaState.objects.values()].filter((x) => x.name === 'Glow Serum Launch')[0].status, 'PAUSED'); assert.equal((await c.put(`/api/drafts/${d._id}`, d.plan)).status, 400);
  const r = await go(); assert.equal(r.status, 'done', r.error); const made = [...metaState.objects.values()].filter((x) => x.name === 'Glow Serum Launch'); assert.equal(made.length, 1); assert.equal(made[0].status, 'ACTIVE'); assert.equal(writes().at(-1)!.params.status, 'ACTIVE', 'going live is the last step');
});
test('assistant: reads data, proposes, and never acts by itself', async () => {
  const { json: chat } = await c.post('/api/chats'); let n = 0;
  claudeState.reply = (b) => { n++; if (n === 1) return { content: [{ type: 'thinking', thinking: '', signature: 'SIG' }, { type: 'text', text: 'I will check. ' }, { type: 'tool_use', id: 'u1', name: 'find_problems_and_wins', input: {} }, { type: 'tool_use', id: 'u2', name: 'get_account_performance', input: { preset: 'last_7d' } }] }; if (n === 2) return { content: [{ type: 'tool_use', id: 'u3', name: 'propose_set_status', input: { level: 'campaign', id: '1003', status: 'PAUSED', reason: 'No leads' } }, { type: 'tool_use', id: 'u4', name: 'propose_set_status', input: { level: 'campaign', id: 'x' } }] }; return { content: [{ type: 'text', text: 'Please approve it.' }] }; };
  const r = await c.post(`/api/chats/${chat._id}/messages`, { text: 'Reduce unnecessary spend' }), ev = r.buf.toString(); assert.match(ev, /"type":"action"/); assert.match(ev, /Please approve/); assert.equal(writes().length, 0);
  const last = claudeState.requests.at(-1).messages, res = last.at(-1).content; assert.match(res[0].content, /has NOT happened yet|NOT happened/i); assert.equal(res[1].is_error, true); assert.match(JSON.stringify(last), /SIG/, 'thinking is sent back unchanged'); assert.match(JSON.stringify(last), /Old Test/);
  const view = (await c.get(`/api/chats/${chat._id}`)).json; assert.equal(view.history, undefined); assert.equal(view.view.length, 2); assert.equal(view.title, 'Reduce unnecessary spend');
  claudeState.reply = () => ({ content: [{ type: 'text', text: 'Second answer' }] }); const before = JSON.stringify(claudeState.requests.at(-1).messages); await c.post(`/api/chats/${chat._id}/messages`, { text: 'Thanks' }); assert.ok(JSON.stringify(claudeState.requests.at(-1).messages).startsWith(before.slice(0, -1)), 'history only grows');
  assert.deepEqual(claudeState.requests.at(-1).tools, claudeState.requests[0].tools); assert.equal(claudeState.requests.at(-1).system, claudeState.requests[0].system);
});
test('assistant: a cut-off answer never runs its tools, and API problems are explained', async () => {
  const { json: chat } = await c.post('/api/chats'), say = async (x: string) => (await c.post(`/api/chats/${chat._id}/messages`, { text: x })).buf.toString();
  claudeState.reply = () => ({ stop: 'max_tokens', content: [{ type: 'tool_use', id: 'z', name: 'propose_set_status', input: { level: 'campaign', id: '1001', status: 'PAUSED' } }] }); assert.match(await say('x'), /cut off/);
  claudeState.reply = () => ({ status: 401, error: 'no' }); assert.match(await say('x'), /ANTHROPIC_API_KEY/); claudeState.reply = () => ({ content: [{ type: 'text', text: 'Back' }] }); assert.match(await say('x'), /Back/); assert.equal((await c.get('/api/actions?status=pending')).json.filter((a: any) => a.params.id === '1001').length, 0);
});
test('modes: manual blocks AI changes, automation stays inside its limits', async () => {
  const { submit } = await import('../backend/src/services/operations'), { metaFor } = await import('../backend/src/meta/client'), { User } = await import('../backend/src/db');
  const ask = async (op: any, params: any) => { const user = (await User.findOne({}))!; return submit({ m: await metaFor(user._id), user }, { op, params, source: 'ai', reason: 'r' }); }, budget = (amount: number) => ({ level: 'campaign', id: '1002', type: 'daily', amount }), pause = (level: string, id: string) => ({ level, id, status: 'PAUSED' });
  await c.put('/api/settings', settings({ mode: 'manual' })); await assert.rejects(ask('set_status', pause('ad', '3002')), /Manual mode/);
  await c.put('/api/settings', settings()); assert.equal((await ask('set_status', pause('ad', '3002'))).status, 'pending');
  await c.put('/api/settings', settings({ mode: 'automation' })); assert.equal((await ask('set_status', pause('ad', '3002'))).status, 'pending', 'nothing is allowed by default');
  const all = { pause: true, decrease: true, increase: true }, limits = { maxDailyTotal: 4100, maxChangePct: 20, maxActionsPerDay: 3, minSpend: 500 };
  await c.put('/api/settings', settings({ mode: 'automation', allow: all, limits })); assert.equal((await ask('set_status', pause('ad', '3002'))).status, 'done'); assert.equal((await ask('set_status', pause('campaign', '1003'))).status, 'pending', 'whole campaigns need approval'); assert.equal((await ask('set_status', { level: 'ad', id: '3002', status: 'ACTIVE' })).status, 'pending', 'resuming needs approval');
  assert.equal((await ask('set_budget', budget(3000))).status, 'pending', 'above 20%'); assert.equal((await ask('set_budget', budget(2300))).status, 'pending', 'above the daily maximum'); assert.equal((await ask('set_budget', budget(2050))).status, 'done'); assert.equal((await ask('set_budget', budget(1900))).status, 'done'); assert.equal((await ask('set_budget', budget(1800))).status, 'pending', 'daily limit of changes');
  await c.put('/api/settings', settings());
});
test('background analysis proposes once and reports are created once', async () => {
  const { tick } = await import('../backend/src/services/workers'), { Action, Report, Analysis } = await import('../backend/src/db'); await Promise.all([Action.deleteMany({}), Analysis.deleteMany({})]);
  claudeState.reply = () => json({ headline: 'Good week', summary: 'S', wins: ['W'], problems: ['P'], actions: [{ action: 'A', why: 'Y', expected: 'E' }] });
  const noon = new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())}T12:00:00+05:30`); await tick(noon); const a = await Action.countDocuments({ status: 'pending' }), r = await Report.countDocuments({}); assert.ok(a >= 2, `proposals: ${a}`); assert.equal(r, 2); assert.equal(writes().length, 0);
  await Analysis.deleteMany({}); await tick(noon); assert.equal(await Action.countDocuments({ status: 'pending' }), a); assert.equal(await Report.countDocuments({}), r);
});
test('reports download as real PDF and Excel files, with and without Claude', async () => {
  claudeState.reply = () => json({ headline: 'Good week', summary: 'S', wins: ['W'], problems: ['P'], actions: [{ action: 'A', why: 'Y', expected: 'E' }] }); const { json: r } = await c.post('/api/reports', { kind: 'weekly' }); assert.equal(r.ai.by, 'claude'); assert.equal(r.data.best[0].name, 'Video A'); assert.equal(r.data.worst[0].name, 'Image B');
  const pdf = await c.get(`/api/reports/${r._id}/pdf`), x = await c.get(`/api/reports/${r._id}/xlsx`); assert.equal(pdf.buf.toString('latin1', 0, 5), '%PDF-'); assert.equal(x.buf.toString('latin1', 0, 2), 'PK'); assert.match(pdf.headers.get('content-disposition')!, /weekly-report/);
  claudeState.reply = () => ({ status: 401, error: 'no' }); const { json: k } = await c.post('/api/reports', { kind: 'daily' }); assert.equal(k.ai.by, 'rules'); assert.equal((await c.get(`/api/reports/${k._id}/pdf`)).status, 200);
});
test('copy, concepts, audience research, banners and overlap', async () => {
  claudeState.reply = () => json({ variations: [{ angle: 'a', primaryText: 'p', headline: 'h', description: 'd', callToAction: 'SHOP_NOW' }], short: ['s'], offer: null, retargeting: [], notes: [] }); assert.equal((await c.post('/api/copy', { product: 'Face serum', tone: 'Premium', count: 1 })).json.output.variations.length, 1);
  claudeState.reply = () => json({ images: [], videos: [], photography: [], formats: [] }); assert.equal((await c.post('/api/concepts', { product: 'Face serum' })).status, 200);
  claudeState.reply = () => json({ summary: 's', segments: [{ name: 'n', who: 'w', why: 'y', ageMin: 20, ageMax: 30, gender: 'all', interestIdeas: ['Beauty', 'Moon dust'], message: 'm' }], places: [], retargeting: [], caution: null }); const s = (await c.post('/api/audiences/research', { product: 'Face serum' })).json.output.segments[0]; assert.equal(s.interests[0].id, '6004'); assert.deepEqual(s.notOnMeta, ['Moon dust']);
  claudeState.reply = (b) => json(JSON.stringify(b.messages).includes('how your banner rendered') ? { good: true, fixes: '', svg: null } : { name: 'Sale', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080"><rect width="1080" height="1080" fill="#123"/><image href="product-photo" width="500" height="500"/></svg>' });
  const b = await c.post('/api/creatives', { brief: 'Serum sale banner', ratio: '1:1', photoId: imageId, engine: 'banner' }); assert.equal(b.status, 200, b.json?.error); const f = await c.get(`/api/media/${b.json._id}/file`); assert.equal(f.headers.get('content-type'), 'image/png'); assert.equal(f.buf.readUInt32BE(16), 1080);
  assert.equal((await c.post('/api/creatives', { brief: 'Serum photo', ratio: '1:1', engine: 'photo' })).status, 503);
  assert.deepEqual((await c.post('/api/audiences/overlap', { a: '51', b: '52', country: 'IN' })).json.percentOfSmaller, 50); assert.deepEqual((await c.get('/api/leadforms')).json, [{ id: '321', name: 'Contact form' }]);
});
test('schema failures from Claude are retried, then refused', async () => { let n = 0; claudeState.reply = () => (++n === 1 ? { stop: 'schema_enforcement_failed', content: [{ type: 'text', text: '{"variations":[' }] } : json({ variations: [], short: [], offer: null, retargeting: [], notes: [] })); assert.equal((await c.post('/api/copy', { product: 'Face serum', tone: 'Premium', count: 1 })).status, 200); assert.equal(n, 2); claudeState.reply = () => ({ stop: 'refusal', content: [] }); assert.equal((await c.post('/api/copy', { product: 'Face serum', tone: 'Premium', count: 1 })).status, 422); });
test('competitors: honest about what the Ad Library API covers', async () => {
  const de = (await c.get('/api/competitors/ads?q=Rival&country=DE')).json; assert.equal(de.ads[0].page, 'Rival'); const india = (await c.get('/api/competitors/ads?q=Rival&country=IN')).json; assert.equal(india.ads.length, 0); assert.match(india.note, /political and issue ads/); assert.match(india.url, /facebook\.com\/ads\/library/);
  claudeState.reply = () => json({ summary: 's', messages: [], creative: [], promotions: [], trends: [], gaps: [], ideas: [], limits: 'l' }); assert.equal((await c.post('/api/competitors/analyse', { brand: 'Rival', country: 'India', web: false, ads: ['Buy cream'] })).status, 200); assert.equal((await c.post('/api/competitors/analyse', { brand: 'Rival', country: 'India', web: false })).status, 422);
});
test('a campaign can be built without AI, and waiting approvals are counted', async () => {
  claudeState.requests = []; const b = await c.post('/api/drafts/blank'); assert.equal(b.status, 200, b.json?.error); assert.equal(claudeState.requests.length, 0); const d = await c.get(`/api/drafts/${b.json._id}`); assert.equal(d.status, 200); assert.ok(d.json.problems.length > 0);
  assert.equal((await c.post('/api/actions', { op: 'publish', params: { draftId: b.json._id } })).status, 400);
  const n = (await c.get('/api/pending')).json.count, waiting = (await c.get('/api/actions?status=pending')).json.length; assert.equal(n, waiting);
  const a = (await c.post('/api/actions', { op: 'rename', params: { level: 'campaign', id: '1001', name: 'Counted' } })).json; assert.equal((await c.get('/api/pending')).json.count, n + 1); await c.post(`/api/actions/${a._id}/reject`); assert.equal((await c.get('/api/pending')).json.count, n);
});
test('one user cannot reach another user\'s things', async () => {
  const { User } = await import('../backend/src/db'), { hashPassword } = await import('../backend/src/lib/crypto'); await User.create({ email: 'other@example.com', name: 'Other', passHash: await hashPassword('long-enough-password') }); const o = t.client(); await o.post('/api/auth/signin', { email: 'other@example.com', password: 'long-enough-password' });
  const chat = (await c.get('/api/chats')).json[0]._id, report = (await c.get('/api/reports')).json[0]._id, draft = (await c.get('/api/drafts')).json[0]._id, action = (await c.get('/api/actions')).json[0]._id;
  for (const p of [`/api/chats/${chat}`, `/api/reports/${report}/pdf`, `/api/media/${imageId}/file`, `/api/actions/${action}`]) assert.equal((await o.get(p)).status, 404, p); assert.ok([404, 409].includes((await o.get(`/api/drafts/${draft}`)).status)); assert.equal((await o.get('/api/status')).json.meta.connected, false);
});
test('reads are retried, writes are not, and an expired sign-in is noticed', async () => {
  metaState.failNext = { path: /customaudiences$/, times: 1, error: { code: 2, message: 'busy', is_transient: true } }; assert.equal((await c.get('/api/audiences')).status, 200);
  const { json: a } = await c.post('/api/actions', { op: 'rename', params: { level: 'campaign', id: '1001', name: 'N' } }); metaState.failNext = { path: /^1001$/, times: 1, error: { code: 2, message: 'busy', is_transient: true } }; const g = await c.post(`/api/actions/${a._id}/approve`); assert.ok(['done', 'failed'].includes(g.json.status)); assert.ok(writes().length <= 1);
  metaState.expired = true; const r = await c.get('/api/campaigns'); assert.equal(r.status, 409); assert.equal(r.json.code, 'META_TOKEN'); assert.equal((await c.get('/api/status')).json.meta.status, 'expired'); metaState.expired = false; await t.connect(); assert.equal((await c.get('/api/campaigns')).status, 200);
  await c.post('/api/meta/disconnect'); assert.equal((await c.get('/api/campaigns')).json.code, 'META_NOT_CONNECTED');
});

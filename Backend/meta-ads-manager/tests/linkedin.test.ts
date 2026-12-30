import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, test } from 'node:test';
import { claudeState, json } from './fakes';
import { boot } from './harness';

// A stand-in for LinkedIn. It never contacts the real one.
const li = { posts: [] as { headers: http.IncomingHttpHeaders; body: any }[], status: 201, hang: false, scope: 'openid,profile,w_member_social' };
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => {
    const send = (s: number, o: unknown, h = {}) => { res.writeHead(s, { 'Content-Type': 'application/json', ...h }); res.end(JSON.stringify(o)); };
    if (req.url === '/oauth/v2/accessToken') { const p = new URLSearchParams(b); return p.get('client_secret') === 'li-secret' && p.get('code') === 'abc' ? send(200, { access_token: 'LI_TOKEN', expires_in: 5184000, scope: li.scope }) : send(400, { error_description: 'bad code' }); }
    if (req.headers.authorization !== 'Bearer LI_TOKEN') return send(401, { message: 'no token' });
    if (req.url === '/v2/userinfo') return send(200, { sub: '782bbtaQ', name: 'Asha Owner' });
    if (req.url === '/rest/posts') { li.posts.push({ headers: req.headers, body: JSON.parse(b) }); if (li.hang) return req.socket.destroy(); return li.status === 201 ? send(201, {}, { 'x-restli-id': 'urn:li:share:6844785523593134080' }) : send(li.status, { message: 'refused by test' }); }
    send(404, {});
  });
});
let t: Awaited<ReturnType<typeof boot>>, c: typeof t.c;
before(async () => { await new Promise<void>((ok) => fake.listen(0, '127.0.0.1', ok)); t = await boot({ LINKEDIN_CLIENT_ID: 'li-client', LINKEDIN_CLIENT_SECRET: 'li-secret', LINKEDIN_TEST_BASE: `http://127.0.0.1:${(fake.address() as AddressInfo).port}` }); c = t.c; await t.signUp(); });
after(async () => { await t.stop(); fake.closeAllConnections(); fake.close(); });
beforeEach(() => { claudeState.requests = []; Object.assign(li, { posts: [], status: 201, hang: false }); });
const connect = async () => { const { json: j } = await c.get('/api/linkedin/login'); return c.get(`/api/linkedin/callback?code=abc&state=${new URL(j.url).searchParams.get('state')}`); };
const sent = () => JSON.stringify(claudeState.requests.at(-1).messages);
const TEXT = 'A client asked why their steel shed cost more.\n\nThe answer was the wind load, not the steel (see #SteelDesign).';
const draft = async (text = TEXT, x = {}) => (await c.post('/api/linkedin/items', { kind: 'post', text, ...x })).json;
const approved = async (text = TEXT) => { const i = await draft(text); assert.equal((await c.post(`/api/linkedin/items/${i._id}/submit`)).status, 200); const a = await c.post(`/api/linkedin/items/${i._id}/approve`, { text: i.text }); assert.equal(a.json.status, 'approved'); return a.json; };

test('text checks: generic comments, em-dashes, placeholders and LinkedIn signs', async () => {
  const x = await import('../backend/src/linkedin/text');
  for (const g of ['Great post!', 'Thanks for sharing this, very insightful 👏', 'Totally agree. Well said!', 'Love this!']) assert.ok(x.generic(g), g);
  for (const g of ['The wind load point matters most in coastal towns, where codes differ. How did you check it?', 'கடலோர நகரங்களில் காற்றின் சுமை முக்கியம், நீங்கள் எப்படி கணக்கிட்டீர்கள்?']) assert.ok(!x.generic(g), g);
  assert.equal(x.noDashes('We tried it — twice — and it worked. 10—20 days.'), 'We tried it, twice, and it worked. 10-20 days.');
  assert.equal(x.format('## Title\n**Bold** move\n* one\n\n\n\nend  '), 'Title\nBold move\n• one\n\nend');
  assert.equal(x.escape('Cost (net) is #1 for me_and @you\n#SteelDesign C# [x] a|b \\ *'), 'Cost \\(net\\) is #1 for me\\_and \\@you\n#SteelDesign C\\# \\[x\\] a\\|b \\\\ \\*');
  assert.match(x.blockers('post', 'We helped [client type] save money.')[0], /\[client type\]/); assert.match(x.blockers('post', 'a'.repeat(3001))[0], /3001/); assert.deepEqual(x.blockers('post', TEXT), []);
  const m = x.measure("In today's fast-paced world we delve into steel design cost. Steel design cost matters — a lot."); assert.deepEqual(m.aiPhrases, ['delve', "in today's fast-paced"]); assert.equal(m.emDashes, 1); assert.equal(m.repeated[0].phrase, 'steel design cost');
});
test('there are 11 skills with a template each and 21 hook formulas', async () => {
  const j = (await c.get('/api/linkedin')).json; assert.equal(j.skills.length, 11); assert.equal(j.hooks.length, 21); assert.equal(new Set(j.hooks.map((h: any) => h.id)).size, 21); assert.deepEqual(j.week.map((w: any) => w.type), ['Educational post', 'Industry insights', 'Personal story', 'Problem-solving post', 'Case study', 'Industry trends', 'Weekly lessons']);
  for (const s of j.skills) assert.ok(s.template.includes('[Details]') && s.template.includes('[Your Industry]'), s.key);
  assert.equal((await t.client().get('/api/linkedin')).status, 401);
});
test('the profile and the person\'s own template reach Claude, and placeholders in pasted text stay as they are', async () => {
  const p = { name: 'Asha', background: '', company: 'Tesco Structures', industry: 'Steel construction', audience: 'Factory owners', expertise: 'PEB sheds', style: '', sample: '', objective: 'Leads', language: 'English' }; assert.equal((await c.put('/api/linkedin/profile', p)).status, 200);
  claudeState.reply = () => json({ posts: [{ hookId: 'result', angle: 'a', hook: 'The shed was cheap — until June.', body: 'Body text.', cta: 'What did you see?', hashtags: ['#Steel Design'], factsToCheck: [] }] });
  const r = await c.post('/api/linkedin/run/post', { idea: 'Why [Your Name] sheds cost more', hook: 'result' }); assert.equal(r.status, 200, r.json?.error);
  assert.equal(r.json.output.posts[0].text, 'The shed was cheap, until June.\n\nBody text.\n\nWhat did you see?\n\n#SteelDesign'); assert.match(sent(), /Steel construction/); assert.match(sent(), /Why \[Your Name\] sheds/); assert.match(sent(), /My background: not given/);
  await c.put('/api/linkedin/templates/post', { template: 'Write as a poet for [Your Audience] please.' }); await c.post('/api/linkedin/run/post', { idea: 'Another idea here' }); assert.match(sent(), /poet for Factory owners please/); assert.match(sent(), /Another idea here/);
  await c.put('/api/linkedin/templates/post', { template: null }); assert.equal((await c.get('/api/linkedin')).json.skills[0].own, false);
  assert.equal((await c.post('/api/linkedin/run/nope', {})).status, 404); assert.equal((await c.post('/api/linkedin/run/post', { idea: 'x' })).status, 400); assert.equal((await c.get('/api/linkedin/saved/post')).json.length, 2);
});
test('generic comments are thrown away, asked for again once, and saved comments wait for approval', async () => {
  const set = (texts: string[]) => ({ summary: 's', worthIt: true, why: 'w', comments: texts.map((text) => ({ approach: 'a', text })) }), good = 'The wind load point is the one most buyers miss. Which code did you use for the coast?'; let n = 0;
  claudeState.reply = () => json(++n === 1 ? set(['Great post!', 'Well said!']) : set(['Great post!', good])); const r = await c.post('/api/linkedin/run/comment', { post: TEXT }); assert.equal(n, 2); assert.deepEqual(r.json.output.comments.map((x: any) => x.text), [good]);
  claudeState.reply = () => json(set(['Great post!'])); assert.equal((await c.post('/api/linkedin/run/comment', { post: TEXT })).status, 502);
  const before = (await c.get('/api/pending')).json.count, i = (await c.post('/api/linkedin/items', { kind: 'comment', text: good, context: TEXT })).json; assert.equal(i.status, 'ready'); assert.equal((await c.get('/api/pending')).json.count, before + 1);
  const g = (await c.post('/api/linkedin/items', { kind: 'comment', text: 'Great post!' })).json; assert.equal(g.status, 'draft'); assert.equal((await c.post(`/api/linkedin/items/${g._id}/submit`)).status, 400);
  await c.post(`/api/linkedin/items/${i._id}/approve`, { text: i.text }); assert.equal((await c.post(`/api/linkedin/items/${i._id}/publish`)).status, 400); assert.equal((await c.post(`/api/linkedin/items/${i._id}/posted`)).json.status, 'published'); assert.equal(li.posts.length, 0);
});
test('plan: a Monday week with the fixed types goes into the calendar once', async () => {
  const day = { topic: 'T', format: 'text', hook: 'H', keyMessage: 'K', cta: 'C', time: '09:00', why: 'W', promotional: false }; claudeState.reply = () => json({ pillars: [], days: Object.fromEntries(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d) => [d, day])), moreTopics: [] });
  assert.equal((await c.post('/api/linkedin/run/plan', { objective: 'Leads', weekStart: '2027-01-05' })).status, 400); const p = (await c.post('/api/linkedin/run/plan', { objective: 'Leads', weekStart: '2027-01-04' })).json; assert.equal(p.output.days[6].date, '2027-01-10');
  await draft(TEXT, { plannedFor: '2027-01-06' }); assert.deepEqual((await c.post('/api/linkedin/calendar', { planId: p._id })).json, { added: 6, kept: 1 }); assert.deepEqual((await c.post('/api/linkedin/calendar', { planId: p._id })).json, { added: 0, kept: 7 });
  const week = (await c.get('/api/linkedin/items?from=2027-01-04&to=2027-01-10')).json; assert.equal(week.length, 7); assert.equal(week[4].type, 'Case study'); assert.equal(week[0].status, 'idea');
});
test('humanizer, checker, reply, profile, engagement', async () => {
  claudeState.reply = () => json({ text: 'Short — and clear.', changes: [] }); const h = (await c.post('/api/linkedin/run/humanize', { text: 'We delve into it — really — today.' })).json.output; assert.equal(h.text, 'Short, and clear.'); assert.equal(h.before.emDashes, 2); assert.equal(h.after.emDashes, 0);
  claudeState.reply = () => json({ verdict: 'ready', summary: 's', grammar: [], readability: [], repetition: [], tone: [], claims: [], corrected: TEXT }); assert.equal((await c.post('/api/linkedin/run/check', { text: TEXT })).json.output.measures.hashtags, 1);
  claudeState.reply = () => json({ replies: [{ from: 'Ravi', comment: 'Price?', intent: 'lead', reply: 'Happy to talk.', needsYou: 'The price' }], priority: 'Ravi' }); assert.equal((await c.post('/api/linkedin/run/reply', { post: TEXT, comments: 'Ravi: Price?' })).json.output.replies[0].needsYou, 'The price');
  assert.equal((await c.post('/api/linkedin/run/profile', {})).status, 400); claudeState.reply = () => json({ findings: [], headlines: [{ text: 'x'.repeat(230), why: 'w' }], about: 'a', experience: [], skills: [], keywords: [], positioning: 'p', audienceClarity: 'c' }); assert.equal((await c.post('/api/linkedin/run/profile', { headline: 'Founder at Tesco' })).json.output.headlines[0].over, 10);
  claudeState.reply = (b) => (b.tools ? { content: [{ type: 'text', text: 'found' }] } : json({ conversations: [{ title: 'Made up', url: 'https://invented.example', about: 'a', addValue: 'v' }], people: [], roles: [], searches: ['steel sheds & PEB'], routine: [] })); const e = (await c.post('/api/linkedin/run/engage', { topics: 'steel' })).json.output; assert.deepEqual(e.conversations, []); assert.equal(new URL(e.searches[0].posts).searchParams.get('keywords'), 'steel sheds & PEB');
});
test('five models review from five viewpoints, and one that fails is shown', async () => {
  claudeState.reply = (b) => (b.model === 'claude-haiku-5-5' ? { status: 400, error: 'broken' } : json(/You are the editor/.test(JSON.stringify(b.system)) ? { summary: 's', agree: [], disagree: [], improved: 'Better.' } : { verdict: 'ready', strengths: [], issues: [] }));
  const o = (await c.post('/api/linkedin/run/review', { text: TEXT })).json.output; assert.equal(o.reviewers.length, 5); assert.equal(new Set(o.reviewers.map((r: any) => r.model)).size, 5); assert.equal(o.reviewers.filter((r: any) => !r.ok).length, 1); assert.equal(o.improved, 'Better.');
});
test('LinkedIn sign-in: single use state, sealed token, nothing secret reaches the browser', async () => {
  assert.match((await c.get('/api/linkedin/callback?code=abc&state=made-up')).headers.get('location')!, /linkedin=error/); const go = await c.get('/api/linkedin/start'); assert.match(go.headers.get('location')!, /oauth\/v2\/authorization\?.*scope=openid\+profile\+w_member_social/);
  const state = new URL((await c.get('/api/meta/login')).json.url).searchParams.get('state'); assert.match((await c.get(`/api/linkedin/callback?code=abc&state=${state}`)).headers.get('location')!, /linkedin=error/);
  assert.match((await connect()).headers.get('location')!, /linkedin=connected/); const j = await c.get('/api/linkedin'); assert.equal(j.json.connection.name, 'Asha Owner'); assert.equal(j.json.connection.canPost, true);
  for (const x of ['LI_TOKEN', 'li-secret']) assert.ok(!j.buf.toString().includes(x)); assert.ok(!JSON.stringify(await t.mongoose.connection.collection('linkedinconnections').findOne({})).includes('LI_TOKEN'));
});
test('nothing is published without approval of that exact text', async () => {
  const i = await draft(); assert.equal((await c.post(`/api/linkedin/items/${i._id}/publish`)).status, 400); assert.equal((await c.post(`/api/linkedin/items/${i._id}/approve`, { text: i.text })).status, 400); await c.post(`/api/linkedin/items/${i._id}/submit`); assert.equal((await c.post(`/api/linkedin/items/${i._id}/publish`)).status, 400);
  assert.equal((await c.post(`/api/linkedin/items/${i._id}/approve`, { text: 'what I saw before' })).status, 409); await c.post(`/api/linkedin/items/${i._id}/approve`, { text: i.text });
  assert.equal((await c.put(`/api/linkedin/items/${i._id}`, { plannedFor: '2027-02-01' })).json.status, 'approved'); assert.equal((await c.put(`/api/linkedin/items/${i._id}`, { text: `${TEXT} More.` })).json.status, 'draft'); assert.equal((await c.post(`/api/linkedin/items/${i._id}/publish`)).status, 400);
  assert.equal((await c.put(`/api/linkedin/items/${i._id}`, { status: 'approved', approvedHash: 'x' })).json.status, 'draft'); assert.equal(li.posts.length, 0);
});
test('the Publishing Assistant never changes words and never approves', async () => {
  claudeState.reply = () => json({ formatted: 'Something else entirely', confirm: ['c'], warnings: [], firstComment: null, visual: null }); const a = await approved(), o = (await c.post('/api/linkedin/run/publish', { text: a.text, itemId: a._id })).json.output; assert.equal(o.text, TEXT); assert.equal(o.status, 'ready'); const i = (await c.get(`/api/linkedin/items/${a._id}`)).json; assert.equal(i.status, 'ready'); assert.deepEqual(i.checks.confirm, ['c']);
  claudeState.reply = () => json({ formatted: TEXT.replace('(see', '\n\n(see'), confirm: [], warnings: [], firstComment: null, visual: null }); assert.match((await c.post('/api/linkedin/run/publish', { text: TEXT })).json.output.text, /steel\n\n\(see/);
  assert.equal((await c.post('/api/linkedin/run/publish', { text: 'We helped [client] build a shed.' })).json.output.status, 'draft');
});
test('publishing sends one correct post, also when pressed twice', async () => {
  const i = await approved(), r = await Promise.all([c.post(`/api/linkedin/items/${i._id}/publish`), c.post(`/api/linkedin/items/${i._id}/publish`)]); assert.deepEqual(r.map((x) => x.status === 200).sort(), [false, true]); assert.equal(li.posts.length, 1);
  const { headers, body } = li.posts[0]; assert.equal(headers['linkedin-version'], '202611'); assert.equal(headers['x-restli-protocol-version'], '2.0.0'); assert.equal(body.author, 'urn:li:person:782bbtaQ'); assert.ok(body.commentary.endsWith('\\(see #SteelDesign\\).'));
  const p = (await c.get(`/api/linkedin/items/${i._id}`)).json; assert.equal(p.status, 'published'); assert.equal(p.url, 'https://www.linkedin.com/feed/update/urn:li:share:6844785523593134080/'); assert.equal((await c.put(`/api/linkedin/items/${i._id}`, { text: 'new' })).status, 400);
});
test('a refusal keeps the approval, an unclear answer is never sent again by itself, an ended sign-in is noticed', async () => {
  const i = await approved(); li.status = 422; assert.equal((await c.post(`/api/linkedin/items/${i._id}/publish`)).status, 422); assert.equal((await c.get(`/api/linkedin/items/${i._id}`)).json.status, 'approved');
  li.hang = true; assert.equal((await c.post(`/api/linkedin/items/${i._id}/publish`)).json.code, 'LINKEDIN_UNSURE'); assert.equal((await c.get(`/api/linkedin/items/${i._id}`)).json.status, 'unsure'); const n = li.posts.length; assert.equal((await c.post(`/api/linkedin/items/${i._id}/publish`)).status, 400); assert.equal(li.posts.length, n);
  assert.equal((await c.post(`/api/linkedin/items/${i._id}/not-posted`)).json.status, 'approved'); li.hang = false; li.status = 401; assert.equal((await c.post(`/api/linkedin/items/${i._id}/publish`)).json.code, 'LINKEDIN_TOKEN'); assert.equal((await c.get('/api/linkedin')).json.connection.live, false);
  assert.equal((await c.post(`/api/linkedin/items/${i._id}/posted`, { url: 'https://evil.example/x' })).status, 400); assert.equal((await c.post(`/api/linkedin/items/${i._id}/posted`, { url: 'https://www.linkedin.com/posts/x' })).json.via, 'manual');
});
test('growth works from entered results only', async () => {
  const other = t; assert.equal((await c.post('/api/linkedin/run/growth', {})).json.code, 'NO_RESULTS'); const past = await c.post('/api/linkedin/past', { text: TEXT, type: 'Case study', date: '2026-12-01', metrics: { impressions: 1000, reactions: 30, comments: 8, reposts: 2 } }); assert.equal(past.status, 200, past.json?.error);
  const n = (await other.c.get('/api/linkedin/performance')).json; assert.equal(n.total.engagementRate, 4); assert.equal(n.byType[0].type, 'Case study'); claudeState.reply = () => json({ headline: 'h', confidence: 'low', working: [], notWorking: [], opportunities: [], nextSteps: [], tests: [] }); assert.equal((await c.post('/api/linkedin/run/growth', {})).json.output.numbers.total.impressions, 1000); assert.match(sent(), /1000/);
  assert.equal((await c.put(`/api/linkedin/items/${past.json._id}/metrics`, { impressions: -1, reactions: 0, comments: 0, reposts: 0 })).status, 400);
});
test('one user cannot reach another user\'s LinkedIn items', async () => {
  const { User } = await import('../backend/src/db'), { hashPassword } = await import('../backend/src/lib/crypto'); await User.create({ email: 'b@b.co', name: 'B', passHash: await hashPassword('long-enough-password') }); const b = t.client(); await b.post('/api/auth/signin', { email: 'b@b.co', password: 'long-enough-password' });
  const i = await approved(); for (const p of ['publish', 'approve', 'posted', 'return']) assert.equal((await b.post(`/api/linkedin/items/${i._id}/${p}`, { text: i.text })).status, 404); assert.equal((await b.get(`/api/linkedin/items/${i._id}`)).status, 404); assert.equal((await b.call('DELETE', `/api/linkedin/items/${i._id}`)).status, 404); assert.equal((await b.get('/api/linkedin/items')).json.length, 0); assert.equal((await b.get('/api/linkedin')).json.connection.connected, false);
});

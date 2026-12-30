import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { claudeState, json } from './fakes';
import { boot } from './harness';

let t: Awaited<ReturnType<typeof boot>>, c: typeof t.c;
before(async () => { t = await boot(); c = t.c; await t.signUp(); });
after(async () => { await t.stop(); });
beforeEach(() => { claudeState.requests = []; });
const sent = (n = -1) => JSON.stringify(claudeState.requests.at(n)), run = (k: string, b: object) => c.post(`/api/instagram/run/${k}`, b);
const VOICE = { name: 'Asha', handle: '@asha', does: 'Steel sheds', audience: 'Factory owners', sells: '', samples: '', sound: 'Dry', use: '', avoid: 'amazing, hustle', emoji: '', positions: '', offLimits: '', proof: 'Cut quotes from 5 hours to 20 minutes', keyword: 'QUOTE', keywordSends: 'a checklist', link: '', language: 'English', pace: '' };

test('hook score: weak hooks score low, strong ones high, other scripts get none', async () => {
  const x = await import('../backend/src/instagram/tools'), s = (h: string) => x.scoreHook(h)!;
  assert.equal(s('I lost $18,000 on one missing clause.').verdict, 'Strong'); assert.equal(s('Hey guys, in this video I am going to share some thoughts about how business works in general').verdict, 'Weak'); assert.ok(s('Stop scrolling!').flags.length > 0);
  assert.ok(s('We lost ₹2 lakh on one missing bolt.').score >= 70); assert.equal(x.scoreHook('ஒரு போல்ட் காணாமல் 2 லட்சம் இழந்தோம்'), null);
  assert.equal(x.HOOKS.length, 26); assert.equal(x.hookName(x.classify('Nobody tells you your first 30 reels flop')!), 'Nobody Tells You'); assert.equal(x.RUBRIC.reduce((n, r) => n + r.points, 0), 100);
});
test('the 26 formulas recognise most of their own examples', async () => { const x = await import('../backend/src/instagram/tools'); assert.ok(x.HOOKS.filter((h) => x.classify(h.example) === h.id).length >= 18); });
test('cleaning keeps words, emoji families and Indian spelling', async () => {
  const x = await import('../backend/src/instagram/tools');
  assert.equal(x.clean('It\u200B works — “really” 10–20 days…'), 'It works, "really" 10-20 days...'); assert.equal(x.clean('👨‍👩‍👧 ok'), '👨‍👩‍👧 ok'); assert.equal(x.clean('ക്‍ഷ'), 'ക്‍ഷ'); assert.equal(x.clean('Pay {{your number}} at https://a.co/x-y'), 'Pay {{your number}} at https://a.co/x-y');
  const ai = "In today's fast-paced world, businesses leverage robust solutions. It's not just a tool, it's a journey. Companies unlock seamless growth — every single day. Teams elevate their holistic strategy with cutting-edge systems.", me = "I lost a client in March. Two emails, no reply. Then Ravi called: we'd quoted 14 days and it took 31. My fault. So I don't quote a date now until the steel's in our yard, and you know what? We haven't missed one since June."; assert.equal(x.humanScore(ai)!.verdict, 'Sounds like AI'); assert.ok(x.humanScore(me)!.score > x.humanScore(ai)!.score + 40); assert.ok(x.shapes(ai).length > 0);
});
test('caption check, limits and beat sheet', async () => {
  const x = await import('../backend/src/instagram/tools'), st = (t: string, n: string, k?: string[]) => x.checkCaption(t, k).checks.find((y) => y.name === n)?.status;
  assert.equal(st('Hi\n#a #b #c #d #e #f', 'Hashtags'), 'fail'); assert.equal(st('Comment QUOTE and I will send it.', 'Call to action'), 'pass'); assert.equal(st('Save this. DM me.', 'Call to action'), 'warn'); assert.equal(st('Steel sheds', 'Search words', ['shed cost']), 'warn');
  assert.equal(x.blockers('caption', 'Hi #a #b #c #d #e #f').length, 1); assert.match(x.blockers('reel', 'We saved {{your number}}')[0], /your number/); assert.equal(x.blockers('comment', 'Great post!').length, 1); assert.equal(x.blockers('dm', 'a'.repeat(1001)).length, 1); assert.deepEqual(x.blockers('dm', 'Here it is.'), []);
  const b = x.beatSheet(['I lost two lakh on one bolt.', Array(20).fill('word').join(' ')], 5); assert.equal(b.rows[1].start, 2.5); assert.equal(b.must.length, 2);
});
test('pasted tables: counts are read, bad lines are reported, never guessed', async () => {
  const x = await import('../backend/src/instagram/tools'); assert.deepEqual(['12,300', '12.3K', '1.2M', '3 lakh', 'many'].map(x.count), [12300, 12300, 1200000, 300000, null]);
  const r = x.readTable('account, median, views, hook\n@a, 11000, 412000, "Nobody tells you this, ever"\n@b, 2K, 1K, Stop doing it\n@c, 1, lots, x\n@d, 5, 9, one, two', ['title', 'views']); assert.equal(r.rows.length, 2); assert.equal(r.skipped.length, 2); assert.equal(r.rows[0].title, 'Nobody tells you this, ever'); assert.deepEqual(x.readTable('a,b\n1,2', ['views']).missing, ['views']);
  const k = x.rankReels(r.rows); assert.equal(k.reels[0].times, 37.5); assert.equal(k.enough, false);
});
test('only the spoken part of a Reel is scored', async () => { const x = await import('../backend/src/instagram/tools'); assert.equal(x.prose('reel', 'SCRIPT\nWe lost it.\n\nON SCREEN\n0:00 BOLT'), 'We lost it.'); assert.equal(x.prose('story', 'Frame 1'), ''); assert.equal(x.prose('caption', 'Hi'), 'Hi'); });
test('13 skills, and only for signed-in people', async () => { const j = (await c.get('/api/instagram')).json; assert.deepEqual(j.skills.map((s: any) => s.key).sort(), ['audit', 'caption', 'carousel', 'comment', 'dm', 'human', 'plan', 'profile', 'reel', 'reply', 'repurpose', 'story', 'viral']); assert.equal((await t.client().get('/api/instagram')).status, 401); assert.equal((await run('nope', {})).status, 404); });
test('voice: saved, sent to Claude, and read from own texts without saving', async () => {
  assert.equal((await c.put('/api/instagram/voice', VOICE)).status, 200); assert.equal((await c.put('/api/instagram/voice', { ...VOICE, pace: 'fast' })).status, 400);
  claudeState.reply = () => json({ sound: 'Calm — dry', use: 'yard', avoid: 'x', emoji: '', language: 'English', does: '', audience: '', positions: '' }); assert.equal((await c.post('/api/instagram/voice/read', { samples: 'My own words. '.repeat(8) })).json.sound, 'Calm, dry'); assert.equal((await c.get('/api/instagram')).json.voice.sound, 'Dry');
});
const HOOKS = { oneIdea: 'i', hooks: [{ formulaId: 26, spoken: 'Some general thoughts about business and how it works', onScreen: 'THOUGHTS', why: 'w' }, { formulaId: 1, spoken: 'We lost $18,000 on one missing bolt.', onScreen: '$18,000 BOLT', why: 'w' }, { formulaId: 99, spoken: 'Nobody checks this.', onScreen: 'CHECK', why: 'w' }] };
const isHooks = (b: any) => /You write hooks/.test(JSON.stringify(b.system)), script = (extra: string[] = []) => ({ lines: ['A different first line', 'You sign for steel you never count.', ...extra, 'Count 40 bolts before you sign.', 'Comment QUOTE and check your bolt list.'].map((say) => ({ say, screen: 'COUNT', shot: 'yard' })), hookOnScreen: 'BOLT', captionIdea: 'c' });
test('Reel: the best scored hook opens the script, a dragging script gets one more try, invented numbers are shown', async () => {
  let n = 0; claudeState.reply = (b) => json(isHooks(b) ? HOOKS : script(n++ ? [] : [Array(30).fill('slow').join(' ')])); const o = (await run('reel', { idea: 'We lost $18,000 because one bolt was missing', seconds: 30 })).json.output;
  assert.equal(n, 2); assert.equal(o.hooks[0].spoken, 'We lost $18,000 on one missing bolt.'); assert.equal(o.script[0].say, o.hooks[0].spoken); assert.equal(o.hooks.find((h: any) => h.spoken.startsWith('Nobody')).formulaId, null); assert.deepEqual(o.review.numbers, ['40']); assert.deepEqual(o.beats.must, []); assert.match(o.text, /^SCRIPT\nWe lost/); assert.match(sent(), /Factory owners/); assert.match(sent(), /amazing, hustle/);
  claudeState.requests = []; const p = (await run('reel', { idea: 'We lost $18,000 because one bolt was missing', hook: 'My own hook about 18,000 bolts', hookId: 1 })).json.output; assert.equal(claudeState.requests.length, 1); assert.equal(p.script[0].say, 'My own hook about 18,000 bolts');
});
test('caption, carousel and Stories', async () => {
  claudeState.reply = () => json({ captions: [{ angle: 'a', body: 'Comment QUOTE — I will send the list.\n\nIt is amazing.', hashtags: ['#steel shed', 'peb', 'a', 'b', 'c', 'd', 'e'] }], altText: 'x' }); const o = (await run('caption', { about: 'A shed in Madurai', keywords: 'shed cost' })).json.output.captions[0]; assert.equal((o.text.match(/#/g) ?? []).length, 5); assert.ok(o.text.startsWith('Comment QUOTE, I will')); assert.deepEqual(o.review.avoided, ['amazing']);
  claudeState.reply = () => json({ fits: true, fitNote: '', slides: [{ role: 'cover', headline: 'One two three four five six seven', body: 'p' }, { role: 'idea', headline: 'H', body: 'B' }, { role: 'cta', headline: 'Save it', body: '' }], caption: 'C', hashtags: [], altText: '' }); const k = (await run('carousel', { idea: 'Three checks before you sign' })).json.output; assert.equal(k.tips.length, 1); assert.match(k.text, /^1\/3 One/); assert.equal(k.handle, '@asha');
  claudeState.reply = () => json({ frames: [{ show: 'Hand on steel', say: 'Look', onScreen: '', sticker: 'poll', stickerText: 'Checked yours?', options: ['Yes', 'No'] }], after: 'Answer everyone.' }); assert.match((await run('story', { today: 'Steel arrived today' })).json.output.text, /Poll: Checked yours\? \(Yes \/ No\)/);
});
test('comments and replies that say nothing are never shown', async () => {
  const good = 'The bolt list point is the one most buyers miss. Who checks it on your site?', set = (l: string[]) => ({ worthIt: true, why: 'w', pick: 'p', comments: l.map((text) => ({ type: 'Ask the real question', text })) }); let n = 0;
  claudeState.reply = () => json(set(n++ ? ['Great post!', good] : ['Great post!', 'Love this!'])); assert.deepEqual((await run('comment', { post: 'Always count your bolts.' })).json.output.comments.map((x: any) => x.text), [good]); assert.equal(n, 2); claudeState.reply = () => json(set(['Great post!'])); assert.equal((await run('comment', { post: 'Always count your bolts.' })).status, 502);
  const r = (bucket: string, reply: string | null) => ({ from: 'Ravi', comment: 'c', bucket, reply, needsYou: null, reelIdea: 'r' }); claudeState.reply = () => json({ replies: [r('support', 'Glad the bolts made you laugh'), r('question', 'Thank you so much!'), r('noise', 'x'), r('lead', 'Count them at the gate, before the truck leaves. Want our sheet?')] });
  const o = (await run('reply', { post: 'Always count your bolts.', comments: 'Ravi: how?' })).json.output; assert.deepEqual(o.replies.map((x: any) => x.bucket), ['lead', 'question', 'support', 'noise']); assert.equal(o.replies[1].reply, null); assert.equal(o.replies[1].reelIdea, 'r'); assert.equal(o.replies[3].reply, null); assert.equal(o.replies[0].reelIdea, null);
});
test('DM: needs a reason, two follow-ups only', async () => {
  assert.equal((await run('dm', { who: '@ravi', trigger: '' })).status, 400); claudeState.reply = () => json({ cold: true, coldNote: 'n', message: 'Ravi, here it is.', followUps: ['a', 'b', 'c'] }); const o = (await run('dm', { kind: 'warm', who: '@ravi', trigger: 'He answered my Story' })).json.output; assert.equal(o.cold, true); assert.deepEqual(o.followUps.map((x: any) => x.days), [4, 10]);
});
const post = (day: string, format: string, x = {}) => ({ day, format, time: '19:30', topic: `T ${day}`, hookId: 1, hook: 'We lost $5 on it.', keyMessage: 'k', cta: 'c', why: 'w', type: 'Proof', ...x });
test('plan: into the calendar once, and only accounts the person named', async () => {
  claudeState.reply = () => json({ posts: [post('Friday', 'carousel', { time: 'evening' }), post('Tuesday', 'reel')], stories: [{ day: 'Monday', idea: 'i' }], engage: [{ account: '@one', role: 'peer', how: 'h' }, { account: '@invented', role: 'reach', how: 'h' }], lookFor: [] }); assert.equal((await run('plan', { weekStart: '2027-01-05', happened: 'We lost a client this week' })).status, 400);
  const p = (await run('plan', { weekStart: '2027-01-04', happened: 'We lost a client this week', accounts: '@one, @two' })).json; assert.deepEqual(p.output.posts.map((x: any) => x.date), ['2027-01-05', '2027-01-08']); assert.deepEqual(p.output.engage.map((x: any) => x.account), ['@one']);
  assert.deepEqual((await c.post('/api/instagram/calendar', { planId: p._id })).json, { added: 2, kept: 0 }); assert.deepEqual((await c.post('/api/instagram/calendar', { planId: p._id })).json, { added: 0, kept: 2 }); const w = (await c.get('/api/instagram/items?from=2027-01-04&to=2027-01-10')).json; assert.deepEqual(w.map((x: any) => [x.kind, x.status, x.time]), [['reel', 'idea', '19:30'], ['carousel', 'idea', '']]);
});
test('repurposing gives all three formats and marks a quote that is not in the source', async () => {
  const source = `We count every bolt at the gate. ${'More words about steel. '.repeat(8)}`; claudeState.reply = () => json({ found: [], thin: false, posts: [post('Monday', 'reel', { quote: 'We count every bolt, at the gate' }), post('Wednesday', 'carousel', { quote: 'Never said that' }), post('Sunday', 'story', { quote: '' })] });
  const p = (await run('repurpose', { source, weekStart: '2027-02-01' })).json; assert.deepEqual(p.output.posts.map((x: any) => x.inSource), [true, false, false]); assert.equal((await c.post('/api/instagram/calendar', { planId: p._id })).json.added, 3);
});
test('profile: points stay inside the rubric and unknown items are not counted', async () => {
  assert.equal((await run('profile', { handle: '@a' })).status, 400); claudeState.reply = () => json({ scores: [{ id: 'name_field', points: 50, note: 'n' }, { id: 'bio_body', points: 2.4, note: 'n' }, { id: 'photo', points: null, note: '' }], names: ['x'.repeat(33)], bios: ['b'], pinned: [], highlights: [], link: '', covers: '' }); const o = (await run('profile', { bio: 'We build sheds' })).json.output; assert.equal(o.total, 14); assert.equal(o.outOf, 20); assert.equal(o.scores.length, 12); assert.equal(o.names[0].over, 3);
});
test('trends: from noted Reels, or from the web with real sources only, and the next Reel learns from it', async () => {
  const idea = { hookId: 3, hook: 'Nobody tells you to count bolts.', idea: 'i' }; claudeState.reply = (b) => (b.tools ? { content: [{ type: 'text', text: 'found' }] } : json({ headline: 'Web', confidence: 'c', patterns: [{ pattern: 'p', evidence: 'e', url: 'https://invented.example' }], ideas: [idea] })); assert.deepEqual((await run('viral', { niche: 'steel' })).json.output.patterns, []);
  claudeState.reply = () => json({ headline: 'Confessions win', confidence: 'c', patterns: [{ pattern: 'Cost first', evidence: 'e', url: null }], ideas: [idea] }); const o = (await run('viral', { niche: 'steel', rows: 'account,median,views,hook\n@a,100,900,I lost $50 on it' })).json.output; assert.equal(o.numbers.reels[0].times, 9); assert.equal(o.ideas[0].rating.verdict !== undefined, true); assert.match((await run('viral', { niche: 'steel', rows: 'one,two\n1,2' })).json.error, /hook, views/);
  claudeState.requests = []; claudeState.reply = (b) => json(isHooks(b) ? HOOKS : script()); await run('reel', { idea: 'We lost money on one bolt' }); assert.match(sent(0), /Confessions win/);
});
test('humanizer: a second pass for what is left, score before and after', async () => {
  let n = 0; claudeState.reply = () => json({ text: n++ ? 'We use it {{your number}} times.' : 'We leverage it — {{your number}} times.', changes: [] }); const o = (await run('human', { text: 'We leverage robust systems.' })).json.output; assert.equal(n, 2); assert.equal(o.text, 'We use it {{your number}} times.'); assert.deepEqual(o.left, []); assert.equal(o.before, null);
});
test('approval belongs to one exact text, and there is no way to publish', async () => {
  const before = (await c.get('/api/pending')).json.count, i = (await c.post('/api/instagram/items', { kind: 'caption', text: 'Count your bolts.', submit: true })).json, at = `/api/instagram/items/${i._id}`; assert.equal(i.status, 'ready'); assert.equal((await c.get('/api/pending')).json.count, before + 1);
  assert.equal((await c.post(`${at}/posted`)).status, 400); assert.equal((await c.post(`${at}/approve`, { text: 'other' })).status, 409); assert.equal((await c.post(`${at}/approve`, { text: i.text })).json.status, 'approved'); assert.equal((await c.post(`${at}/publish`)).status, 404);
  assert.equal((await c.put(at, { plannedFor: '2027-03-01' })).json.status, 'approved'); assert.equal((await c.put(at, { text: 'New words here.', status: 'approved' })).json.status, 'draft'); assert.equal((await c.post(`${at}/posted`)).status, 400);
  assert.equal((await c.post('/api/instagram/items', { kind: 'reel', text: 'Saved {{your number}}', submit: true })).json.status, 'draft');
  await c.post(`${at}/submit`); await c.post(`${at}/approve`, { text: 'New words here.' }); assert.equal((await c.post(`${at}/posted`, { url: 'https://evil.example' })).status, 400); assert.equal((await c.post(`${at}/posted`, { url: 'https://www.instagram.com/p/x/' })).json.status, 'posted'); assert.equal((await c.put(at, { text: 'x' })).status, 400);
});
test('audit uses entered and pasted numbers', async () => {
  const none = { reach: null, likes: null, comments: null, saves: null, shares: null, follows: null }, i = (await c.get('/api/instagram/items?status=posted')).json[0]; assert.equal((await run('audit', {})).json.code, 'NO_RESULTS'); assert.equal((await c.put(`/api/instagram/items/${i._id}/metrics`, { ...none, views: 100 })).status, 200);
  claudeState.reply = () => json({ headline: 'h', confidence: 'c', findings: [], doMore: ['d'], stop: ['s'], problem: 'hook', next: [] }); const o = (await run('audit', { rows: 'hook,format,views,reach,shares\nI lost $5,Reel,900,500,10\nTips,Carousel,300,,' })).json.output; assert.equal(o.numbers.medianViews, 300); assert.equal(o.numbers.posts[0].times, 3); assert.equal(o.numbers.posts[0].sendsPerReach, 2); assert.equal(o.numbers.posts.length, 3); assert.equal(o.numbers.posts[1].sendsPerReach, null);
});
test('one user cannot reach another user\'s Instagram drafts', async () => {
  const { User } = await import('../backend/src/db'), { hashPassword } = await import('../backend/src/lib/crypto'); await User.create({ email: 'b@b.co', name: 'B', passHash: await hashPassword('long-enough-password') }); const b = t.client(); await b.post('/api/auth/signin', { email: 'b@b.co', password: 'long-enough-password' });
  const i = (await c.post('/api/instagram/items', { kind: 'dm', text: 'Hello Ravi, here it is.' })).json; for (const p of ['submit', 'approve', 'return', 'posted']) assert.equal((await b.post(`/api/instagram/items/${i._id}/${p}`, { text: i.text })).status, 404); assert.equal((await b.call('DELETE', `/api/instagram/items/${i._id}`)).status, 404); assert.equal((await b.get('/api/instagram/items')).json.length, 0); assert.equal((await b.get('/api/instagram')).json.voice.name, '');
});

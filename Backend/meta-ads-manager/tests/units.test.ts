import assert from 'node:assert/strict';
import { test } from 'node:test';
process.env.NODE_ENV = 'test'; process.env.APP_SECRET = 'x'.repeat(64);
const { resolve, previous, readRange } = await import('../backend/src/lib/dates');
const { toMinor, fromMinor, money } = await import('../backend/src/lib/money');
const { seal, open, hashPassword, checkPassword } = await import('../backend/src/lib/crypto');
const { metrics } = await import('../backend/src/services/insights');
const { Plan, problems, adsetSpec, creativeSpec, targeting } = await import('../backend/src/meta/plan');
const { explain } = await import('../backend/src/meta/client');
const { analyse } = await import('../backend/src/services/optimizer');
const { sniff } = await import('../backend/src/services/media');
const { safeSvg, render } = await import('../backend/src/ai/banner');
const { zoned } = await import('../backend/src/ai/generate');
const { period } = await import('../backend/src/services/reports');
const { frameOf } = await import('../backend/src/services/launch');
const { audienceSpec } = await import('../backend/src/services/audiences');

const tz = 'Asia/Kolkata', at = new Date('2026-12-23T20:00:00Z'); // already 24 December in India
test('date ranges follow the ad account time zone', () => {
  assert.deepEqual(resolve('today', tz, at), { since: '2026-12-24', until: '2026-12-24' });
  assert.deepEqual(resolve('last_7d', tz, at), { since: '2026-12-17', until: '2026-12-23' });
  assert.deepEqual(resolve('last_week', tz, at), { since: '2026-12-14', until: '2026-12-20' });
  assert.deepEqual(resolve('last_month', tz, at), { since: '2026-11-01', until: '2026-11-30' });
});
test('comparison periods are fair', () => {
  assert.deepEqual(previous({ since: '2026-12-17', until: '2026-12-23' }), { since: '2026-12-10', until: '2026-12-16' });
  assert.deepEqual(previous({ since: '2026-12-01', until: '2026-12-24' }, 'this_month'), { since: '2026-11-01', until: '2026-11-24' });
  assert.deepEqual(previous({ since: '2026-03-01', until: '2026-03-31' }, 'this_month'), { since: '2026-02-01', until: '2026-02-28' });
  assert.deepEqual(previous({ since: '2026-12-21', until: '2026-12-24' }, 'this_week'), { since: '2026-12-14', until: '2026-12-17' });
  assert.throws(() => readRange({ since: '2026-12-02', until: '2026-12-01' }, tz));
});
test('report periods are finished periods', () => {
  assert.deepEqual(period('daily', tz, at), { since: '2026-12-23', until: '2026-12-23' });
  assert.deepEqual(period('weekly', tz, at), { since: '2026-12-14', until: '2026-12-20' });
  assert.deepEqual(period('monthly', tz, new Date('2026-01-05T08:00:00Z')), { since: '2025-12-01', until: '2025-12-31' });
});
test('money uses the smallest unit of each currency', () => {
  assert.equal(toMinor(1000, 'INR'), 100000); assert.equal(toMinor(19.99, 'USD'), 1999); assert.equal(toMinor(5000, 'JPY'), 5000); assert.equal(fromMinor('100000', 'INR'), 1000); assert.equal(fromMinor(undefined, 'INR'), null);
  assert.match(money(100000, 'INR'), /1,00,000/);
});
test('tokens are encrypted and tamper-proof, passwords are hashed', async () => {
  const s = seal('secret-token'); assert.ok(!s.includes('secret')); assert.equal(open(s), 'secret-token'); assert.throws(() => open(`${s.slice(0, -3)}AAA`));
  const h = await hashPassword('correct horse'); assert.ok(await checkPassword('correct horse', h)); assert.ok(!(await checkPassword('wrong', h)));
});
test('conversions reported under several names are counted once', () => {
  const m = metrics({ spend: '1000', impressions: '10000', inline_link_clicks: '200', reach: '5000', actions: [{ action_type: 'purchase', value: '4' }, { action_type: 'omni_purchase', value: '5' }, { action_type: 'offsite_conversion.fb_pixel_purchase', value: '4' }, { action_type: 'lead', value: '3' }, { action_type: 'onsite_conversion.lead_grouped', value: '3' }], action_values: [{ action_type: 'omni_purchase', value: '4000' }] });
  assert.equal(m.purchases, 5); assert.equal(m.leads, 3); assert.equal(m.roas, 4); assert.equal(m.cpc, 5); assert.equal(m.ctr, 2); assert.equal(m.cpm, 100); assert.equal(m.frequency, 2);
});
test('missing data stays empty instead of becoming a made-up zero', () => { const m = metrics({}); assert.equal(m.cpc, null); assert.equal(m.roas, null); assert.equal(m.ctr, null); assert.equal(m.costPerResult, null); assert.equal(m.reach, null); });
test('Meta\'s own results win over the objective fallback', () => { const m = metrics({ spend: '100', objective: 'OUTCOME_LEADS', actions: [{ action_type: 'lead', value: '9' }], results: [{ indicator: 'actions:onsite_conversion.lead_grouped', values: [{ value: '4' }] }] }); assert.equal(m.results, 4); assert.equal(m.costPerResult, 25); assert.equal(m.resultType, 'Leads'); });

const media = 'a'.repeat(24), a = { pageId: '555', instagramId: '666', pixelId: '444' };
const plan = (x: object = {}) => Plan.parse({ name: 'P', goal: 'traffic_clicks', budget: { type: 'daily', amount: 1000 }, schedule: { start: null, end: null }, audience: { geo: [{ type: 'region', key: '1753', name: 'Tamil Nadu' }], ageMin: 18, ageMax: 35, gender: 'all' }, placements: { automatic: false, list: ['instagram_feed', 'instagram_reels', 'facebook_feed'] }, link: 'https://shop.example/x', cta: 'SHOP_NOW', variations: [{ name: 'A', primaryText: 'Hello', headline: 'H', description: '', mediaId: media }], ...x });
test('the ad set matches what the user asked for', () => {
  const s: any = adsetSpec(plan(), a, '1', 'INR');
  assert.equal(s.daily_budget, 100000); assert.equal(s.optimization_goal, 'LINK_CLICKS'); assert.equal(s.targeting.age_min, 18); assert.equal(s.targeting.age_max, 35); assert.deepEqual(s.targeting.targeting_automation, { advantage_audience: 0 });
  assert.deepEqual(s.targeting.geo_locations, { regions: [{ key: '1753' }] }); assert.deepEqual(s.targeting.publisher_platforms, ['instagram', 'facebook']); assert.deepEqual(s.targeting.instagram_positions, ['stream', 'reels']);
});
test('Advantage+ audience sends the ages as a suggestion', () => { const t = targeting({ ...plan().audience, ageMin: 30, advantage: true }, { automatic: true, list: [] }); assert.equal(t.age_min, 25); assert.equal(t.age_max, 65); assert.deepEqual(t.age_range, [30, 35]); assert.equal(t.publisher_platforms, undefined); });
test('sales and lead goals carry the right promoted object and button', () => {
  assert.deepEqual((adsetSpec(plan({ goal: 'sales_website' }), a, '1', 'INR') as any).promoted_object, { pixel_id: '444', custom_event_type: 'PURCHASE' });
  const p = plan({ goal: 'leads_form', leadFormId: '321', link: null }), c: any = creativeSpec(p, p.variations[0], a, { kind: 'image', hash: 'H' }); assert.equal(c.object_story_spec.link_data.call_to_action.value.lead_gen_form_id, '321');
  const v: any = creativeSpec(plan(), plan().variations[0], a, { kind: 'video', videoId: '9', thumbnail: 't' }); assert.equal(v.object_story_spec.video_data.video_id, '9'); assert.equal(v.object_story_spec.video_data.call_to_action.value.link, 'https://shop.example/x');
  assert.equal(c.degrees_of_freedom_spec.creative_features_spec.product_extensions.enroll_status, 'OPT_OUT');
});
test('every problem that would block publishing is named', () => {
  assert.deepEqual(problems(plan(), a, { [media]: 'image' }), []);
  assert.match(problems(plan({ link: null }), a, {}).join(' '), /website link.*Ad 1 needs an image/); assert.match(problems(plan({ goal: 'sales_website' }), { pageId: '5' }, { [media]: 'image' }).join(' '), /Pixel/);
  assert.match(problems(plan({ goal: 'awareness_video' }), a, { [media]: 'image' }).join(' '), /needs a video/); assert.match(problems(plan({ budget: { type: 'lifetime', amount: 5 } }), a, { [media]: 'image' }).join(' '), /end date/);
  assert.match(problems(plan({ audience: { ...plan().audience, geo: [{ type: 'country', key: 'DE', name: 'Germany' }] } }), a, { [media]: 'image' }).join(' '), /EU/);
});
test('Meta errors become clear messages', () => { assert.equal(explain({ code: 190 }).kind, 'token'); assert.equal(explain({ code: 17 }).kind, 'rate'); assert.equal(explain({ code: 80004 }).kind, 'rate'); assert.equal(explain({ code: 200, error_subcode: 1870034 }).kind, 'terms'); assert.equal(explain({ code: 200 }).kind, 'permission'); assert.match(explain({ code: 100, error_user_msg: 'Too low' }).message, /Too low/); });

const r = (id: string, spend: number, results: number, x: object = {}) => ({ id, name: id, spend, results, resultType: 'Lead', costPerResult: results ? spend / results : null, roas: null, ctr: 1, impressions: 5000, frequency: 1, campaignId: id, adsetId: 's', adset: 's', ...x }) as any;
const camp = (id: string, daily: number | null) => ({ id, name: id, effective: 'ACTIVE', status: 'ACTIVE', daily }) as any;
const run = (x: object) => analyse({ cur: 'INR', minSpend: 500, maxChangePct: 20, campaignRows: [], adRows: [], daily: [], campaigns: [], adsets: [], ads: [], ...x });
test('the optimizer finds waste, winners and expensive campaigns', () => {
  const f = run({ campaignRows: [r('good', 5000, 100), r('mid', 5000, 50), r('mid2', 5000, 50), r('bad', 5000, 0), r('dear', 5000, 20)], campaigns: ['good', 'mid', 'mid2', 'bad', 'dear'].map((i) => camp(i, 1000)) });
  assert.equal(f.find((x) => x.id === 'bad')?.kind, 'waste'); assert.equal(f.find((x) => x.id === 'good')?.kind, 'winner'); assert.equal(f.find((x) => x.id === 'dear')?.kind, 'high_cost');
  assert.deepEqual(f.find((x) => x.id === 'good')?.proposal?.params, { level: 'campaign', id: 'good', type: 'daily', amount: 1200 }); assert.equal(f.find((x) => x.id === 'mid'), undefined); assert.ok(f.find((x) => x.id === 'bad')?.estimate);
});
test('the optimizer does not judge too early or mix result types', () => { assert.deepEqual(run({ campaignRows: [r('new', 100, 0)], campaigns: [camp('new', 100)] }), []); assert.deepEqual(run({ campaignRows: [r('a', 5000, 100), r('b', 5000, 10, { resultType: 'Purchase' })], campaigns: [camp('a', 1), camp('b', 1)] }), []); });
test('the only running ad in an ad set is never offered for pausing', () => { const ad = { id: 'x', adsetId: 's', effective: 'ACTIVE' } as any; assert.equal(run({ adRows: [r('x', 5000, 0)], ads: [ad] })[0].proposal, undefined); assert.ok(run({ adRows: [r('x', 5000, 0)], ads: [ad, { ...ad, id: 'y' }] })[0].proposal); });
test('unusual spending is noticed, normal variation is not', () => { const d = (n: number[]) => n.map((spend, i) => ({ spend, date: `2026-12-${String(i + 1).padStart(2, '0')}` })) as any; assert.equal(run({ daily: d([100, 110, 90, 105, 95, 100, 100, 400]) })[0].kind, 'unusual_spend'); assert.deepEqual(run({ daily: d([100, 110, 90, 105, 95, 100, 100, 120]) }), []); });

test('file types come from the bytes', () => { assert.equal(sniff(Buffer.from('<script>alert(1)</script>........')), null); assert.equal(sniff(Buffer.concat([Buffer.from([0, 0, 0, 20]), Buffer.from('ftypisom')]))?.mime, 'video/mp4'); });
test('banner drawings cannot load or run anything', () => {
  const ok = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#c00"/><text x="5" y="50" font-family="Arial" font-size="20">₹ Hi</text></svg>';
  const img = sniff(render(safeSvg(ok), 200)); assert.deepEqual([img?.width, img?.height], [200, 200]);
  for (const x of ['<script>1</script>', '<image href="https://evil.example/x.png"/>', '<image href="file:///C:/Windows/win.ini"/>', '<rect onload="x()"/>', '<rect fill="url(https://evil.example)"/>', '<foreignObject/>']) assert.throws(() => safeSvg(ok.replace('</svg>', `${x}</svg>`)), x);
});
test('only Facebook frames are shown as previews', () => { assert.throws(() => frameOf('<iframe src="https://evil.example/facebook.com"></iframe>')); assert.throws(() => frameOf('<iframe src="https://evilfacebook.com/"></iframe>')); assert.equal(frameOf('<iframe src="https://www.facebook.com/x?a=1&amp;b=2" width="300" height="500"></iframe>').src, 'https://www.facebook.com/x?a=1&b=2'); });
test('times carry the account time zone', () => { assert.equal(zoned('2026-12-25', '09:00', tz), '2026-12-25T09:00:00+05:30'); assert.equal(zoned('2026-07-01', '09:00', 'America/New_York'), '2026-07-01T09:00:00-04:00'); });
test('lookalikes follow the v27 rule and retention limits hold', () => { const l: any = audienceSpec({ kind: 'lookalike', name: 'L', days: 30, sourceId: '5', percent: 2 }, {}); assert.deepEqual(l.lookalike_spec, { type: 'similarity', ratio: 0.02 }); assert.throws(() => audienceSpec({ kind: 'website', name: 'W', days: 365 }, { pixelId: '4' }), /180/); });

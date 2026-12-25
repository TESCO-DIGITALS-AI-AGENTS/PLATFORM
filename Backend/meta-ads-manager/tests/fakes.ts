// Local stand-ins for Meta and Claude. They enforce the documented rules the app has to respect, and hold test data only.
import http from 'node:http';
import { createHmac } from 'node:crypto';

const listen = (h: http.RequestListener) => new Promise<{ url: string; close: () => void }>((ok) => { const s = http.createServer(h); s.listen(0, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${(s.address() as any).port}`, close: () => { s.closeAllConnections(); s.close(); } })); });
const read = (req: http.IncomingMessage) => new Promise<Buffer>((ok) => { const c: Buffer[] = []; req.on('data', (d) => c.push(d)); req.on('end', () => ok(Buffer.concat(c))); });
export const today = (n = 0) => new Date(new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())}T00:00:00Z`).getTime() + n * 864e5).toISOString().slice(0, 10);

export const metaState = {
  token: 'USER_LONG_TOKEN', expired: false, failNext: null as null | { path: RegExp; error: any; times: number }, calls: [] as { method: string; path: string; params: any }[], objects: new Map<string, any>(), seq: 9000, granted: ['ads_management', 'ads_read', 'pages_show_list', 'business_management'], insights: null as null | ((p: any) => any[]),
};
export function resetMeta() {
  Object.assign(metaState, { expired: false, failNext: null, calls: [], seq: 9000, insights: null }); const o = metaState.objects; o.clear();
  const add = (kind: string, x: any) => o.set(x.id, { kind, account_id: '111', ...x });
  add('campaign', { id: '1001', name: 'Diwali Sale', objective: 'OUTCOME_LEADS', status: 'ACTIVE', effective_status: 'ACTIVE', special_ad_categories: [], created_time: '2026-11-01T00:00:00+0530' });
  add('campaign', { id: '1002', name: 'Brochure Leads', objective: 'OUTCOME_LEADS', status: 'ACTIVE', effective_status: 'ACTIVE', daily_budget: '200000', special_ad_categories: [], created_time: '2026-11-01T00:00:00+0530' });
  add('campaign', { id: '1003', name: 'Old Test', objective: 'OUTCOME_LEADS', status: 'ACTIVE', effective_status: 'ACTIVE', daily_budget: '100000', special_ad_categories: [], created_time: '2026-11-01T00:00:00+0530' });
  const t = { geo_locations: { countries: ['IN'] }, age_min: 18, age_max: 45 };
  add('adset', { id: '2001', name: 'Chennai 25-45', campaign_id: '1001', status: 'ACTIVE', effective_status: 'ACTIVE', daily_budget: '100000', optimization_goal: 'LEAD_GENERATION', targeting: t, start_time: '2026-11-01T00:00:00+0530' });
  add('adset', { id: '2002', name: 'Interests', campaign_id: '1002', status: 'ACTIVE', effective_status: 'ACTIVE', optimization_goal: 'LEAD_GENERATION', targeting: t });
  add('adset', { id: '2003', name: 'Broad', campaign_id: '1003', status: 'ACTIVE', effective_status: 'ACTIVE', optimization_goal: 'LEAD_GENERATION', targeting: t });
  for (const [id, s, c, n] of [['3001', '2001', '1001', 'Video A'], ['3002', '2001', '1001', 'Image B'], ['3003', '2002', '1002', 'Brochure'], ['3004', '2003', '1003', 'Old ad']]) add('ad', { id, name: n, adset_id: s, campaign_id: c, status: 'ACTIVE', effective_status: 'ACTIVE', creative: { id: `c${id}`, title: `${n} title`, body: `${n} body` } });
  add('foreign', { id: '7777', kind: 'campaign', account_id: '999', name: 'Someone else', status: 'ACTIVE' });
}
const leads = (n: number) => (n ? { actions: [{ action_type: 'lead', value: String(n) }, { action_type: 'onsite_conversion.lead_grouped', value: String(n) }, { action_type: 'post_engagement', value: '50' }], results: [{ indicator: 'actions:onsite_conversion.lead_grouped', values: [{ value: String(n) }] }] } : { results: [{ indicator: 'actions:onsite_conversion.lead_grouped', values: [{ value: '0' }] }] });
const row = (spend: number, clicks: number, n: number, x: object = {}) => ({ spend: String(spend), impressions: String(clicks * 80), reach: String(clicks * 50), inline_link_clicks: String(clicks), objective: 'OUTCOME_LEADS', ...leads(n), ...x });
function insightRows(p: any): any[] {
  if (metaState.insights) return metaState.insights(p);
  const range = JSON.parse(p.time_range), only = p.filtering ? JSON.parse(p.filtering)[0].value : null;
  if (p.breakdowns) return p.breakdowns.startsWith('age') ? [row(9000, 700, 60, { age: '25-34', gender: 'female' }), row(6000, 500, 20, { age: '35-44', gender: 'male' })] : [row(15000, 1200, 80, { publisher_platform: 'instagram', platform_position: 'feed' })];
  if (p.level === 'account' && p.time_increment) { const out = []; for (let d = range.since; d <= range.until; d = new Date(+new Date(`${d}T00:00:00Z`) + 864e5).toISOString().slice(0, 10)) out.push(row(1000, 80, 5, { date_start: d, date_stop: d })); return out; }
  if (p.level === 'account') return [row(15000, 1200, 80, { reach: '41000' })];
  if (p.level === 'campaign') return [row(6000, 600, 60, { campaign_id: '1001', campaign_name: 'Diwali Sale' }), row(6000, 400, 20, { campaign_id: '1002', campaign_name: 'Brochure Leads' }), row(3000, 200, 0, { campaign_id: '1003', campaign_name: 'Old Test' })];
  if (p.level === 'ad') return [row(3000, 400, 50, { ad_id: '3001', ad_name: 'Video A', adset_id: '2001', adset_name: 'Chennai 25-45', campaign_id: '1001', campaign_name: 'Diwali Sale' }), row(3000, 200, 0, { ad_id: '3002', ad_name: 'Image B', adset_id: '2001', adset_name: 'Chennai 25-45', campaign_id: '1001', campaign_name: 'Diwali Sale' })].filter((r) => !only || true);
  return [row(6000, 600, 60, { adset_id: '2001', adset_name: 'Chennai 25-45', campaign_id: '1001', campaign_name: 'Diwali Sale' })];
}
class Refuse extends Error { constructor(public body: any) { super(); } }
const no = (message: string, code = 100, x: object = {}) => { throw new Refuse({ message, code, fbtrace_id: 'T', ...x }); };
export const startMeta = () => listen(async (req, res) => {
  const u = new URL(req.url!, 'http://x'), raw = await read(req), isForm = (req.headers['content-type'] ?? '').includes('multipart'), p: any = Object.fromEntries(req.method === 'GET' ? u.searchParams : isForm ? [['multipart', 'yes']] : new URLSearchParams(raw.toString()));
  const path = u.pathname.replace(/^\/v27\.0\//, ''), reply = (j: any, s = 200) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
  metaState.calls.push({ method: req.method!, path, params: p });
  try {
    if (!u.pathname.startsWith('/v27.0/')) no('Unknown version', 2635);
    if (u.searchParams.has('access_token')) no('Tokens must not be in the URL');
    const f = metaState.failNext; if (f && f.path.test(path) && f.times-- > 0) { if (f.times <= 0) metaState.failNext = null; throw new Refuse(f.error); }
    if (path === 'oauth/access_token') { if (p.client_secret !== 'test-app-secret') no('Bad secret', 101); return reply({ access_token: p.grant_type ? metaState.token : 'SHORT', token_type: 'bearer' }); }
    const token = (req.headers.authorization ?? '').replace('Bearer ', '');
    if (path === 'debug_token') return reply({ data: { is_valid: true, app_id: '424242', user_id: '1', expires_at: Math.floor(Date.now() / 1000) + 5184000 } });
    if (metaState.expired || ![metaState.token, 'PAGE_TOKEN'].includes(token)) no('Error validating access token', 190);
    if (!isForm && p.appsecret_proof !== createHmac('sha256', 'test-app-secret').update(token).digest('hex')) no('Invalid appsecret_proof', 100);
    const O = metaState.objects, list = (k: string, w: (x: any) => boolean = () => true) => reply({ data: [...O.values()].filter((x) => x.kind === k && x.account_id === '111' && w(x)).map((x) => ({ ...x, campaign: { name: O.get(x.campaign_id)?.name, objective: O.get(x.campaign_id)?.objective }, adset: { name: O.get(x.adset_id)?.name } })) });
    const create = (kind: string, x: any) => { const id = String(++metaState.seq); O.set(id, { kind, account_id: '111', id, effective_status: x.status, ...x }); return id; };
    const j = (s: any) => (s ? JSON.parse(s) : undefined);
    if (req.method === 'GET') {
      if (path === 'me') return reply({ id: '1', name: 'Test Person' });
      if (path === 'me/permissions') return reply({ data: metaState.granted.map((permission) => ({ permission, status: 'granted' })) });
      if (path === 'me/adaccounts') return reply({ data: [{ id: 'act_111', name: 'Test Shop', currency: 'INR', timezone_name: 'Asia/Kolkata', account_status: 1 }] });
      if (path === 'me/accounts') return reply({ data: [{ id: '555', name: 'Test Page', instagram_business_account: { id: '666', username: 'testshop' } }] });
      if (path === 'me/businesses') return reply({ data: [{ id: '888', name: 'Test Business' }] });
      if (path === 'act_111/adspixels') return reply({ data: [{ id: '444', name: 'Shop pixel' }] });
      if (path === 'act_111/insights') return reply({ data: insightRows(p) });
      if (path === 'act_111/campaigns') return list('campaign'); if (path === 'act_111/adsets') return list('adset'); if (path === 'act_111/ads') return list('ad');
      if (path === 'act_111/customaudiences') return reply({ data: [{ id: '51', name: 'Visitors', subtype: 'WEBSITE', approximate_count_lower_bound: 10000, approximate_count_upper_bound: 12000, delivery_status: { code: 200, description: 'Ready' } }, { id: '52', name: 'Buyers', subtype: 'CUSTOM', approximate_count_lower_bound: -1, approximate_count_upper_bound: -1, delivery_status: { code: 300, description: 'Too small' } }] });
      if (path === 'act_111/reachestimate') { const s = j(p.targeting_spec); if (!s.geo_locations || !Object.keys(s.geo_locations).length) no('countries is required'); const n = s.custom_audiences?.length === 2 ? 15000 : s.custom_audiences ? 10000 : 2000000; return reply({ data: { users_lower_bound: n, users_upper_bound: n, estimate_ready: true } }); }
      if (path === 'act_111/generatepreviews') return reply({ data: [{ body: '<iframe src="https://www.facebook.com/ads/api/preview_iframe.php?d=1&amp;t=2" width="320" height="560"></iframe>' }] });
      if (path === 'search') { const q = String(p.q).toLowerCase(); return reply({ data: p.type === 'adinterest' ? [{ id: '6003', name: 'Skin care', audience_size_lower_bound: 1000, audience_size_upper_bound: 2000 }, { id: '6004', name: 'Beauty', audience_size_lower_bound: 1000, audience_size_upper_bound: 2000 }].filter((x) => x.name.toLowerCase().includes(q)) : [{ key: '1753', name: 'Tamil Nadu', type: 'region', country_code: 'IN', country_name: 'India' }, { key: 'IN', name: 'India', type: 'country', country_code: 'IN', country_name: 'India' }].filter((x) => x.name.toLowerCase().includes(q)) }); }
      if (path === 'ads_archive') return reply({ data: j(p.ad_reached_countries)[0] === 'DE' ? [{ id: '77', page_name: 'Rival', ad_creative_bodies: ['Buy our cream'], ad_creative_link_titles: ['Cream'], publisher_platforms: ['instagram'] }] : [] });
      if (path === '555') return reply({ access_token: 'PAGE_TOKEN' }); if (path === '555/leadgen_forms') { if (token !== 'PAGE_TOKEN') no('Page token needed', 190); return reply({ data: [{ id: '321', name: 'Contact form', status: 'ACTIVE' }, { id: '322', name: 'Old', status: 'ARCHIVED' }] }); }
      const m = path.match(/^(\d+)(?:\/(\w+))?$/), o = m && O.get(m[1]); if (!o) no('Object does not exist', 100);
      if (m![2] === 'adsets') return list('adset', (x) => x.campaign_id === o.id); if (m![2] === 'ads') return list('ad', (x) => x.adset_id === o.id || x.campaign_id === o.id);
      if (o.kind === 'video') return reply({ status: { video_status: 'ready' }, thumbnails: { data: [{ uri: 'https://scontent.fbcdn.net/t.jpg', is_preferred: true }] } });
      return reply(o);
    }
    if (path === 'act_111/adimages') { if (!p.bytes) no('No image'); return reply({ images: { bytes: { hash: 'IMGHASH' } } }); }
    if (path === 'act_111/advideos') return reply({ id: create('video', {}) });
    if (path === 'act_111/campaigns') {
      if (!p.special_ad_categories) no('special_ad_categories is required'); if (!/^OUTCOME_/.test(p.objective)) no('Invalid objective');
      if (!p.daily_budget && !p.lifetime_budget && !['true', 'false'].includes(p.is_adset_budget_sharing_enabled)) no('is_adset_budget_sharing_enabled is required');
      return reply({ id: create('campaign', { ...p, special_ad_categories: j(p.special_ad_categories) }) });
    }
    if (path === 'act_111/adsets') {
      const t = j(p.targeting); if (!O.get(p.campaign_id)) no('Campaign missing'); if (![0, 1].includes(t?.targeting_automation?.advantage_audience)) no('advantage_audience must be set'); if (!Object.keys(t.geo_locations).length) no('Location required');
      if (!/^\d+$/.test(p.daily_budget ?? p.lifetime_budget)) no('Budget must be a whole number'); if (p.lifetime_budget && !p.end_time) no('end_time required'); if (p.optimization_goal === 'OFFSITE_CONVERSIONS' && !j(p.promoted_object)?.pixel_id) no('Pixel required');
      return reply({ id: create('adset', { ...p, targeting: t }) });
    }
    if (path === 'act_111/adcreatives') { const s = j(p.object_story_spec); if (!s?.page_id || !(s.link_data || s.video_data || s.photo_data)) no('Bad story spec'); return reply({ id: create('creative', { story: s }) }); }
    if (path === 'act_111/ads') { if (!O.get(p.adset_id) || !O.get(j(p.creative).creative_id)) no('Missing parent'); return reply({ id: create('ad', { ...p, creative: j(p.creative), campaign_id: O.get(p.adset_id).campaign_id }) }); }
    if (path === 'act_111/customaudiences') { const l = j(p.lookalike_spec); if (l && ('country' in l || 'location_spec' in l)) no('country is not allowed in lookalike_spec'); return reply({ id: create('audience', p) }); }
    const m = path.match(/^(\d+)(?:\/(copies))?$/), o = m && O.get(m[1]); if (!o) no('Object does not exist', 100);
    if (m![2]) { const id = create(o.kind, { ...o, id: undefined, status: p.status_option, name: `${o.name}${j(p.rename_options)?.rename_suffix ?? ''}`, ...(p.campaign_id ? { campaign_id: p.campaign_id } : {}), ...(p.adset_id ? { adset_id: p.adset_id } : {}) }); O.get(id).id = id; O.get(id).effective_status = p.status_option; return reply({ [`copied_${o.kind}_id`]: id }); }
    for (const [k, v] of Object.entries(p)) if (k !== 'appsecret_proof') o[k] = ['targeting', 'creative'].includes(k) ? j(v) : v; if (p.status) o.effective_status = p.status;
    return reply({ success: true });
  } catch (e) { if (e instanceof Refuse) return reply({ error: e.body }, 400); console.error('fake meta', e); reply({ error: { message: 'fake crashed', code: 1 } }, 500); }
});

type Block = { type: 'text'; text: string } | { type: 'tool_use'; id: string; name: string; input: any } | { type: 'thinking'; thinking: string; signature: string };
export type Turn = { content: Block[]; stop?: string } | { status: number; error: string };
export const claudeState = { requests: [] as any[], reply: (_req: any): Turn => ({ content: [{ type: 'text', text: 'ok' }] }) };
export const json = (o: unknown): Turn => ({ content: [{ type: 'text', text: JSON.stringify(o) }] });
export const startClaude = () => listen(async (req, res) => {
  const b = JSON.parse((await read(req)).toString()), refuse = (message: string, status = 400) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message } })); };
  claudeState.requests.push(b);
  if (req.headers['x-api-key'] !== 'test-claude-key' && req.headers.authorization !== 'Bearer test-claude-key') return refuse('invalid x-api-key', 401);
  if ('temperature' in b || 'top_p' in b || b.thinking?.type === 'disabled' || ['any', 'tool'].includes(b.tool_choice?.type)) return refuse('Unsupported parameter for this model');
  for (const [i, m] of b.messages.entries()) if (m.role === 'assistant' && Array.isArray(m.content)) for (const u of m.content.filter((x: any) => x.type === 'tool_use')) if (!b.messages[i + 1]?.content?.some?.((r: any) => r.type === 'tool_result' && r.tool_use_id === u.id)) return refuse(`tool_use ${u.id} has no tool_result`);
  if (b.messages.at(-1).role === 'assistant') return refuse('Prefill is not supported');
  const t = claudeState.reply(b); if ('status' in t) return refuse(t.error, t.status);
  res.writeHead(200, { 'Content-Type': 'text/event-stream' }); const ev = (type: string, d: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`);
  const stop = t.stop ?? (t.content.some((c) => c.type === 'tool_use') ? 'tool_use' : 'end_turn');
  ev('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: b.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } } });
  t.content.forEach((c, index) => {
    if (c.type === 'text') { ev('content_block_start', { index, content_block: { type: 'text', text: '' } }); for (let i = 0; i < c.text.length; i += 400) ev('content_block_delta', { index, delta: { type: 'text_delta', text: c.text.slice(i, i + 400) } }); }
    else if (c.type === 'thinking') { ev('content_block_start', { index, content_block: { type: 'thinking', thinking: '', signature: '' } }); ev('content_block_delta', { index, delta: { type: 'signature_delta', signature: c.signature } }); }
    else { ev('content_block_start', { index, content_block: { type: 'tool_use', id: c.id, name: c.name, input: {} } }); ev('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(c.input) } }); }
    ev('content_block_stop', { index });
  });
  ev('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 20 } }); ev('message_stop', {}); res.end();
});

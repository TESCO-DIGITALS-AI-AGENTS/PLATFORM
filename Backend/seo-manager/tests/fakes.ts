import http from 'node:http';
import type { AddressInfo } from 'node:net';
export const calls: { path: string; body: string; auth: string }[] = [];
const listen = async (h: http.RequestListener) => { const s = http.createServer(h); await new Promise<void>((r) => s.listen(0, '127.0.0.1', r)); return { url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, close: () => { s.closeAllConnections(); s.close(); } }; };
const html = (head: string, body: string) => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width">${head}</head><body>${body}</body></html>`, words = (n: number) => 'steel buildings for every factory '.repeat(n / 5);
/** What has changed on the site since it was first read. */
export type Later = { down?: boolean; changed?: boolean; hiccup?: number };
/** A small site with known faults. */
export const startSite = (backTo = '', later: Later = {}) => listen((q, s) => {
  if (later.down || (later.hiccup && later.hiccup-- > 0)) return void s.writeHead(503, { 'content-type': 'text/html' }).end('busy');
  if (later.changed && q.url === '/about') return void s.writeHead(200, { 'content-type': 'text/html' }).end(html('<title>About our company</title><meta name="description" content="Who we are, where we work and how our team builds steel structures.">', '<h1>Us</h1><p>Short.</p><a href="/gone-too">New</a><a href="/">Home</a>'));
  const p = new URL(q.url!, 'http://x').pathname, send = (c: number, b: string, t = 'text/html', h = {}) => s.writeHead(c, { 'content-type': t, ...h }).end(b), base = `http://${q.headers.host}`;
  if (p === '/robots.txt') return send(200, `User-agent: *\nDisallow: /private\nAllow: /private/open\nSitemap: ${base}/map.xml`, 'text/plain');
  if (p === '/map.xml') return send(200, `<urlset><url><loc>${base}/</loc></url><url><loc>${base}/orphan</loc></url></urlset>`, 'application/xml');
  if (p === '/') return send(200, html('<title>Steel buildings by Example Structures</title><meta name="description" content="We design and build steel buildings for factories and warehouses across the country.">', `<h1>Steel buildings</h1><p>${words(300)}</p><p>Example Structures, call +91 98400 12345</p><a href="/about">About</a><a href="/missing">Gone</a><a href="/private/x">Private</a><a href="/old">Old</a><img src="a.jpg"><script type="application/ld+json">{"@type":"LocalBusiness","name":"Example Structures"}</script>`));
  if (p === '/about') return send(200, html('<title>About</title>', '<h2>Us</h2><p>Short.</p><a href="/">Home</a>'));
  if (p === '/orphan') return send(200, html('<title>A page that only the sitemap knows</title><meta name="robots" content="noindex">', `<h1>Orphan</h1>${words(250)}`));
  if (p === '/old') return send(301, '', 'text/plain', { location: '/about' });
  if (p === '/loop') return send(302, '', 'text/plain', { location: '/loop' });
  if (p === '/linking') return send(200, html('<title>Blog</title>', `<a href="${backTo}/about" rel="nofollow">Example Structures</a>`));
  send(404, html('<title>Not found</title>', ''));
});
export const startGoogle = () => listen((q, s) => {
  let body = ''; q.on('data', (d) => (body += d)); q.on('end', () => {
    const u = new URL(q.url!, 'http://x'), p = u.pathname; calls.push({ path: q.url!, body, auth: q.headers.authorization ?? '' }); const send = (j: unknown, c = 200) => s.writeHead(c, { 'content-type': 'application/json' }).end(JSON.stringify(j));
    if (p === '/token/token') { const f = new URLSearchParams(body); return f.get('client_secret') !== 'gsecret' ? send({ error: 'invalid_client' }, 401) : send({ access_token: 'at', expires_in: 3600, ...(f.get('grant_type') === 'authorization_code' ? { refresh_token: 'super-secret-refresh', scope: 'https://www.googleapis.com/auth/webmasters.readonly https://www.googleapis.com/auth/analytics.readonly' } : {}) }); }
    if (p === '/token/revoke') return send({});
    if (p === '/speed') return send({ lighthouseResult: { lighthouseVersion: '13.0.0', categories: { performance: { score: 0.42 }, seo: { score: 0.9 }, accessibility: { score: 0.8 }, 'best-practices': { score: 1 } }, audits: { 'largest-contentful-paint': { displayValue: '5.1 s', score: 0.2, scoreDisplayMode: 'numeric' }, 'image-delivery-insight': { title: 'Improve image delivery', description: 'Use [WebP](https://x.y).', score: 0, details: {}, metricSavings: { LCP: 900 }, scoreDisplayMode: 'metricSavings' } } } });
    if (q.headers.authorization !== 'Bearer at' && !p.startsWith('/dfs') && !p.startsWith('/places')) return send({ error: { message: 'no' } }, 401);
    if (p === '/search/sites') return send({ siteEntry: [{ siteUrl: 'http://127.0.0.1/', permissionLevel: 'siteOwner' }, { siteUrl: 'https://not-mine.example/', permissionLevel: 'siteUnverifiedUser' }] });
    if (p === '/admin/accountSummaries') return send({ accountSummaries: [{ displayName: 'Tesco', propertySummaries: [{ property: 'properties/99', displayName: 'Site' }] }] });
    if (p.endsWith('/searchAnalytics/query')) { const b = JSON.parse(body), d = (b.dimensions ?? []).join(), r = (keys: string[], clicks: number, impressions: number, position: number) => ({ keys, clicks, impressions, ctr: clicks / impressions, position }); return send({ rows: d === '' ? [r([], 50, 2000, 9.5)] : d === 'date' ? [r([b.startDate], 20, 900, 9), r([b.endDate], 30, 1100, 10)] : d === 'date,query' ? [r([b.endDate, 'steel building'], 5, 300, 7.4)] : d === 'query' ? [r(['steel building'], 30, 800, 7.4), r(['example structures'], 1, 200, 1.2)] : [r([`http://127.0.0.1/`], 50, 2000, 9.5)] }); }
    if (p === '/data/properties/99:runReport') { const b = JSON.parse(body), v = ['40', '30', '0.5', '3'].map((value) => ({ value })), d = b.dimensions[0]?.name; return send({ rows: [{ dimensionValues: d ? [{ value: d === 'date' ? '20261201' : 'Organic Search' }] : [], metricValues: v }] }); }
    send({ error: { message: `unexpected ${p}` } }, 404);
  });
});
/** Answers any structured request with the smallest value its schema allows. */
export const startClaude = () => listen((q, s) => {
  let body = ''; q.on('data', (d) => (body += d)); q.on('end', () => {
    const b = JSON.parse(body); calls.push({ path: 'claude', body, auth: '' }); const root = b.output_config?.format?.schema;
    const make = (x: any): any => { if (x?.$ref) return make(x.$ref.split('/').slice(1).reduce((o: any, k: string) => o[k], root)); if (x?.enum) return x.enum[0]; if (x?.type === 'array') return [make(x.items)]; if (x?.type === 'object') return Object.fromEntries(Object.entries(x.properties ?? {}).map(([k, v]) => [k, make(v)])); if (x?.type === 'number' || x?.type === 'integer') return 1; return 'Text by the stand-in'; };
    const ev = (type: string, d: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`, text = root ? JSON.stringify(make(root)) : 'A fact.';
    s.writeHead(200, { 'content-type': 'text/event-stream' }).end(ev('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: b.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } }) + ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }) + ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text } }) + ev('content_block_stop', { index: 0 }) + ev('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } }) + ev('message_stop', {}));
  });
});

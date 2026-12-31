import dns from 'node:dns/promises';
import net from 'node:net';
import * as cheerio from 'cheerio';
import { config } from '../config';
import { bad, HttpError } from '../lib/http';

export const AGENT = 'TescoSEOManager/1.0 (site audit)';
const blocked = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) blocked.addSubnet(a, n, 'ipv4');
for (const [a, n] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) blocked.addSubnet(a, n, 'ipv6');
const isPrivate = (ip: string) => { const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1]; return v4 ? blocked.check(v4, 'ipv4') : blocked.check(ip, net.isIPv6(ip) ? 'ipv6' : 'ipv4'); };
/** Only public web pages. This keeps a link on a crawled site from reaching this computer or the local network. */
export async function publicUrl(raw: string | URL): Promise<URL> {
  let u: URL; try { u = new URL(raw); } catch { throw bad('That is not a valid web address.'); }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) throw bad('Only http and https addresses can be read.');
  if (config.testing) return u;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const ips = net.isIP(host) ? [host] : await dns.lookup(host, { all: true }).then((l) => l.map((x) => x.address), () => { throw new HttpError(422, `${host} could not be found. Check the address.`, 'DNS'); });
  if (ips.some(isPrivate)) throw bad('That address is on a private network.');
  return u;
}
export type Got = { url: string; finalUrl: string; status: number; headers: Headers; body: string; type: string; ms: number; bytes: number; hops: string[] };
const MAX = 3_000_000;
export async function get(raw: string | URL, o: { method?: 'GET' | 'HEAD'; timeout?: number } = {}): Promise<Got> {
  let u = await publicUrl(raw); const start = String(u), hops: string[] = [], began = performance.now(), signal = AbortSignal.timeout(o.timeout ?? 15_000);
  for (let i = 0; ; i++) {
    let r: Response;
    try { r = await fetch(u, { method: o.method ?? 'GET', redirect: 'manual', signal, headers: { 'User-Agent': AGENT, Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' } }); }
    catch (e) { throw new HttpError(422, signal.aborted ? `${u.host} took too long to answer.` : `${u.host} could not be reached (${(e as any).cause?.code ?? 'connection failed'}).`, 'UNREACHABLE'); }
    const to = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null;
    if (to) { await r.body?.cancel(); if (i >= 6) throw new HttpError(422, `${start} redirects too many times.`, 'REDIRECTS'); hops.push(String(u)); u = await publicUrl(new URL(to, u)); continue; }
    const type = r.headers.get('content-type') ?? '', ms = Math.round(performance.now() - began), parts: Uint8Array[] = []; let bytes = 0;
    if (o.method !== 'HEAD' && r.body && /html|xml|text/.test(type || 'text')) { try { for await (const c of r.body as any) { parts.push(c); bytes += c.length; if (bytes > MAX) break; } } catch { throw new HttpError(422, `${u.host} stopped answering.`, 'UNREACHABLE'); } } else await r.body?.cancel();
    return { url: start, finalUrl: String(u), status: r.status, headers: r.headers, body: Buffer.concat(parts).toString('utf8'), type, ms, bytes, hops };
  }
}
export const clean = (u: string | URL) => { const x = new URL(u); x.hash = ''; for (const k of [...x.searchParams.keys()]) if (/^(utm_|fbclid|gclid)/.test(k)) x.searchParams.delete(k); return String(x); };
const bare = (h: string) => h.replace(/^www\./, '');
export const sameSite = (a: string | URL, b: string | URL) => bare(new URL(a).hostname) === bare(new URL(b).hostname);

export type PageData = {
  url: string; status: number; ms: number; bytes: number; redirectedFrom: string | null; title: string; description: string; h1: string[]; headings: { level: number; text: string }[]; canonical: string | null; noindex: boolean; lang: string; viewport: boolean; og: boolean; twitter: boolean;
  schema: string[]; badSchema: number; words: number; images: number; noAlt: number; internal: string[]; external: string[]; mixed: number; hreflang: number; text: string;
};
export function read(g: Got): PageData {
  const $ = cheerio.load(g.body), at = g.finalUrl, attr = (s: string, a: string) => $(s).first().attr(a)?.trim() ?? '', base = attr('base[href]', 'href');
  const abs = (h?: string) => { try { return h ? new URL(h, base ? new URL(base, at) : at) : null; } catch { return null; } };
  const internal = new Set<string>(), external = new Set<string>(), schema: string[] = []; let badSchema = 0;
  $('a[href]').each((_, e) => { const u = abs($(e).attr('href')); if (u && /^https?:$/.test(u.protocol)) (sameSite(u, at) ? internal : external).add(clean(u)); });
  $('script[type="application/ld+json"]').each((_, e) => { try { const walk = (x: any): void => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === 'object') { if (x['@type']) schema.push(...[x['@type']].flat().map(String)); walk(x['@graph']); } }; walk(JSON.parse($(e).text())); } catch { badSchema++; } });
  const headings = $('h1,h2,h3').toArray().map((e) => ({ level: +e.tagName[1], text: $(e).text().replace(/\s+/g, ' ').trim().slice(0, 200) })), imgs = $('img').toArray();
  const mixed = at.startsWith('https:') ? $('img[src^="http:"],script[src^="http:"],link[rel="stylesheet"][href^="http:"],iframe[src^="http:"]').length : 0;
  const robots = `${$('meta[name="robots" i],meta[name="googlebot" i]').toArray().map((e) => $(e).attr('content')).join(',')},${g.headers.get('x-robots-tag') ?? ''}`, canon = abs(attr('link[rel="canonical"]', 'href') || undefined);
  const facts = { title: $('head title').first().text().replace(/\s+/g, ' ').trim(), description: attr('meta[name="description" i]', 'content'), lang: attr('html', 'lang'), viewport: $('meta[name="viewport" i]').length > 0, og: $('meta[property="og:title"]').length > 0, twitter: $('meta[name="twitter:card"]').length > 0, hreflang: $('link[rel="alternate"][hreflang]').length };
  $('script,style,noscript,template,svg').remove(); $('p,div,li,h1,h2,h3,h4,td,br,section,article').append(' ');
  const text = $('body').text().replace(/\s+/g, ' ').trim();
  return { url: clean(at), status: g.status, ms: g.ms, bytes: g.bytes, redirectedFrom: g.hops[0] ?? null, ...facts, h1: headings.filter((h) => h.level === 1).map((h) => h.text), headings, canonical: canon ? String(canon) : null, noindex: /noindex|\bnone\b/i.test(robots), schema: [...new Set(schema)], badSchema, words: text ? text.split(' ').length : 0, images: imgs.length, noAlt: imgs.filter((e) => e.attribs.alt === undefined).length, internal: [...internal], external: [...external], mixed, text };
}
export async function readPage(url: string) {
  const g = await get(url); if (g.status >= 400) throw new HttpError(422, `${g.finalUrl} answered with error ${g.status}.`);
  if (!/html/.test(g.type)) throw new HttpError(422, 'That address is not a web page.'); return read(g);
}

type Rule = { allow: boolean; re: RegExp; len: number };
/** The longest matching rule wins, and Allow wins a tie, as in RFC 9309. */
export function robotsRules(text: string, agent = 'tescoseomanager') {
  const groups: { agents: string[]; rules: Rule[] }[] = [], sitemaps: string[] = []; let open = false;
  for (const raw of text.split(/\r?\n/)) {
    const m = /^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i.exec(raw.replace(/#.*/, '')); if (!m) continue; const k = m[1].toLowerCase(), v = m[2];
    if (k === 'sitemap') sitemaps.push(v);
    else if (k === 'user-agent') { if (!open) groups.push({ agents: [], rules: [] }); groups.at(-1)!.agents.push(v.toLowerCase()); open = true; }
    else if (k === 'allow' || k === 'disallow') { open = false; if (v && groups.length) groups.at(-1)!.rules.push({ allow: k === 'allow', len: v.length, re: new RegExp(`^${v.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*').replace(/\$(?!$)/g, '\\$')}`) }); }
  }
  const pick = (name: string) => groups.filter((g) => g.agents.includes(name)).flatMap((g) => g.rules), rulesFor = (n: string) => (groups.some((g) => g.agents.includes(n)) ? pick(n) : pick('*'));
  const allowed = (path: string, name = agent) => { const hit = rulesFor(name).filter((r) => r.re.test(path)).sort((a, b) => b.len - a.len || Number(b.allow) - Number(a.allow))[0]; return hit ? hit.allow : true; };
  return { allowed, sitemaps };
}
export async function sitemapUrls(starts: string[], max = 2000) {
  const seen = new Set<string>(), urls = new Set<string>(), queue = [...starts]; let found = false;
  while (queue.length && seen.size < 12 && urls.size < max) {
    const at = queue.shift()!; if (seen.has(at)) continue; seen.add(at);
    try { const g = await get(at); if (g.status !== 200 || !/<(urlset|sitemapindex)/i.test(g.body)) continue; found = true; const $ = cheerio.load(g.body, { xml: true }); $('sitemap > loc').each((_, e) => { queue.push($(e).text().trim()); }); $('url > loc').each((_, e) => { if (urls.size < max) urls.add($(e).text().trim()); }); } catch { /* a missing sitemap is reported by the audit */ }
  }
  return { found, urls: [...urls] };
}
/** Runs a job over a list with a few at a time, so one site never gets a burst of requests. */
export async function each<T>(list: T[], n: number, job: (x: T) => Promise<void>) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) await job(list[i++]); })); }
export type Crawl = { pages: PageData[]; failed: { url: string; status: number; reason: string; from: string }[]; robots: { found: boolean; blocksAll: boolean }; sitemap: { found: boolean; count: number; missing: number }; blocked: number; https: boolean; home: Got };
export async function crawl(start: string, limit: number, onProgress: (done: number, queued: number) => void = () => {}): Promise<Crawl> {
  const home = await get(start); if (home.status >= 400) throw new HttpError(422, `The home page answered with error ${home.status}, so the site cannot be checked.`);
  if (!sameSite(home.finalUrl, start)) throw new HttpError(422, `${start} sends visitors to ${new URL(home.finalUrl).host}. Add that address as the site instead.`);
  const origin = new URL(home.finalUrl).origin, rob = await get(`${origin}/robots.txt`).catch(() => null), hasRobots = rob?.status === 200 && !/<html/i.test(rob.body), rules = robotsRules(hasRobots ? rob!.body : '');
  const map = await sitemapUrls(rules.sitemaps.length ? rules.sitemaps : [`${origin}/sitemap.xml`]);
  const seen = new Set<string>(), from = new Map<string, string>(), queue: string[] = [], pages = new Map<string, PageData>(), failed: Crawl['failed'] = []; let skipped = 0;
  const add = (raw: string, by: string) => { let u: string; try { u = clean(raw); } catch { return; } if (seen.has(u) || !sameSite(u, origin) || /\.(jpe?g|png|gif|webp|avif|svg|pdf|zip|mp4|mp3|css|js|ico|docx?|xlsx?)$/i.test(new URL(u).pathname)) return; seen.add(u); from.set(u, by); if (!rules.allowed(new URL(u).pathname + new URL(u).search)) { skipped++; return; } queue.push(u); };
  const visit = async (u: string) => {
    // Links are added by the caller in a fixed order, so that two audits of an unchanged site read the same pages.
    let links: [string, string][] = [];
    try { const g = u === clean(home.finalUrl) ? home : await get(u); if (g.status >= 400) failed.push({ url: u, status: g.status, reason: `Error ${g.status}`, from: from.get(u)! }); else if (/html/.test(g.type) && sameSite(g.finalUrl, origin)) { const p = read(g); if (!pages.has(p.url)) { pages.set(p.url, p); seen.add(p.url); links = p.internal.map((l) => [l, p.url]); } } }
    catch (e) { failed.push({ url: u, status: 0, reason: (e as Error).message, from: from.get(u)! }); }
    onProgress(pages.size + failed.length, queue.length); return links;
  };
  // Follows links first. Pages that only the sitemap knows come after.
  add(home.finalUrl, 'home'); let mapped = false;
  while (pages.size + failed.length < limit) {
    if (!queue.length) { if (mapped) break; mapped = true; for (const u of map.urls) add(u, 'sitemap'); continue; }
    for (const links of await Promise.all(queue.splice(0, Math.min(4, limit - pages.size - failed.length)).map(visit))) for (const [l, by] of links) add(l, by);
  }
  // A page that timed out or had a server error gets a second chance, one at a time, before it is called broken.
  const shaky = failed.filter((f) => !f.status || f.status === 429 || f.status >= 500).slice(0, 12); for (const f of shaky) { failed.splice(failed.indexOf(f), 1); await visit(f.url); }
  const linked = new Set([...pages.values()].flatMap((p) => p.internal));
  return { pages: [...pages.values()], failed, robots: { found: hasRobots, blocksAll: !rules.allowed('/', 'googlebot') }, sitemap: { found: map.found, count: map.urls.length, missing: map.found ? [...pages.keys()].filter((u) => !map.urls.includes(u) && linked.has(u)).length : 0 }, blocked: skipped, https: origin.startsWith('https:'), home };
}

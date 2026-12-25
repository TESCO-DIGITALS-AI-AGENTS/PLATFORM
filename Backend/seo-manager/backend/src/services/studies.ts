import * as cheerio from 'cheerio';
import { compare, localPlan, recommend, reviewContent } from '../ai/generate';
import { aiReady } from '../ai/claude';
import { Audit, Backlink, Keyword, log, Rank, Saved, Speed, Task, type SiteDoc } from '../db';
import { openings, query, range, searchPerformance } from '../google/data';
import { bad, HttpError } from '../lib/http';
import { crawl, each, get, readPage, sameSite, type PageData } from './crawler';
import { marketReady, places, serp } from './market';

const norm = (s: string) => s.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim();
const times = (text: string, phrase: string) => (phrase ? ` ${text} `.split(` ${phrase} `).length - 1 : 0);
/** Counted on the page. The share is shown for information; there is no ideal density. */
export function keywordUse(p: PageData, keyword: string) {
  const k = norm(keyword), body = norm(p.text), words = body.split(' ').filter(Boolean), has = (s: string) => times(norm(s), k) > 0, count = times(body, k);
  return { keyword, words: words.length, count, share: words.length ? (count * k.split(' ').length * 100) / words.length : 0, inTitle: has(p.title), inDescription: has(p.description), inH1: p.h1.some(has), inHeadings: p.headings.filter((h) => h.level > 1 && has(h.text)).length, inOpening: times(words.slice(0, 120).join(' '), k) > 0, inUrl: norm(decodeURI(new URL(p.url).pathname)).includes(k) };
}
const short = (p: PageData) => ({ url: p.url, title: p.title, description: p.description, h1: p.h1, headings: p.headings.slice(0, 30), words: p.words, schema: p.schema, images: p.images, noAlt: p.noAlt, ms: p.ms });
export async function onPage(site: SiteDoc, o: { url?: string; text?: string; keyword: string; ai: boolean }) {
  let p: PageData | null = null, text = o.text ?? '', use = null, facts: object = {};
  if (o.url) { p = await readPage(o.url); text = p.text; use = keywordUse(p, o.keyword); facts = { ...short(p), canonical: p.canonical, noindex: p.noindex, use }; }
  else { if (text.length < 100) throw bad('Paste at least a few sentences.'); const t = norm(text), k = norm(o.keyword), n = t.split(' ').length, c = times(t, k); facts = { words: n, count: c }; }
  const review = o.ai ? await reviewContent(site, o.keyword, facts, text) : null;
  return Saved.create({ user: site.user, site: site._id, kind: 'content', title: `${o.keyword}: ${o.url ?? 'pasted text'}`, input: { url: o.url, keyword: o.keyword }, output: { facts, page: p && short(p), use, review } });
}
const digest = (pages: PageData[]) => ({ pages: pages.length, words: Math.round(pages.reduce((s, p) => s + p.words, 0) / Math.max(1, pages.length)), schema: [...new Set(pages.flatMap((p) => p.schema))], withDescription: pages.filter((p) => p.description).length, ms: Math.round(pages.reduce((s, p) => s + p.ms, 0) / Math.max(1, pages.length)), list: pages.map(short) });
export async function competitor(site: SiteDoc, url: string, ai: boolean) {
  if (sameSite(url, site.url)) throw bad('That is your own site. Enter a competitor.');
  const [a, b] = await Promise.all([crawl(site.url, 12), crawl(url, 12)]), mine = digest(a.pages), theirs = digest(b.pages), review = ai ? await compare(site, mine, theirs) : null, host = new URL(url).hostname;
  await log(site.user, 'user', 'competitor', `Compared with ${host}`, { site: site._id });
  return Saved.create({ user: site.user, site: site._id, kind: 'competitor', title: host, input: { url }, output: { mine, theirs, review, sitemap: { mine: a.sitemap.count, theirs: b.sitemap.count } } });
}
const digits = (s?: string | null) => (s ?? '').replace(/\D/g, '').slice(-10);
/** Checks name, address and phone on the site itself, and reads Google's listing when a key is set. */
export async function local(site: SiteDoc, ai: boolean) {
  const b = site.business; if (!b?.name || !b.phone) throw bad('Fill in the business name and phone first.');
  const c = await crawl(site.url, 10), phone = digits(b.phone), rows = c.pages.map((p) => ({ url: p.url, name: norm(p.text).includes(norm(b.name!)), phone: phone.length >= 8 && p.text.replace(/\D/g, '').includes(phone), address: Boolean(b.address) && norm(b.address!).split(' ').filter((w) => w.length > 3).slice(0, 6).every((w) => norm(p.text).includes(w)) }));
  const schema = [...new Set(c.pages.flatMap((p) => p.schema))].filter((s) => /Business|Organization|Store|Restaurant|Contractor|Service|Agency|Dentist|Hotel/i.test(s));
  let listing: { found: boolean; reason?: string; place?: any; phoneMatches?: boolean; siteMatches?: boolean; others?: any[] };
  try {
    const l = await places(`${b.name} ${b.area ?? ''}`.trim(), site.country), own = l.find((p) => digits(p.phone) === phone || (p.website && sameSite(p.website, site.url)));
    const others = b.category ? (await places(`${b.category} in ${b.area || site.country}`, site.country)).filter((p) => p.id !== own?.id) : [];
    listing = own ? { found: true, place: own, phoneMatches: digits(own.phone) === phone, siteMatches: Boolean(own.website && sameSite(own.website, site.url)), others } : { found: false, reason: 'No listing with this phone number or website came up.', others };
  } catch (e) { if (!(e instanceof HttpError)) throw e; listing = { found: false, reason: e.message }; }
  const facts = { business: b, pages: rows, schema, listing }; const plan = ai ? await localPlan(site, facts) : null;
  return Saved.create({ user: site.user, site: site._id, kind: 'local', title: b.name, input: {}, output: { ...facts, plan } });
}
/** Opens each page that should link here and reports what is really on it. */
export async function checkBacklinks(site: SiteDoc, ids?: string[]) {
  const list = await Backlink.find({ site: site._id, ...(ids ? { _id: { $in: ids } } : {}) }).sort({ checkedAt: 1 }).limit(200); let live = 0;
  await each(list, 5, async (b) => {
    const set: Record<string, unknown> = { checkedAt: new Date(), status: 'lost', anchor: '', rel: '', target: '' };
    try {
      const g = await get(b.url!, { timeout: 12_000 }); set.http = g.status;
      if (g.status >= 400) set.status = g.status === 404 || g.status === 410 ? 'lost' : 'unreadable';
      else { const $ = cheerio.load(g.body), hit = $('a[href]').toArray().find((e) => { try { return sameSite(new URL($(e).attr('href')!, g.finalUrl), site.url); } catch { return false; } }); if (hit) { live++; Object.assign(set, { status: 'live', anchor: $(hit).text().replace(/\s+/g, ' ').trim().slice(0, 200) || ($(hit).find('img').attr('alt') ?? ''), rel: ($(hit).attr('rel') ?? '').toLowerCase(), target: new URL($(hit).attr('href')!, g.finalUrl).href }); } }
    } catch (e) { if (!(e instanceof HttpError)) throw e; set.status = 'unreadable'; set.http = 0; }
    await Backlink.updateOne({ _id: b._id }, set);
  });
  await log(site.user, 'user', 'backlinks', `Checked ${list.length} backlinks, ${live} are live`, { site: site._id }); return { checked: list.length, live };
}
/** Search Console first, because it is free and exact for this site. Live positions are only read when asked for, because each one costs money. */
export async function readRanks(site: SiteDoc, live = false, actor: 'user' | 'automation' = 'user') {
  const words = await Keyword.find({ site: site._id }), out = { gsc: 0, serp: 0, note: '' }; if (!words.length) return out;
  if (site.gsc) {
    const r = range(28), rows = await query(site, { startDate: r.since, endDate: r.until, dimensions: ['date', 'query'], rowLimit: 25_000 }), by = new Map(words.map((w) => [w.phrase!, w._id]));
    const ops = rows.flatMap((x) => { const id = by.get(x.keys[1].toLowerCase()); return id ? [{ updateOne: { filter: { keyword: id, source: 'gsc', date: x.keys[0] }, update: { $set: { site: site._id, position: x.position, clicks: x.clicks, impressions: x.impressions } }, upsert: true } }] : []; });
    if (ops.length) await Rank.bulkWrite(ops as any); out.gsc = new Set(ops.map((o) => String(o.updateOne.filter.keyword))).size;
  } else out.note = 'Choose a Search Console property in Settings to read positions for free.';
  if (live && marketReady()) await each(words, 3, async (w) => { const hit = (await serp(site, w.phrase!)).find((x) => sameSite(x.url, site.url)); await Rank.updateOne({ keyword: w._id, source: 'serp', date: new Date().toISOString().slice(0, 10) }, { site: site._id, position: hit?.position ?? null, url: hit?.url ?? '' }, { upsert: true }); out.serp++; });
  await log(site.user, actor, 'rankings', `Read positions of ${out.gsc} keywords from Search Console${out.serp ? ` and ${out.serp} live` : ''}`, { site: site._id }); return out;
}
export async function rankTable(site: SiteDoc) {
  const [words, ranks] = await Promise.all([Keyword.find({ site: site._id }).sort({ phrase: 1 }).lean(), Rank.find({ site: site._id, date: { $gt: new Date(Date.now() - 100 * 864e5).toISOString().slice(0, 10) } }).sort({ date: 1 }).lean()]);
  return words.map((w) => { const mine = ranks.filter((r) => String(r.keyword) === String(w._id)), g = mine.filter((r) => r.source === 'gsc'), s = mine.filter((r) => r.source === 'serp'); return { _id: w._id, phrase: w.phrase, page: w.page, gsc: g.at(-1) ?? null, history: g.map((r) => ({ date: r.date, position: r.position })), serp: s.at(-1) ?? null, serpBefore: s.at(-2)?.position ?? null }; });
}
/** What is known about a site right now. Parts that are not connected are left out and named. */
export async function facts(site: SiteDoc) {
  const [audit, speed, tasks, links] = await Promise.all([Audit.findOne({ site: site._id, status: 'done' }).sort({ _id: -1 }).lean(), Speed.find({ site: site._id }).sort({ _id: -1 }).limit(4).lean(), Task.find({ site: site._id, status: 'open' }).lean(), Backlink.aggregate([{ $match: { site: site._id } }, { $group: { _id: '$status', n: { $sum: 1 } } }])]);
  let search = null, searchNote = ''; try { search = await searchPerformance(site, 28); } catch (e) { if (!(e instanceof HttpError)) throw e; searchNote = e.message; }
  return { audit, speed, tasks, links, search, searchNote, openings: search ? openings(search.queries) : null };
}
/** Rules first, so there are recommendations without AI too. Finished and dismissed tasks stay that way. */
export async function refreshTasks(site: SiteDoc, ai: boolean) {
  const f = await facts(site), list: { key: string; title: string; why: string; how: string; impact: string; effort: string; source: string; evidence: string }[] = [];
  for (const i of (f.audit?.issues ?? []) as any[]) if (i.level !== 'low') list.push({ key: `audit:${i.id}`, title: i.title, why: i.why, how: i.fix, impact: i.level, effort: i.count > 20 ? 'large' : i.count > 4 ? 'medium' : 'small', source: 'Site audit', evidence: `${i.count} ${i.count === 1 ? 'place' : 'places'} in the last audit` });
  for (const q of f.openings?.near.slice(0, 6) ?? []) list.push({ key: `near:${q.key}`, title: `Move "${q.key}" up from position ${q.position.toFixed(1)}`, why: 'Google already shows the site for this search. A few places higher usually brings far more clicks.', how: 'Improve the page that ranks: answer the search more fully, add it to the title and a heading, and link to the page from related pages.', impact: q.impressions > 500 ? 'high' : 'medium', effort: 'medium', source: 'Search Console', evidence: `${q.impressions} impressions and ${q.clicks} clicks in 28 days` });
  for (const q of f.openings?.lowClicks.slice(0, 4) ?? []) list.push({ key: `ctr:${q.key}`, title: `Get more clicks for "${q.key}"`, why: 'The result is near the top, but few people choose it.', how: 'Write a clearer title and description that match what the searcher wants.', impact: 'medium', effort: 'small', source: 'Search Console', evidence: `Position ${q.position.toFixed(1)}, ${q.ctr.toFixed(1)}% click-through rate` });
  const s = f.speed.find((x) => x.strategy === 'mobile')?.result as any; if (s?.scores?.performance < 50) list.push({ key: 'speed:mobile', title: 'Make the site faster on phones', why: 'Slow pages lose visitors, and page experience is part of ranking.', how: (s.fixes as any[]).slice(0, 3).map((x) => x.title).join('. '), impact: 'high', effort: 'medium', source: 'PageSpeed Insights', evidence: `Mobile performance score ${s.scores.performance}` });
  if (ai) {
    if (!aiReady()) throw new HttpError(503, 'The Claude API key is not set.', 'AI_NOT_READY'); if (!f.audit && !f.search) throw bad('Run a site audit or connect Search Console first, so that there is something to base advice on.');
    const p = await recommend(site, { audit: f.audit && { score: f.audit.score, summary: f.audit.summary, issues: (f.audit.issues as any[]).map(({ pages, ...i }) => ({ ...i, examples: pages.slice(0, 4) })) }, search: f.search && { totals: f.search.totals, before: f.search.before, queries: f.search.queries.slice(0, 60), pages: f.search.pages.slice(0, 30) }, speed: s && { scores: s.scores, fixes: s.fixes }, open: f.tasks.map((t) => t.title) });
    for (const t of p.tasks) list.push({ key: `ai:${norm(t.title).slice(0, 80)}`, ...t, source: 'Claude' });
  }
  const now = list.map((t) => t.key); await Task.deleteMany({ site: site._id, status: 'open', source: { $ne: 'Claude' }, key: { $nin: now } });
  if (list.length) await Task.bulkWrite(list.map((t) => ({ updateOne: { filter: { site: site._id, key: t.key }, update: { $set: t, $setOnInsert: { user: site.user, status: 'open' } }, upsert: true } })) as any);
  return { found: list.length, searchNote: f.searchNote };
}

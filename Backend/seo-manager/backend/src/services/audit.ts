import { Audit, log, type SiteDoc } from '../db';
import { HttpError } from '../lib/http';
import { crawl, each, get, type Crawl, type PageData } from './crawler';

export type Issue = { id: string; area: 'Technical' | 'On-page' | 'Content'; level: 'high' | 'medium' | 'low'; title: string; why: string; fix: string; count: number; pages: { url: string; note?: string }[] };
const WEIGHT = { high: 14, medium: 7, low: 3 };
/** Fixed rules over what was measured. No AI is involved, so the same site always gives the same result. */
export function judge(c: Crawl, dead: { url: string; status: number; from: string }[] = []) {
  const issues: Issue[] = [], ok = c.pages.filter((p) => p.status < 400), idx = ok.filter((p) => !p.noindex), n = Math.max(1, ok.length); let lost = 0;
  const add = (id: string, area: Issue['area'], level: Issue['level'], title: string, why: string, fix: string, pages: { url: string; note?: string }[], share = pages.length / n) => { if (!pages.length) return; lost += WEIGHT[level] * Math.min(1, 0.35 + share); issues.push({ id, area, level, title, why, fix, count: pages.length, pages: pages.slice(0, 200) }); };
  const where = (f: (p: PageData) => boolean, note?: (p: PageData) => string, l = idx) => l.filter(f).map((p) => ({ url: p.url, ...(note ? { note: note(p) } : {}) })), home = [{ url: c.home.finalUrl }];
  const twice = (key: (p: PageData) => string) => { const m = new Map<string, PageData[]>(); for (const p of idx) { const k = key(p); if (k && (!p.canonical || p.canonical.replace(/\/$/, '') === p.url.replace(/\/$/, ''))) m.set(k, [...(m.get(k) ?? []), p]); } return [...m].filter(([, l]) => l.length > 1).flatMap(([k, l]) => l.map((p) => ({ url: p.url, note: k.slice(0, 140) }))); };
  if (!c.https) add('https', 'Technical', 'high', 'The site does not use HTTPS', 'Browsers mark it as not secure, and HTTPS is a Google ranking signal.', 'Install an SSL certificate and redirect every http address to https.', home, 1);
  if (c.robots.blocksAll) add('robots-block', 'Technical', 'high', 'robots.txt blocks Google from the site', 'Google cannot read the pages.', 'Remove the "Disallow: /" rule that applies to Googlebot.', home, 1);
  if (!c.robots.found) add('robots', 'Technical', 'low', 'There is no robots.txt file', 'Search engines use it to find the sitemap and to skip pages that do not matter.', 'Add /robots.txt with a Sitemap line.', home, 1);
  if (!c.sitemap.found) add('sitemap', 'Technical', 'medium', 'No XML sitemap was found', 'New and deep pages are found more slowly without one.', 'Create /sitemap.xml, name it in robots.txt and submit it in Search Console.', home, 1);
  add('broken', 'Technical', 'high', 'Pages on the site that do not open', 'Visitors reach an error, and the links to these pages are wasted.', 'Restore the page, or redirect it with a 301 and correct the links.', c.failed.map((f) => ({ url: f.url, note: `${f.reason}, linked from ${f.from}` })));
  add('dead-links', 'Technical', 'medium', 'Links to other sites that do not open', 'They lead visitors to an error page.', 'Update or remove each link.', dead.map((d) => ({ url: d.from, note: `${d.url} (${d.status || 'no answer'})` })));
  add('noindex', 'Technical', 'medium', 'Pages hidden from Google with noindex', 'These pages cannot appear in search. That is right only if you meant it.', 'Remove noindex from pages that should be found.', where((p) => p.noindex, undefined, ok));
  add('mixed', 'Technical', 'medium', 'Secure pages load insecure files', 'Browsers may block these files.', 'Load every image, script and style over https.', where((p) => p.mixed > 0, (p) => `${p.mixed} files`));
  add('slow', 'Technical', 'medium', 'The server answers slowly', 'Everything else on the page waits for this. Measured from this computer.', 'Use page caching, better hosting or a CDN.', where((p) => p.ms > 1500, (p) => `${(p.ms / 1000).toFixed(1)} seconds`));
  add('heavy', 'Technical', 'low', 'Very large HTML', 'Large pages load and render slowly.', 'Move inline data, styles and images out of the HTML.', where((p) => p.bytes > 500_000, (p) => `${Math.round(p.bytes / 1024)} KB`));
  add('viewport', 'Technical', 'high', 'Not set up for phones', 'Google ranks the mobile version of a page.', 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.', where((p) => !p.viewport));
  add('canonical', 'Technical', 'low', 'No canonical address', 'Google has to guess which version of a page to show.', 'Add a canonical link that points to the page itself.', where((p) => !p.canonical));
  add('lang', 'Technical', 'low', 'The language is not declared', 'Browsers and screen readers use it.', 'Add a lang attribute to the html tag, such as lang="en-IN".', where((p) => !p.lang));
  add('schema', 'Technical', 'low', 'No structured data', 'Structured data can earn richer search results.', 'Add JSON-LD that fits the page, such as Organization, LocalBusiness, Product or Article.', where((p) => !p.schema.length));
  add('bad-schema', 'Technical', 'medium', 'Structured data that cannot be read', 'Google ignores JSON-LD with syntax errors.', 'Correct it and check it with the Rich Results Test.', where((p) => p.badSchema > 0));
  if (c.sitemap.found) { const miss = c.sitemap.missing; if (miss > 0) add('sitemap-gaps', 'Technical', 'low', 'The sitemap leaves out pages', `${miss} linked pages are not in it.`, 'Generate the sitemap automatically so that it stays complete.', home, miss / n); }
  add('title', 'On-page', 'high', 'No page title', 'The title is the headline of the search result.', 'Write a unique title that names the topic of the page.', where((p) => !p.title));
  add('title-length', 'On-page', 'low', 'Titles that are very short or likely to be cut off', 'Search results show roughly 50 to 60 characters.', 'Put the main words first and keep the title under about 60 characters.', where((p) => !!p.title && (p.title.length > 65 || p.title.length < 15), (p) => `${p.title.length} characters: ${p.title.slice(0, 120)}`));
  add('title-same', 'On-page', 'medium', 'Several pages share a title', 'Google cannot tell which page to show.', 'Give each page its own title.', twice((p) => p.title));
  add('description', 'On-page', 'medium', 'No meta description', 'Google then picks a piece of text from the page.', 'Write one or two sentences that give a reason to click.', where((p) => !p.description));
  add('description-length', 'On-page', 'low', 'Meta descriptions that are very short or long', 'About 70 to 160 characters fit best.', 'Rewrite them to that length.', where((p) => !!p.description && (p.description.length > 170 || p.description.length < 50), (p) => `${p.description.length} characters`));
  add('description-same', 'On-page', 'low', 'Several pages share a description', 'The results look the same to searchers.', 'Write a description for each page.', twice((p) => p.description));
  add('h1', 'On-page', 'medium', 'No main heading (H1)', 'It tells readers and search engines what the page is about.', 'Add one clear H1.', where((p) => !p.h1.some(Boolean)));
  add('h1-many', 'On-page', 'low', 'More than one H1', 'Google accepts it, but one main heading is clearer.', 'Keep one H1 and turn the others into H2.', where((p) => p.h1.length > 1, (p) => `${p.h1.length} headings`));
  add('alt', 'On-page', 'medium', 'Images without alternative text', 'Image search and screen readers rely on it.', 'Describe each image. Use alt="" for decoration.', where((p) => p.noAlt > 0, (p) => `${p.noAlt} of ${p.images} images`));
  add('og', 'On-page', 'low', 'No preview for shared links', 'Shared links look plain on social media and in chats.', 'Add og:title, og:description and og:image.', where((p) => !p.og));
  add('thin', 'Content', 'medium', 'Very little text', 'Pages with little content rarely answer a search. Text added by JavaScript is not counted.', 'Add useful detail, or merge the page with a stronger one.', where((p) => p.words < 200, (p) => `${p.words} words`));
  const inbound = new Map<string, number>(); for (const p of ok) for (const l of p.internal) if (l !== p.url) inbound.set(l, (inbound.get(l) ?? 0) + 1);
  if (idx.length >= 5) add('weak-links', 'Content', 'low', 'Pages with one internal link or none', 'Google sees them as less important.', 'Link to them from related pages.', where((p) => p.url !== c.home.finalUrl && (inbound.get(p.url) ?? 0) < 2, (p) => `${inbound.get(p.url) ?? 0} links`));
  const order = { high: 0, medium: 1, low: 2 }; issues.sort((a, b) => order[a.level] - order[b.level] || b.count - a.count);
  return { score: Math.max(0, Math.round(100 - lost)), issues };
}
async function deadLinks(pages: PageData[]) {
  const from = new Map<string, string>(); for (const p of pages) for (const l of p.external) if (!from.has(l)) from.set(l, p.url);
  const dead: { url: string; status: number; from: string }[] = [];
  await each([...from].slice(0, 80), 6, async ([url, by]) => { try { let r = await get(url, { method: 'HEAD', timeout: 8000 }); if (r.status >= 400) r = await get(url, { timeout: 8000 }); if (r.status === 404 || r.status === 410) dead.push({ url, status: r.status, from: by }); } catch (e) { if ((e as HttpError).code === 'DNS') dead.push({ url, status: 0, from: by }); } });
  return { dead, checked: Math.min(80, from.size), total: from.size };
}
type Step = { done: number; queued: number; stage?: string };
/** Reads a site and judges it. Used for the person's own sites and for competitors alike. */
export async function inspect(url: string, limit: number, step: (s: Step) => void = () => {}) {
  const c = await crawl(url, limit, (done, queued) => step({ done, queued })); step({ done: c.pages.length, queued: 0, stage: 'links' }); const links = await deadLinks(c.pages);
  return { ...judge(c, links.dead), pages: c.pages, summary: { pages: c.pages.length, broken: c.failed.length, indexable: c.pages.filter((p) => !p.noindex).length, blocked: c.blocked, sitemap: c.sitemap, robots: c.robots, https: c.https, externalChecked: links.checked, externalTotal: links.total, avgMs: Math.round(c.pages.reduce((s, p) => s + p.ms, 0) / Math.max(1, c.pages.length)), limited: c.pages.length + c.failed.length >= limit } };
}
export type Inspected = Awaited<ReturnType<typeof inspect>>;
const running = new Set<string>();
export async function startAudit(site: SiteDoc, limit: number, actor: 'user' | 'automation' = 'user') {
  const key = String(site._id); if (running.has(key)) throw new HttpError(409, 'An audit of this site is already running.'); running.add(key);
  let a; try { a = await Audit.create({ user: site.user, site: site._id, limit, auto: actor === 'automation', progress: { done: 0, queued: 1 } }); } catch (e) { running.delete(key); throw e; }
  const id = a._id; let last = 0;
  const done = (async (): Promise<{ result?: Inspected; error?: unknown }> => {
    try {
      const r = await inspect(site.url, limit, (progress) => { if (progress.stage || Date.now() - last > 700) { last = Date.now(); Audit.updateOne({ _id: id, status: 'running' }, { progress }).catch(() => {}); } });
      await Audit.updateOne({ _id: id }, { status: 'done', finishedAt: new Date(), score: r.score, issues: r.issues, summary: r.summary, pages: r.pages.map(({ text, internal, external, headings, ...p }) => ({ ...p, internal: internal.length, external: external.length })) });
      await log(site.user, actor, 'audit', `Checked ${r.pages.length} pages of ${site.name}. Score ${r.score}`, { site: site._id }); return { result: r };
    } catch (e) { const known = e instanceof HttpError; if (!known) console.error('[audit]', e); await Audit.updateOne({ _id: id }, { status: 'failed', error: known ? (e as Error).message : 'The audit stopped because of a server error.', finishedAt: new Date() }); return { error: e }; }
    finally { running.delete(key); }
  })();
  return { audit: a, done };
}

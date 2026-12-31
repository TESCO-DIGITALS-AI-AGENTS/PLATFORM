import { log, Site, type SiteDoc, type Uid } from '../db';
import { HttpError } from '../lib/http';
import { get, publicUrl } from './crawler';

/** Opens an address once and returns the home page it really leads to. */
export async function opened(raw: string) { const g = await get(await publicUrl(raw)); if (g.status >= 400) throw new HttpError(422, `The site answered with error ${g.status}.`); return `${new URL(g.finalUrl).origin}/`; }
export async function addSite(user: Uid, b: { url: string; name: string; country: string }) {
  if (await Site.exists({ user, url: b.url })) throw new HttpError(409, 'That site is already here.');
  const s = (await Site.create({ user, url: b.url, name: b.name || new URL(b.url).hostname.replace(/^www\./, ''), country: b.country })) as SiteDoc; await log(user, 'user', 'site', `Added ${s.name}`, { site: s._id }); return s;
}

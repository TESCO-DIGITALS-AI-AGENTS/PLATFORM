import { config } from '../config';
import { InstagramConnection, InstagramItem, log, OAuthState, type InstagramConnectionDoc, type Uid } from '../db';
import { open, seal, sha, token } from '../lib/crypto';
import { HttpError } from '../lib/http';

// Instagram's own sign-in (Instagram API with Instagram Login). It needs no Facebook Page. Both permissions only read.
const SCOPES = ['instagram_business_basic', 'instagram_business_manage_insights'], DAY = 864e5, POSTS = 50;
export const instagramReady = () => Boolean(config.instagram.appId && config.instagram.appSecret);
export const instagramRedirect = () => `${config.publicUrl}/api/instagram/callback`;
const stateHash = (s: string) => sha(`instagram:${s}`);
const wait = (seconds: unknown) => new Date(Date.now() + (Number(seconds) || 5_184_000) * 1000);

class InstagramError extends Error { constructor(message: string, public code: number) { super(message); } }
async function ask(url: string, init: RequestInit = {}): Promise<any> {
  let r: Response; try { r = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) }); } catch { throw new HttpError(502, 'Instagram could not be reached. Try again.'); }
  const j: any = await r.json().catch(() => null);
  if (!r.ok || !j || j.error) throw new InstagramError(String(j?.error?.message ?? j?.error_message ?? `code ${r.status}`).slice(0, 200), Number(j?.error?.code ?? j?.code ?? r.status));
  return j;
}
/** Instagram wraps some single answers in a list. */
const one = (j: any) => (Array.isArray(j?.data) ? j.data[0] ?? {} : j);
const graph = (path: string, accessToken: string, params: Record<string, string> = {}) => ask(`${config.instagram.graph}/${config.instagram.version}/${path}?${new URLSearchParams(params)}`, { headers: { Authorization: `Bearer ${accessToken}` } });
const whoseToken = async (t: string) => one(await graph('me', t, { fields: 'user_id,username,name,account_type,followers_count,media_count' }));

export async function instagramLogin(user: Uid) {
  if (!instagramReady()) throw new HttpError(503, 'INSTAGRAM_APP_ID and INSTAGRAM_APP_SECRET are not set on the server.', 'INSTAGRAM_APP_MISSING');
  const state = token(); await OAuthState.create({ hash: stateHash(state), user, expires: new Date(Date.now() + 10 * 60e3) });
  return `${config.instagram.login}/oauth/authorize?${new URLSearchParams({ client_id: config.instagram.appId, redirect_uri: instagramRedirect(), response_type: 'code', scope: SCOPES.join(','), state })}`;
}
export async function instagramFinish(user: Uid, q: { code?: string; state?: string; error?: string }) {
  const used = q.state ? await OAuthState.findOneAndDelete({ hash: stateHash(q.state), user, expires: { $gt: new Date() } }) : null;
  if (!used) throw new HttpError(400, 'That sign-in link expired. Start again from Instagram Setup.');
  if (q.error || !q.code) throw new HttpError(400, 'Instagram sign-in was cancelled.');
  try {
    const short = one(await ask(`${config.instagram.token}/oauth/access_token`, { method: 'POST', body: new URLSearchParams({ client_id: config.instagram.appId, client_secret: config.instagram.appSecret, grant_type: 'authorization_code', redirect_uri: instagramRedirect(), code: q.code.replace(/#_$/, '') }) }));
    const long = await ask(`${config.instagram.graph}/access_token?${new URLSearchParams({ grant_type: 'ig_exchange_token', client_secret: config.instagram.appSecret, access_token: short.access_token })}`), me = await whoseToken(long.access_token);
    if (!me.user_id || !me.username) throw new HttpError(502, 'Instagram did not say whose account this is. Try again.');
    const scopes = (Array.isArray(short.permissions) ? short.permissions : String(short.permissions ?? '').split(/[\s,]+/)).filter(Boolean);
    await InstagramConnection.findOneAndUpdate({ user }, { $set: { sealedToken: seal(long.access_token), status: 'ok', accountId: String(me.user_id), username: me.username, name: me.name ?? '', followers: me.followers_count ?? null, posts: me.media_count ?? null, scopes, tokenAt: new Date(), expiresAt: wait(long.expires_in) }, $unset: { syncedAt: 1 } }, { upsert: true });
    await log(user, 'user', 'instagram', `Connected Instagram as @${me.username}`);
  } catch (e) { if (e instanceof InstagramError) throw new HttpError(502, `Instagram refused the sign-in: ${e.message}`); throw e; }
}
/** Everything the browser may know. The token is never part of it. */
export function describeInstagram(c: InstagramConnectionDoc | null) {
  return { appReady: instagramReady(), redirectUri: instagramRedirect(), connected: Boolean(c), live: Boolean(c && c.status === 'ok' && c.expiresAt! > new Date()), username: c?.username ?? null, followers: c?.followers ?? null, posts: c?.posts ?? null, expiresAt: c?.expiresAt ?? null, syncedAt: c?.syncedAt ?? null, canReadResults: Boolean(c?.scopes.includes('instagram_business_manage_insights')) };
}
export async function instagramDisconnect(user: Uid) { const r = await InstagramConnection.deleteOne({ user }); if (r.deletedCount) await log(user, 'user', 'instagram', 'Disconnected Instagram'); }

const ended = () => new HttpError(409, 'The Instagram sign-in has ended. Connect Instagram again.', 'INSTAGRAM_TOKEN');
/** Instagram's sign-in lasts 60 days and can be renewed once it is a day old, so using this regularly keeps it alive. */
async function freshToken(c: InstagramConnectionDoc) {
  const t = open(c.sealedToken); if (Date.now() - c.tokenAt!.getTime() < 7 * DAY) return t;
  const r = await ask(`${config.instagram.graph}/refresh_access_token?${new URLSearchParams({ grant_type: 'ig_refresh_token', access_token: t })}`).catch(() => null); if (!r?.access_token) return t;
  await InstagramConnection.updateOne({ _id: c._id }, { sealedToken: seal(r.access_token), tokenAt: new Date(), expiresAt: wait(r.expires_in) }); return r.access_token as string;
}
const BASIC = 'id,media_type,permalink,timestamp,like_count,comments_count', shortcode = (url: unknown) => /\/(?:p|reels?|tv)\/([\w-]+)/.exec(String(url))?.[1];
async function mediaOf(t: string): Promise<any[]> {
  // Meta's documents disagree on whether these two fields are given with this sign-in, so the list must also load without them.
  try { return (await graph('me/media', t, { fields: `${BASIC},caption,media_product_type`, limit: String(POSTS) })).data ?? []; }
  catch (e) { if (e instanceof InstagramError && e.code === 100) return (await graph('me/media', t, { fields: BASIC, limit: String(POSTS) })).data ?? []; throw e; }
}
/** Null when Instagram has no numbers for this post, for example one from before the account was professional. */
async function numbersOf(t: string, m: any, reel: boolean) {
  let rows: any[]; try { rows = (await graph(`${m.id}/insights`, t, { metric: `views,reach,likes,comments,saved,shares${reel ? '' : ',follows'}` })).data ?? []; } catch (e) { if (e instanceof InstagramError && [100, 10].includes(e.code)) return null; throw e; }
  const n = (k: string): number | null => { const x = rows.find((r) => r.name === k), v = x?.values?.[0]?.value ?? x?.total_value?.value; return typeof v === 'number' ? v : null; };
  return n('views') === null ? null : { views: n('views')!, reach: n('reach'), likes: n('likes') ?? m.like_count ?? null, comments: n('comments') ?? m.comments_count ?? null, saves: n('saved'), shares: n('shares'), follows: n('follows') };
}
/** Brings in the person's latest posts with their numbers. It only reads from Instagram. */
export async function syncInstagram(user: Uid) {
  const c = await InstagramConnection.findOne({ user }); if (!c) throw new HttpError(409, 'Connect Instagram first.', 'INSTAGRAM_NOT_CONNECTED');
  const d = describeInstagram(c); if (!d.live) throw ended(); if (!d.canReadResults) throw new HttpError(409, 'Instagram did not give permission to read results. Connect again and allow insights.', 'INSTAGRAM_SCOPE');
  try {
    const t = await freshToken(c), me = await whoseToken(t), media = (await mediaOf(t)).filter((m) => m.media_product_type !== 'AD');
    const known = await InstagramItem.find({ user, status: 'posted', url: { $exists: true } }).select('url source metrics'), done = { added: 0, updated: 0, withoutNumbers: 0 };
    for (let at = 0; at < media.length; at += 5) await Promise.all(media.slice(at, at + 5).map(async (m) => {
      const reel = m.media_product_type ? m.media_product_type === 'REELS' : m.media_type === 'VIDEO', metrics = await numbersOf(t, m, reel); if (!metrics) done.withoutNumbers++;
      const source = `instagram:${m.id}`, code = shortcode(m.permalink), mine = known.find((x) => x.source === source) ?? known.find((x) => code && shortcode(x.url) === code);
      // A post written here and marked as posted keeps its text. It only gets its real numbers.
      if (mine) { done.updated++; if (metrics) await InstagramItem.updateOne({ _id: mine._id, user }, { $set: { account: c.accountId, metrics: { ...metrics, follows: metrics.follows ?? (mine.metrics as any)?.follows ?? null } } }); return; }
      const kind = reel ? 'reel' : m.media_type === 'CAROUSEL_ALBUM' ? 'carousel' : 'caption', text = String(m.caption ?? '').slice(0, 10000);
      await InstagramItem.updateOne({ user, source }, { $set: { kind, status: 'posted', text, account: c.accountId, url: m.permalink, postedAt: new Date(m.timestamp), ...(text.trim() ? {} : { hook: `${reel ? 'Reel' : kind === 'carousel' ? 'Carousel' : 'Post'} without a caption` }), ...(metrics ? { metrics } : {}) } }, { upsert: true }); done.added++;
    }));
    await InstagramConnection.updateOne({ _id: c._id }, { username: me.username ?? c.username, followers: me.followers_count ?? c.followers, posts: me.media_count ?? c.posts, syncedAt: new Date() });
    await log(user, 'user', 'instagram', `Brought in ${media.length} posts from @${c.username}`); return { ...done, total: media.length };
  } catch (e) {
    if (!(e instanceof InstagramError)) throw e;
    if (e.code === 190) { await InstagramConnection.updateOne({ _id: c._id }, { status: 'expired' }); throw ended(); }
    if ([4, 17, 32, 613, 429].includes(e.code)) throw new HttpError(429, 'Instagram\'s limit for this hour is reached. Try again later.');
    throw new HttpError(502, `Instagram refused: ${e.message}`);
  }
}

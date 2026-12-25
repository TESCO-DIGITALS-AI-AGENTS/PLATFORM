import { config } from '../config';
import { Connection, log, OAuthState, type ConnectionDoc, type Uid } from '../db';
import { seal, sha, token } from '../lib/crypto';
import { HttpError } from '../lib/http';
import { graph, Meta, MetaError, metaFor } from './client';

// The permissions of Meta's "Create & manage ads" use case. Facebook refuses the whole sign-in if one is asked for that the Meta app has not added,
// so pages_manage_ads, leads_retrieval and instagram_basic are only asked for when META_EXTRA_SCOPES names them.
export const SCOPES = ['ads_management', 'ads_read', 'business_management', 'pages_show_list', 'pages_read_engagement'];
const REQUIRED = ['ads_management', 'pages_show_list'];
export const redirectUri = () => `${config.publicUrl}/api/meta/callback`;
export const metaReady = () => Boolean(config.meta.appId && config.meta.appSecret);

export async function loginUrl(userId: Uid) {
  if (!metaReady()) throw new HttpError(503, 'META_APP_ID and META_APP_SECRET are not set in .env.', 'META_APP_MISSING');
  const state = token(); await OAuthState.create({ hash: sha(state), user: userId, expires: new Date(Date.now() + 10 * 60e3) });
  const u = new URL(`https://www.facebook.com/${config.meta.version}/dialog/oauth`);
  u.search = new URLSearchParams({
    client_id: config.meta.appId, redirect_uri: redirectUri(), state, response_type: 'code',
    // A Login for Business configuration carries its own permissions, so the two are never sent together.
    ...(config.meta.configId ? { config_id: config.meta.configId, override_default_response_type: 'true' } : { scope: [...new Set([...SCOPES, ...config.meta.extraScopes])].join(','), auth_type: 'rerequest' }),
  }).toString();
  return u.toString();
}
export async function finishLogin(userId: Uid, q: { code?: string; state?: string; error?: string }) {
  const used = q.state ? await OAuthState.findOneAndDelete({ hash: sha(q.state), user: userId, expires: { $gt: new Date() } }) : null;
  if (!used) throw new HttpError(400, 'That sign-in link expired. Start again from Settings.');
  if (q.error || !q.code) throw new HttpError(400, 'Facebook sign-in was cancelled.');
  const app = { client_id: config.meta.appId, client_secret: config.meta.appSecret };
  // POST keeps the app secret and tokens out of URLs.
  const short = await graph({ token: '', method: 'POST', path: 'oauth/access_token', params: { ...app, redirect_uri: redirectUri(), code: q.code } });
  const long = await graph({ token: '', method: 'POST', path: 'oauth/access_token', params: { ...app, grant_type: 'fb_exchange_token', fb_exchange_token: short.access_token } });
  const t: string = long.access_token || short.access_token;
  const info = (await graph({ token: `${app.client_id}|${app.client_secret}`, path: 'debug_token', params: { input_token: t } })).data;
  if (!info?.is_valid || String(info.app_id) !== config.meta.appId) throw new HttpError(400, 'Meta returned a sign-in that belongs to a different app.');
  const [me, perms] = await Promise.all([graph({ token: t, path: 'me', params: { fields: 'id,name' } }), graph({ token: t, path: 'me/permissions' })]);
  const by = (s: string) => (perms.data as any[]).filter((p) => p.status === s).map((p) => p.permission);
  const before = await Connection.findOne({ user: userId });
  // A different Facebook person must not inherit the last one's ad account.
  if (before && before.metaUserId !== me.id) await Connection.deleteOne({ _id: before._id });
  const conn = await Connection.findOneAndUpdate({ user: userId }, {
    sealedToken: seal(t), status: 'ok', statusReason: '', metaUserId: me.id, metaName: me.name, scopes: by('granted'), declined: by('declined'),
    expiresAt: info.expires_at ? new Date(info.expires_at * 1000) : null, checkedAt: new Date(),
  }, { upsert: true, returnDocument: 'after' });
  await log(userId, 'user', 'meta', `Connected Meta as ${me.name}`);
  await pickDefaults(conn!).catch(() => {});
  return conn!;
}
/** With exactly one choice there is nothing to ask. */
async function pickDefaults(conn: ConnectionDoc) {
  const o = await options(new Meta(conn));
  await select(conn.user, {
    accountId: conn.account?.id ?? (o.accounts.length === 1 ? o.accounts[0].id : undefined), pageId: conn.page?.id ?? (o.pages.length === 1 ? o.pages[0].id : undefined),
  });
}
export async function options(m: Meta) {
  const [accounts, pages, businesses] = await Promise.all([
    m.all('me/adaccounts', { fields: 'id,name,currency,timezone_name,account_status,business{id,name}' }),
    // Without instagram_basic Meta may refuse the Instagram part. The Pages must still load.
    m.all('me/accounts', { fields: 'id,name,instagram_business_account{id,username}' }).catch((e) => { if (e instanceof MetaError && ['permission', 'invalid'].includes(e.kind)) return m.all('me/accounts', { fields: 'id,name' }); throw e; }),
    m.all('me/businesses', { fields: 'id,name' }).catch(() => []),
  ]);
  const pixels = m.conn.account?.id ? await m.all(`${m.conn.account.id}/adspixels`, { fields: 'id,name' }).catch(() => []) : [];
  return {
    businesses: businesses.map((b) => ({ id: b.id, name: b.name })),
    accounts: accounts.map((a) => ({ id: a.id as string, name: a.name as string, currency: a.currency as string, timezone: a.timezone_name as string, status: a.account_status as number, businessId: a.business?.id as string | undefined, businessName: a.business?.name as string | undefined })),
    pages: pages.map((p) => ({ id: p.id as string, name: p.name as string, instagram: p.instagram_business_account?.username ? { id: p.instagram_business_account.id as string, username: p.instagram_business_account.username as string } : null })),
    pixels: pixels.map((p) => ({ id: p.id as string, name: p.name as string })),
  };
}
export async function select(userId: Uid, pick: { businessId?: string; accountId?: string; pageId?: string; pixelId?: string }) {
  const m = await metaFor(userId), o = await options(m), c = m.conn;
  const need = <T extends { id: string }>(list: T[], id: string, what: string) => { const x = list.find((i) => i.id === id); if (!x) throw new HttpError(400, `That ${what} is not available to your Meta sign-in.`); return x; };
  if (pick.businessId !== undefined) c.business = pick.businessId ? need(o.businesses, pick.businessId, 'business portfolio') : (undefined as any);
  if (pick.accountId) {
    const { id, name, currency, timezone, status } = need(o.accounts, pick.accountId, 'ad account');
    if (c.account?.id !== id) c.pixel = undefined as any;
    c.account = { id, name, currency, timezone, status };
  }
  if (pick.pageId) { const p = need(o.pages, pick.pageId, 'Page'); c.page = { id: p.id, name: p.name }; c.instagram = (p.instagram ?? undefined) as any; }
  if (pick.pixelId) c.pixel = need(o.pixels, pick.pixelId, 'pixel');
  await c.save();
  await log(userId, 'user', 'meta', `Using ad account ${c.account?.name ?? 'none'}, Page ${c.page?.name ?? 'none'}`, { accountId: c.account?.id ?? undefined });
  return c;
}
/** Everything the browser may know about the connection. The token is never part of it. */
export function describe(c: ConnectionDoc | null) {
  if (!c) return { connected: false as const };
  return {
    connected: true as const, status: c.status, reason: c.statusReason, name: c.metaName, expiresAt: c.expiresAt, scopes: c.scopes, missing: REQUIRED.filter((s) => !c.scopes.includes(s)),
    business: c.business?.id ? c.business : null, account: c.account?.id ? c.account : null, page: c.page?.id ? c.page : null, instagram: c.instagram?.id ? c.instagram : null, pixel: c.pixel?.id ? c.pixel : null,
  };
}
/** Forgets the token here. The person can also remove the app under Facebook > Settings > Business integrations. */
export async function disconnect(userId: Uid) {
  const c = await Connection.findOne({ user: userId }); if (!c) return;
  await Connection.deleteOne({ _id: c._id });
  await log(userId, 'user', 'meta', 'Disconnected Meta');
}
export async function checkToken(c: ConnectionDoc) {
  await new Meta(c).get('me', { fields: 'id' });
  await Connection.updateOne({ _id: c._id }, { checkedAt: new Date() });
}

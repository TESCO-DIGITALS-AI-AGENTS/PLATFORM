import { config } from '../config';
import { Google, log, OAuthState, type Uid } from '../db';
import { open, seal, sha, token } from '../lib/crypto';
import { HttpError } from '../lib/http';

const SEARCH = 'https://www.googleapis.com/auth/webmasters.readonly', ANALYTICS = 'https://www.googleapis.com/auth/analytics.readonly';
export const redirectUri = () => `${config.publicUrl}/api/google/callback`;
export const googleReady = () => Boolean(config.google.id && config.google.secret);
export async function loginUrl(user: Uid) {
  if (!googleReady()) throw new HttpError(503, 'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not set in .env.', 'GOOGLE_APP_MISSING');
  const state = token(); await OAuthState.create({ hash: sha(state), user, expires: new Date(Date.now() + 10 * 60e3) });
  // Read-only access. "consent" makes Google return a refresh token every time.
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: config.google.id, redirect_uri: redirectUri(), response_type: 'code', scope: `${SEARCH} ${ANALYTICS}`, access_type: 'offline', prompt: 'consent', state })}`;
}
async function exchange(body: Record<string, string>) {
  const r = await fetch(`${config.google.token}/token`, { method: 'POST', body: new URLSearchParams({ client_id: config.google.id, client_secret: config.google.secret, ...body }), signal: AbortSignal.timeout(20_000) }).catch(() => { throw new HttpError(502, 'Google could not be reached. Check the internet connection.'); });
  const j: any = await r.json().catch(() => ({})); if (!r.ok) throw new HttpError(j.error === 'invalid_grant' ? 401 : 502, j.error === 'invalid_grant' ? 'The Google sign-in is no longer valid. Connect Google again in Settings.' : `Google refused the sign-in: ${j.error_description ?? j.error ?? r.status}`, j.error === 'invalid_grant' ? 'GOOGLE_TOKEN' : 'GOOGLE_ERROR'); return j;
}
const cache = new Map<string, { token: string; until: number }>();
export async function finishLogin(user: Uid, q: { code?: string; state?: string; error?: string }) {
  const used = q.state ? await OAuthState.findOneAndDelete({ hash: sha(q.state), user, expires: { $gt: new Date() } }) : null;
  if (!used) throw new HttpError(400, 'That sign-in link expired. Start again from Settings.');
  if (q.error || !q.code) throw new HttpError(400, 'Google sign-in was cancelled.');
  const t = await exchange({ grant_type: 'authorization_code', code: q.code, redirect_uri: redirectUri() }), scopes = String(t.scope ?? '').split(' ');
  if (!t.refresh_token) throw new HttpError(502, 'Google did not return lasting access. Try connecting again.');
  if (!scopes.includes(SEARCH) && !scopes.includes(ANALYTICS)) throw new HttpError(400, 'No access was allowed. Connect again and tick Search Console and Analytics.');
  await Google.findOneAndUpdate({ user }, { sealedRefresh: seal(t.refresh_token), scopes, status: 'ok', reason: '' }, { upsert: true });
  cache.set(String(user), { token: t.access_token, until: Date.now() + (t.expires_in - 120) * 1000 }); await log(user, 'user', 'google', 'Connected Google');
}
async function access(user: Uid) {
  const hit = cache.get(String(user)); if (hit && hit.until > Date.now()) return hit.token;
  const g = await Google.findOne({ user }); if (!g) throw new HttpError(409, 'Google is not connected yet.', 'GOOGLE_NOT_CONNECTED');
  let refresh: string; try { refresh = open(g.sealedRefresh); } catch { throw new HttpError(401, 'APP_SECRET has changed, so the Google sign-in cannot be read. Connect Google again.', 'GOOGLE_TOKEN'); }
  try { const t = await exchange({ grant_type: 'refresh_token', refresh_token: refresh }); cache.set(String(user), { token: t.access_token, until: Date.now() + (t.expires_in - 120) * 1000 }); if (g.status !== 'ok') await Google.updateOne({ _id: g._id }, { status: 'ok', reason: '' }); return t.access_token as string; }
  catch (e) { if ((e as HttpError).code === 'GOOGLE_TOKEN') await Google.updateOne({ _id: g._id }, { status: 'expired', reason: (e as Error).message }); throw e; }
}
/** One signed request to a Google API, with Google's own explanation when it refuses. */
export async function google(user: Uid, url: string, body?: unknown): Promise<any> {
  const t = await access(user), r = await fetch(url, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${t}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(40_000) }).catch(() => { throw new HttpError(502, 'Google could not be reached. Check the internet connection.'); });
  const j: any = await r.json().catch(() => ({})); if (r.ok) return j; const m = j.error?.message ?? `error ${r.status}`;
  if (r.status === 401) { cache.delete(String(user)); throw new HttpError(401, 'The Google sign-in is no longer valid. Connect Google again in Settings.', 'GOOGLE_TOKEN'); }
  if (r.status === 429) throw new HttpError(429, 'Google is receiving too many requests. Wait a minute and try again.');
  throw new HttpError(r.status === 403 ? 403 : 502, `Google refused the request: ${m}`, 'GOOGLE_ERROR');
}
export async function describe(user: Uid) { const g = await Google.findOne({ user }); return { appReady: googleReady(), redirectUri: redirectUri(), keyReady: Boolean(config.google.key), connected: Boolean(g), status: g?.status, reason: g?.reason, search: g?.scopes.includes(SEARCH) ?? false, analytics: g?.scopes.includes(ANALYTICS) ?? false }; }
/** Ends the access at Google too, not only here. */
export async function disconnect(user: Uid) {
  const g = await Google.findOne({ user }); if (!g) return; let ended = false;
  try { ended = (await fetch(`${config.google.token}/revoke`, { method: 'POST', body: new URLSearchParams({ token: open(g.sealedRefresh) }), signal: AbortSignal.timeout(10_000) })).ok; } catch { /* reported below */ }
  await Google.deleteOne({ _id: g._id }); cache.delete(String(user)); await log(user, 'user', 'google', ended ? 'Disconnected Google' : 'Forgot the Google sign-in here. Google could not confirm it, so check myaccount.google.com/connections');
}

import { config } from '../config';
import { LinkedInConnection, log, OAuthState, type LinkedInConnectionDoc, type Uid } from '../db';
import { open, seal, sha, token } from '../lib/crypto';
import { HttpError } from '../lib/http';
import { escape } from './text';

// The permissions of LinkedIn's two self-serve products: Sign In with LinkedIn using OpenID Connect, and Share on LinkedIn.
const SCOPES = ['openid', 'profile', 'w_member_social'];
export const linkedInReady = () => Boolean(config.linkedin.clientId && config.linkedin.clientSecret);
export const linkedInRedirect = () => `${config.publicUrl}/api/linkedin/callback`;
const stateHash = (s: string) => sha(`linkedin:${s}`);

export async function linkedInLogin(user: Uid) {
  if (!linkedInReady()) throw new HttpError(503, 'LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET are not set in .env.', 'LINKEDIN_APP_MISSING');
  const state = token(); await OAuthState.create({ hash: stateHash(state), user, expires: new Date(Date.now() + 10 * 60e3) });
  return `${config.linkedin.login}/oauth/v2/authorization?${new URLSearchParams({ response_type: 'code', client_id: config.linkedin.clientId, redirect_uri: linkedInRedirect(), state, scope: SCOPES.join(' ') })}`;
}
export async function linkedInFinish(user: Uid, q: { code?: string; state?: string; error?: string }) {
  const used = q.state ? await OAuthState.findOneAndDelete({ hash: stateHash(q.state), user, expires: { $gt: new Date() } }) : null;
  if (!used) throw new HttpError(400, 'That sign-in link expired. Start again from LinkedIn Setup.');
  if (q.error === 'unauthorized_scope_error') throw new HttpError(400, 'Your LinkedIn app is missing a product. Add "Sign In with LinkedIn using OpenID Connect" and "Share on LinkedIn" to it.');
  if (q.error || !q.code) throw new HttpError(400, 'LinkedIn sign-in was cancelled.');
  const ask = async (url: string, init: RequestInit) => {
    let r: Response; try { r = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) }); } catch { throw new HttpError(502, 'LinkedIn could not be reached. Try again.'); }
    const j: any = await r.json().catch(() => null); if (!r.ok || !j) throw new HttpError(502, `LinkedIn refused the sign-in: ${String(j?.error_description ?? j?.message ?? `code ${r.status}`).slice(0, 200)}`); return j;
  };
  const t = await ask(`${config.linkedin.login}/oauth/v2/accessToken`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code: q.code, client_id: config.linkedin.clientId, client_secret: config.linkedin.clientSecret, redirect_uri: linkedInRedirect() }) });
  const me = await ask(`${config.linkedin.api}/v2/userinfo`, { headers: { Authorization: `Bearer ${t.access_token}` } });
  if (typeof me.sub !== 'string' || !/^[\w-]+$/.test(me.sub)) throw new HttpError(502, 'LinkedIn did not say whose account this is. Try again.');
  await LinkedInConnection.findOneAndUpdate({ user }, { sealedToken: seal(t.access_token), status: 'ok', memberId: me.sub, name: me.name ?? '', scopes: String(t.scope ?? '').split(/[\s,]+/).filter(Boolean), expiresAt: new Date(Date.now() + (Number(t.expires_in) || 5_184_000) * 1000) }, { upsert: true });
  await log(user, 'user', 'linkedin', `Connected LinkedIn as ${me.name ?? 'a member'}`);
}
/** Everything the browser may know. The token is never part of it. */
export function describeLinkedIn(c: LinkedInConnectionDoc | null) {
  const live = Boolean(c && c.status === 'ok' && c.expiresAt! > new Date());
  return { appReady: linkedInReady(), redirectUri: linkedInRedirect(), connected: Boolean(c), live, name: c?.name ?? null, expiresAt: c?.expiresAt ?? null, canPost: live && c!.scopes.includes('w_member_social') };
}
export async function linkedInDisconnect(user: Uid) { const r = await LinkedInConnection.deleteOne({ user }); if (r.deletedCount) await log(user, 'user', 'linkedin', 'Disconnected LinkedIn'); }

/** LinkedIn may have taken the post although no clear answer came back, so it must not simply be sent again. */
export class Unsure extends Error {}
export async function readyToPost(user: Uid) {
  const c = await LinkedInConnection.findOne({ user }); if (!c) throw new HttpError(409, 'Connect LinkedIn first, or copy the post and publish it yourself.', 'LINKEDIN_NOT_CONNECTED');
  const d = describeLinkedIn(c); if (!d.live) throw new HttpError(409, 'The LinkedIn sign-in has ended. Connect LinkedIn again.', 'LINKEDIN_TOKEN');
  if (!d.canPost) throw new HttpError(409, 'LinkedIn did not give permission to post. Add "Share on LinkedIn" to your LinkedIn app and connect again.', 'LINKEDIN_SCOPE');
  return c;
}
export async function postToLinkedIn(c: LinkedInConnectionDoc, text: string) {
  let r: Response;
  try {
    r = await fetch(`${config.linkedin.api}/rest/posts`, {
      method: 'POST', signal: AbortSignal.timeout(30_000), headers: { Authorization: `Bearer ${open(c.sealedToken)}`, 'Content-Type': 'application/json', 'X-Restli-Protocol-Version': '2.0.0', 'Linkedin-Version': config.linkedin.version },
      body: JSON.stringify({ author: `urn:li:person:${c.memberId}`, commentary: escape(text), visibility: 'PUBLIC', distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] }, lifecycleState: 'PUBLISHED', isReshareDisabledByAuthor: false }),
    });
  } catch { throw new Unsure('LinkedIn did not answer.'); }
  if (r.status >= 500) throw new Unsure('LinkedIn had a problem while posting.');
  if (r.ok) { const urn = r.headers.get('x-restli-id') ?? ''; return { urn, url: /^urn:li:(share|ugcPost):\d+$/.test(urn) ? `https://www.linkedin.com/feed/update/${urn}/` : '' }; }
  const j: any = await r.json().catch(() => null), why = String(j?.message ?? `code ${r.status}`).slice(0, 300);
  if (r.status === 401) { await LinkedInConnection.updateOne({ _id: c._id }, { status: 'expired' }); throw new HttpError(409, 'The LinkedIn sign-in has ended. Connect LinkedIn again. Nothing was posted.', 'LINKEDIN_TOKEN'); }
  if (r.status === 426 || /version/i.test(why)) throw new HttpError(502, `LinkedIn no longer accepts API version ${config.linkedin.version}. Set a newer LINKEDIN_API_VERSION in .env. Nothing was posted.`);
  if (r.status === 429) throw new HttpError(429, 'LinkedIn\'s daily limit for this app is reached. Nothing was posted. Try again tomorrow, or copy the post.');
  throw new HttpError(422, `LinkedIn refused the post: ${why}. Nothing was posted.`);
}

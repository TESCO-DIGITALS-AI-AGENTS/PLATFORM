import { config } from '../config';
import { Connection, log, type ConnectionDoc, type Uid } from '../db';
import { hmac, open } from '../lib/crypto';
import { HttpError } from '../lib/http';

type Kind = 'token' | 'permission' | 'rate' | 'terms' | 'version' | 'invalid' | 'network';
const RATE = new Set([4, 17, 32, 613]);
export class MetaError extends HttpError {
  constructor(public kind: Kind, message: string, public meta: { code?: number; subcode?: number; trace?: string } = {}) {
    super(kind === 'token' ? 409 : kind === 'rate' ? 429 : kind === 'network' ? 502 : 422, message, `META_${kind.toUpperCase()}`); this.name = 'MetaError';
  }
}
export function explain(e: any): MetaError {
  const code = Number(e?.code), subcode = Number(e?.error_subcode) || undefined, meta = { code, subcode, trace: e?.fbtrace_id };
  const said = [e?.error_user_title, e?.error_user_msg].filter(Boolean).join(': ') || e?.message || 'Unknown error';
  if (code === 190 || code === 102) return new MetaError('token', 'Your Meta sign-in has expired or was revoked. Reconnect Meta in Settings.', meta);
  if (subcode === 1870034 || code === 1870090 || subcode === 1870090) return new MetaError('terms', 'This ad account has not accepted Meta\'s Custom Audience terms. Accept them in Meta Ads Manager under Audiences, then try again.', meta);
  if (RATE.has(code) || (code >= 80000 && code <= 80014)) return new MetaError('rate', 'Meta is limiting requests for this account right now. Wait a few minutes and try again.', meta);
  if (code === 10 || code === 294 || (code >= 200 && code < 300)) return new MetaError('permission', `Meta refused this because a permission is missing: ${said}`, meta);
  if (code === 2635) return new MetaError('version', 'This Graph API version has been retired. Update META_API_VERSION in .env.', meta);
  return new MetaError('invalid', `Meta rejected the request: ${said}`, meta);
}

type Params = Record<string, unknown>;
type Call = { token: string; path: string; method?: 'GET' | 'POST'; params?: Params; form?: FormData; timeout?: number };
const encode = (p: Params) => { const q = new URLSearchParams(); for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== null) q.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v)); return q; };

/** One Graph API request. Only reads are retried: repeating a write could create a second campaign. */
export async function graph<T = any>({ token, path, method = 'GET', params = {}, form, timeout = 60_000 }: Call): Promise<T> {
  const all = { ...params, ...(config.meta.appSecret && token ? { appsecret_proof: hmac(token, config.meta.appSecret) } : {}) };
  const url = new URL(`${config.meta.graph}/${config.meta.version}/${path.replace(/^\//, '')}`);
  let body: FormData | URLSearchParams | undefined;
  if (method === 'GET') url.search = encode(all).toString();
  else if (form) { for (const [k, v] of encode(all)) form.set(k, v); body = form; } else body = encode(all);
  for (let attempt = 0; ; attempt++) {
    const again = method === 'GET' && attempt < 2;
    let res: Response, json: any;
    try {
      res = await fetch(url, { method, body, headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(timeout) });
      json = await res.json();
    } catch {
      if (again) { await pause(500 * 2 ** attempt); continue; }
      throw new MetaError('network', method === 'GET' ? 'Meta could not be reached. Check the internet connection and try again.' : 'The connection to Meta dropped before it answered. Check Ads Manager to see whether the change went through before trying again.');
    }
    if (res.ok && !json?.error) return json;
    if (again && (json?.error?.is_transient || res.status >= 500)) { await pause(500 * 2 ** attempt); continue; }
    throw explain(json?.error);
  }
}
export const pause = (ms: number) => new Promise((r) => setTimeout(r, config.testing ? Math.min(ms, 10) : ms));

/** A signed-in user's connection, ready to call Meta. */
export class Meta {
  private token: string;
  constructor(public conn: ConnectionDoc) {
    try { this.token = open(conn.sealedToken); } catch { throw new MetaError('token', 'The saved Meta sign-in cannot be read because APP_SECRET changed. Reconnect Meta in Settings.'); }
  }
  get account() { const a = this.conn.account; if (!a?.id) throw new HttpError(409, 'Choose an ad account in Settings first.', 'NO_AD_ACCOUNT'); return a as { id: string; name: string; currency: string; timezone: string; status: number }; }
  get cur() { return this.account.currency; }
  private async guard<T>(run: () => Promise<T>) {
    try { return await run(); } catch (e) {
      if (e instanceof MetaError && e.kind === 'token') {
        const r = await Connection.updateOne({ _id: this.conn._id, sealedToken: this.conn.sealedToken, status: 'ok' }, { status: 'expired', statusReason: e.message });
        if (r.modifiedCount) await log(this.conn.user, 'system', 'meta', 'Meta sign-in stopped working. Reconnect in Settings.', { ok: false });
      }
      throw e;
    }
  }
  get<T = any>(path: string, params?: Params) { return this.guard(() => graph<T>({ token: this.token, path, params })); }
  post<T = any>(path: string, params?: Params, extra: { form?: FormData; timeout?: number } = {}) { return this.guard(() => graph<T>({ token: this.token, path, params, method: 'POST', ...extra })); }
  async all<T = any>(path: string, params: Params = {}, max = 1000): Promise<T[]> {
    const out: T[] = []; let after: string | undefined;
    do {
      const r = await this.get(path, { limit: 100, ...params, after });
      out.push(...(r.data ?? [])); after = r.paging?.next ? r.paging?.cursors?.after : undefined;
    } while (after && out.length < max);
    return out;
  }
  /** Page-owned data (lead forms) needs the Page's own token. It stays on the server. */
  async asPage<T = any>(pageId: string, path: string, params?: Params) {
    const p = await this.get(pageId, { fields: 'access_token' });
    if (!p.access_token) throw new MetaError('permission', 'Meta did not give access to that Page. Reconnect and allow the Page.');
    return this.guard(() => graph<T>({ token: p.access_token, path, params }));
  }
}
export async function metaFor(userId: Uid): Promise<Meta> {
  const c = await Connection.findOne({ user: userId });
  if (!c) throw new HttpError(409, 'Meta is not connected. Connect your account in Settings.', 'META_NOT_CONNECTED');
  if (c.status !== 'ok') throw new MetaError('token', c.statusReason || 'Your Meta sign-in has expired. Reconnect Meta in Settings.');
  return new Meta(c);
}

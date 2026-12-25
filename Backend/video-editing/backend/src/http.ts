import crypto from 'node:crypto';
import { promisify } from 'node:util';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { type Types, isValidObjectId } from 'mongoose';
import { z } from 'zod';
import { type Doc, Session, User, type UserDoc } from './models';

export class HttpError extends Error { constructor(readonly status: number, message: string) { super(message); } }
export const bad = (m: string) => new HttpError(400, m);
export const missing = (what: string) => new HttpError(404, `${what} was not found.`);
export type Authed = Request & { user: Doc<UserDoc> };
/** Express 5 forwards rejected promises to the error handler. */
export const route = (fn: (req: Authed, res: Response) => unknown): RequestHandler => async (req, res) => { const out = await fn(req as Authed, res); if (out !== undefined && !res.headersSent) res.json(out); };
export function body<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const r = schema.safeParse(value); if (!r.success) throw bad(r.error.issues.map((i) => `${i.path.join('.') || 'Request'}: ${i.message}`).join('. ')); return r.data;
}
export const id = (v: unknown, what = 'Item') => { if (typeof v !== 'string' || !isValidObjectId(v)) throw missing(what); return v; };

const scrypt = promisify(crypto.scrypt) as (p: string, s: Buffer, n: number) => Promise<Buffer>;
export async function hashPassword(p: string) { const s = crypto.randomBytes(16); return `${s.toString('hex')}:${(await scrypt(p, s, 64)).toString('hex')}`; }
export async function checkPassword(p: string, stored: string) { const [s, h] = stored.split(':'); return crypto.timingSafeEqual(Buffer.from(h, 'hex'), await scrypt(p, Buffer.from(s, 'hex'), 64)); }

export const COOKIE = process.env.SESSION_COOKIE || 'ave_session', DAYS = 30;
const digest = (t: string) => crypto.createHash('sha256').update(t).digest('hex');
export async function openSession(userId: Types.ObjectId) { const token = crypto.randomBytes(32).toString('base64url'); await Session.create({ token: digest(token), userId, expires: new Date(Date.now() + DAYS * 864e5) }); return token; }
export const closeSession = (token: string) => Session.deleteOne({ token: digest(token) });
export async function userFor(token?: string): Promise<Doc<UserDoc> | null> { if (!token) return null; const s = await Session.findOne({ token: digest(token), expires: { $gt: new Date() } }); return s ? User.findById(s.userId) : null; }
export const auth: RequestHandler = async (req, _res, next: NextFunction) => { const u = await userFor(req.cookies?.[COOKIE]); if (!u) throw new HttpError(401, 'Sign in to continue.'); (req as Authed).user = u; next(); };

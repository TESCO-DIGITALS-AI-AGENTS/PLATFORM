import { approvalOf } from '@ave/shared';
import { Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config';
import { COOKIE, HttpError, auth, body, checkPassword, closeSession, hashPassword, openSession, route } from '../http';
import { type Doc, Session, User, type UserDoc } from '../models';
import { ticketFor } from '../services/events';

export const authRoutes = Router();
const limit = rateLimit({ windowMs: 15 * 60_000, limit: 30, skipSuccessfulRequests: true, validate: { xForwardedForHeader: false },
  // On Render everyone arrives through the same proxies, so attempts are counted per email or sign-in there.
  keyGenerator: (req) => (config.hosted ? `who:${String(req.body?.email ?? req.cookies?.[COOKIE] ?? '').toLowerCase().slice(0, 200)}` : ipKeyGenerator(req.ip ?? '')), standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Wait 15 minutes and try again.' } });
export const publicUser = (u: Doc<UserDoc>) => ({ id: String(u._id), email: u.email, name: u.name, brand: u.brand, settings: { approval: approvalOf(u.settings), analyseUploads: u.settings?.analyseUploads !== false, askFirst: u.settings?.askFirst !== false, checkExports: u.settings?.checkExports !== false }, usage: u.usage });
const email = z.email('Enter a valid email address.').max(200).transform((v) => v.toLowerCase()), password = z.string().min(8, 'Use at least 8 characters.').max(200);
const cookie = { httpOnly: true, sameSite: 'lax' as const, secure: config.secureCookies, path: '/', maxAge: 30 * 864e5 };

authRoutes.post('/register', limit, route(async (req, res) => {
  const b = body(z.object({ email, password, name: z.string().trim().min(1, 'Enter your name.').max(80) }), req.body);
  if (!config.allowSignup && (await User.exists({}))) throw new HttpError(403, 'Sign-up is closed. The owner can open it by setting ALLOW_SIGNUP=true on the server.');
  if (await User.exists({ email: b.email })) throw new HttpError(409, 'An account with this email already exists. Sign in instead.');
  const u = await User.create({ email: b.email, name: b.name, password: await hashPassword(b.password) } as any) as unknown as Doc<UserDoc>;
  res.cookie(COOKIE, await openSession(u._id), cookie); return { user: publicUser(u) };
}));
authRoutes.post('/login', limit, route(async (req, res) => {
  const b = body(z.object({ email, password: z.string().max(200) }), req.body), u = await User.findOne({ email: b.email });
  if (!u || !(await checkPassword(b.password, u.password))) throw new HttpError(401, 'The email or password is not right.');
  res.cookie(COOKIE, await openSession(u._id), cookie); return { user: publicUser(u) };
}));
authRoutes.post('/logout', route(async (req, res) => { const t = req.cookies?.[COOKIE]; if (t) await closeSession(t); res.clearCookie(COOKIE, { path: '/' }); return { ok: true }; }));
authRoutes.post('/ticket', auth, route((req) => ({ ticket: ticketFor(req.user._id) })));
authRoutes.get('/me', auth, route((req) => ({ user: publicUser(req.user) })));
authRoutes.patch('/me', auth, route(async (req) => {
  const b = body(z.object({ name: z.string().trim().min(1).max(80).optional(), approval: z.enum(['always', 'plan', 'never']).optional(), analyseUploads: z.boolean().optional(), askFirst: z.boolean().optional(), checkExports: z.boolean().optional() }), req.body), u = req.user;
  if (b.name) u.name = b.name; const { name: _name, ...set } = b, changed = Object.fromEntries(Object.entries(set).filter(([, v]) => v !== undefined)); if (Object.keys(changed).length) { u.settings = { ...u.settings, ...changed }; u.markModified('settings'); }
  await u.save(); return { user: publicUser(u) };
}));
authRoutes.post('/password', limit, auth, route(async (req, res) => {
  const b = body(z.object({ current: z.string().max(200), next: password }), req.body), u = req.user;
  if (!(await checkPassword(b.current, u.password))) throw new HttpError(403, 'The current password is not right.');
  u.password = await hashPassword(b.next); await u.save(); await Session.deleteMany({ userId: u._id }); res.cookie(COOKIE, await openSession(u._id), cookie); return { ok: true };
}));

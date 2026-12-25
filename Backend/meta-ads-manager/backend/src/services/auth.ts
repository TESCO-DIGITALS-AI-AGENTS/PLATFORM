import type { NextFunction, Request, Response } from 'express';
import { config } from '../config';
import { log, Session, User, type UserDoc } from '../db';
import { checkPassword, hashPassword, sha, token } from '../lib/crypto';
import { HttpError } from '../lib/http';

declare global { namespace Express { interface Request { user: UserDoc } } }
const COOKIE = config.cookie, DAYS = 30;
const fakeHash = hashPassword(token());

async function begin(res: Response, user: UserDoc) {
  const t = token(), expires = new Date(Date.now() + DAYS * 864e5);
  await Session.create({ hash: sha(t), user: user._id, expires });
  res.cookie(COOKIE, t, { httpOnly: true, sameSite: 'lax', secure: config.publicUrl.startsWith('https:'), expires, path: '/' });
}
export const canSignUp = async () => config.allowSignup || !(await User.exists({}));
export async function signUp(res: Response, d: { email: string; name: string; password: string }) {
  if (!(await canSignUp())) throw new HttpError(403, 'Sign-up is closed. Set ALLOW_SIGNUP=true in .env to add another account.');
  const email = d.email.toLowerCase();
  if (await User.exists({ email })) throw new HttpError(409, 'An account with that email already exists.');
  const user = await User.create({ email, name: d.name, passHash: await hashPassword(d.password) });
  await log(user._id, 'user', 'account', 'Created the account'); await begin(res, user); return user;
}
export async function signIn(res: Response, d: { email: string; password: string }) {
  const user = await User.findOne({ email: d.email.toLowerCase() });
  // Always runs one hash, so the response time does not reveal which emails exist.
  const ok = await checkPassword(d.password, user?.passHash ?? (await fakeHash));
  if (!user || !ok) throw new HttpError(401, 'The email or password is not right.');
  await begin(res, user); return user;
}
export async function signOut(req: Request, res: Response) {
  const t = req.cookies?.[COOKIE]; if (t) await Session.deleteOne({ hash: sha(t) });
  res.clearCookie(COOKIE, { path: '/' });
}
export async function whoIs(req: Request) {
  const t = req.cookies?.[COOKIE]; if (typeof t !== 'string') return null;
  const s = await Session.findOne({ hash: sha(t), expires: { $gt: new Date() } });
  return s ? User.findById(s.user) : null;
}
export async function requireUser(req: Request, _res: Response, next: NextFunction) {
  const u = await whoIs(req); if (!u) throw new HttpError(401, 'Sign in first.', 'SIGN_IN'); req.user = u; next();
}

import path from 'node:path';
import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { config } from './config';
import { HttpError } from './lib/http';
import { patient } from './lib/patient';
import { finishLogin, loginUrl } from './google/oauth';
import { api } from './routes/api';
import { whoIs } from './services/auth';
import { mailReady } from './services/mail';

export const app = express();
app.disable('x-powered-by');

app.use(helmet({ xFrameOptions: !config.platform, contentSecurityPolicy: { directives: { 'frame-ancestors': ["'self'", ...(config.platform ? [config.platform] : [])], 'img-src': ["'self'", 'data:', 'blob:'], 'media-src': ["'self'", 'blob:'], 'connect-src': ["'self'"], 'upgrade-insecure-requests': null } }, crossOriginEmbedderPolicy: false, strictTransportSecurity: config.publicUrl.startsWith('https:') }));
app.use(cookieParser());
const site = new URL(config.publicUrl).origin;
// Other websites open in the same browser must not be able to change anything here.
app.use((req, _res, next) => {
  const o = req.headers.origin;
  if (o && o !== site && !['GET', 'HEAD'].includes(req.method) && (!URL.canParse(o) || new URL(o).host !== req.headers.host)) throw new HttpError(403, 'This request came from another website.');
  next();
});
// Which connections are filled in, for the dashboard. Never the keys themselves.
app.get('/api/health', (_req, res) => { res.setHeader('Cache-Control', 'no-store'); res.json({ ok: mongoose.connection.readyState === 1, keys: { claude: Boolean(config.claude.key), google: Boolean(config.google.id && config.google.secret), 'google-key': Boolean(config.google.key), dfs: Boolean(config.dfs.login && config.dfs.password), smtp: mailReady() } }); });
app.use('/api', (_req, res, next) => { res.setHeader('Cache-Control', 'private, no-cache'); next(); }, patient);
// Opened as its own tab from inside the platform. A framed page cannot steer a tab it opened, so the server sends it on.
app.get('/api/google/start', async (req, res) => {
  const back = (message: string) => res.redirect(`${config.publicUrl}/settings?${new URLSearchParams({ google: 'error', message })}`);
  const u = await whoIs(req); if (!u) return back('Sign in to this app first, then connect Google again.');
  try { res.redirect(await loginUrl(u._id)); } catch (e) { if (!(e instanceof HttpError)) console.error('[oauth]', e); back(e instanceof HttpError ? e.message : 'Connecting Google failed. Try again.'); }
});
app.get('/api/google/callback', async (req, res) => {
  const back = (q: Record<string, string>) => res.redirect(`${config.publicUrl}/settings?${new URLSearchParams(q)}`), s = (k: string) => (typeof req.query[k] === 'string' ? (req.query[k] as string) : undefined);
  const u = await whoIs(req); if (!u) return back({ google: 'error', message: 'Sign in to this app first, then connect Google again.' });
  try { await finishLogin(u._id, { code: s('code'), state: s('state'), error: s('error') }); back({ google: 'connected' }); }
  catch (e) { if (!(e instanceof HttpError)) console.error('[oauth]', e); back({ google: 'error', message: e instanceof HttpError ? e.message : 'Connecting Google failed. Try again.' }); }
});
app.use('/api', express.json({ limit: '1mb' }), api);
app.use('/api', () => { throw new HttpError(404, 'That address does not exist.'); });
app.use('/assets', express.static(path.join(config.web, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
app.use(express.static(config.web, { index: false }));
app.get('/{*path}', (_req, res, next) => res.sendFile(path.join(config.web, 'index.html'), (e) => e && next(new HttpError(503, 'The interface has not been built yet. Run "npm run build".'))));
app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent && !res.locals.waiting) return next(err);
  const own = err instanceof HttpError, status = own ? err.status : err?.status === 413 ? 413 : err?.type === 'entity.parse.failed' ? 400 : err?.status === 404 ? 404 : 500;
  if (status === 500) console.error('[server]', err);
  res.status(status).json({ error: own ? err.message : ({ 400: 'The request could not be read.', 404: 'Not found.', 413: 'That file is too large.' } as Record<number, string>)[status] ?? 'Something went wrong on the server. Try again.', code: own ? err.code : undefined });
});

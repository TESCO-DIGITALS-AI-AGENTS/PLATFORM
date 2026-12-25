import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { agents, describe, restart, ROOT, urlOf } from './agents';
const web = path.join(ROOT, 'Frontend/dashboard/dist');
export function platform(port: number) {
  const app = express(), home = `localhost:${port}`; app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: { directives: { 'frame-src': agents.map(urlOf), 'img-src': ["'self'", 'data:'], 'connect-src': ["'self'"], 'upgrade-insecure-requests': null } }, crossOriginEmbedderPolicy: false, strictTransportSecurity: false }));
  // The agents' sign-in cookies only work inside this page when both use "localhost". Any other name is refused.
  app.use((req, res, next) => { if (req.headers.host === home) return next(); if (req.headers.host === `127.0.0.1:${port}` && req.method === 'GET') return res.redirect(`http://${home}${req.originalUrl}`); res.status(421).json({ error: `Open http://${home}` }); });
  app.use((req, res, next) => { if (!['GET', 'HEAD'].includes(req.method) && req.headers.origin !== `http://${home}`) return void res.status(403).json({ error: 'This request came from another website.' }); next(); });
  app.get('/api/health', (_req, res) => { res.json({ ok: true }); });
  app.get('/api/agents', (_req, res) => { res.setHeader('Cache-Control', 'no-store'); res.json(describe()); });
  app.post('/api/agents/:id/restart', async (req, res) => { const r = await restart(String(req.params.id)); res.status(r.status).json(r); });
  app.use('/api', (_req, res) => { res.status(404).json({ error: 'That address does not exist.' }); });
  app.use('/assets', express.static(path.join(web, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false })); app.use(express.static(web, { index: false }));
  app.get('/{*path}', (_req, res) => { res.sendFile(path.join(web, 'index.html'), (e) => { if (e && !res.headersSent) res.status(503).send('The dashboard has not been built yet. Run "npm run build".'); }); });
  app.use((err: any, _req: Request, res: Response, next: NextFunction) => { if (res.headersSent) return next(err); const s = err?.status === 404 ? 404 : 500; if (s === 500) console.error('[platform]', err); res.status(s).json({ error: s === 404 ? 'Not found.' : 'Something went wrong on the server.' }); });
  return app;
}

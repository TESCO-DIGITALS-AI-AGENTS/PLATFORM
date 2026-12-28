import { config } from './config';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { closeGraphics, engineStatus } from '@ave/video-engine';
import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { HttpError } from './http';
import { api } from './routes/api';
import { authRoutes } from './routes/auth';
import { media } from './routes/media';
import { lookLater, onAssetReady, startAssets } from './services/assets';
import { greet, recoverChats } from './services/chat';
import { attachSockets } from './services/events';
import { recoverJobs } from './services/jobs';
import { studyLater } from './services/references';
import { footageReady } from './services/projects';
import { prunePrepared } from './services/prepared';
import { local } from './services/storage';
import { sweep } from './services/uploads';

const app = express();
app.disable('x-powered-by');
app.use(helmet({ xFrameOptions: !config.platform, contentSecurityPolicy: { directives: { 'frame-ancestors': ["'self'", ...(config.platform ? [config.platform] : [])], 'img-src': ["'self'", 'data:', 'blob:'], 'media-src': ["'self'", 'blob:', 'data:'], 'connect-src': ["'self'", 'blob:', 'data:'], 'upgrade-insecure-requests': null } } }));
app.use(cookieParser());
// Other websites open in the same browser must not be able to change anything here.
app.use((req, _res, next) => { const o = req.headers.origin; if (o && o !== config.site && req.method !== 'GET' && (o === 'null' || new URL(o).host !== req.headers.host)) throw new HttpError(403, 'This request came from another website.'); next(); });
app.use('/api', (req, res, next) => (req.method === 'PUT' && req.path.startsWith('/uploads/') ? next() : express.json({ limit: '2mb' })(req, res, next)));
// Which connections are filled in, for the dashboard. Never the keys themselves.
app.get('/api/health', (_req, res) => { res.setHeader('Cache-Control', 'no-store'); res.json({ ok: mongoose.connection.readyState === 1, keys: { claude: !!process.env.ANTHROPIC_API_KEY, s3: !!config.s3 } }); });
app.use('/api', (_req, res, next) => { res.setHeader('Cache-Control', 'private, no-cache'); next(); });
app.use('/api/auth', authRoutes);
app.use('/api', api);
app.use('/api', () => { throw new HttpError(404, 'That address does not exist.'); });
app.use('/media', media);
app.use('/assets', express.static(path.join(config.web, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
app.use(express.static(config.web, { index: false }));
app.get('/{*path}', (_req, res, next) => res.sendFile(path.join(config.web, 'index.html'), (e) => e && next(new HttpError(503, 'The interface has not been built yet. Run "npm run build".'))));
app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) return next(err);
  if (err?.code === 'ECONNRESET' || err?.code === 'ERR_STREAM_PREMATURE_CLOSE' || err?.code === 'ECONNABORTED') return void res.destroy();
  const own = err instanceof HttpError || ['MediaError', 'OpError', 'AIError'].includes(err?.name) || err?.constructor?.name === 'OpError';
  const status = err instanceof HttpError ? err.status : own ? 422 : err?.code === 'ENOENT' || err?.status === 404 ? 404 : err?.status === 413 ? 413 : err?.type === 'entity.parse.failed' ? 400 : 500;
  if (status === 500) console.error('[server]', err);
  res.status(status).json({ error: own ? err.message : status === 404 ? 'The file was not found.' : status === 413 ? 'The request is too large.' : status === 400 ? 'The request could not be read.' : 'Something went wrong on the server. Try again.' });
});

try { await mongoose.connect(config.mongo, { serverSelectionTimeoutMS: config.hosted ? 20_000 : 5000 }); }
catch (e) { console.error(`\nMongoDB could not be reached at ${config.mongo.replace(/\/\/.*@/, '//')}.\nStart the MongoDB service, or set MONGODB_URI in the .env file.\n${(e as Error).message}\n`); process.exit(1); }
await fs.mkdir(config.storage, { recursive: true }); await fs.rm(local('tmp/render'), { recursive: true, force: true });
const missingTools = Object.entries(engineStatus()).filter(([, ok]) => !ok).map(([k]) => k); if (missingTools.length) console.warn(`Not installed: ${missingTools.join(', ')}. Run "npm run setup".`);
onAssetReady(async (a) => { await footageReady(a); await studyLater(a); await lookLater(a, () => greet(a)); }); await prunePrepared(); await recoverChats(); await sweep(); await startAssets(); await recoverJobs();

const server = http.createServer(app); server.requestTimeout = 0; server.keepAliveTimeout = 75_000; attachSockets(server);
server.on('error', (e: NodeJS.ErrnoException) => { console.error(e.code === 'EADDRINUSE' ? `Port ${config.port} is already in use. Close the other program or change PORT in the .env file.` : e); process.exit(1); });
server.listen(config.port, config.host, () => console.log(`AI Video Editor is running at http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`));
const stop = async () => { server.close(); await closeGraphics().catch(() => {}); await mongoose.disconnect(); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
process.on('unhandledRejection', (e) => console.error('[unhandled]', e));

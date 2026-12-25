import path from 'node:path';
import { Router } from 'express';
import { auth, id, missing, route } from '../http';
import { AssetModel } from '../models';
import { assetDir, originalPath } from '../services/assets';
import { jobDir, jobKey, ownJob } from '../services/jobs';
import { ensureLocal, local } from '../services/storage';

/** Private files, streamed with range support so players can seek. */
export const media = Router();
media.use(auth);
const FILE = /^(proxy\.(mp4|m4a|png)|thumb\.(jpg|png)|sprite\.jpg)$/;
const asset = async (userId: any, v: unknown) => { const a = await AssetModel.findOne({ _id: id(v, 'The file'), $or: [{ userId }, { builtin: true }] }); if (!a) throw missing('The file'); return a; };
const cache = { headers: { 'Cache-Control': 'private, max-age=3600' }, cacheControl: false };
media.get('/assets/:id/original', route(async (req, res) => { const a = await asset(req.user._id, req.params.id), f = await originalPath(a as any); return void (req.query.download ? res.download(f, a.name) : res.sendFile(f, cache)); }));
media.get('/assets/:id/scenes/:file', route(async (req, res) => { const a = await asset(req.user._id, req.params.id), f = String(req.params.file); if (!/^[\w-]+\.jpg$/.test(f)) throw missing('The picture'); res.sendFile(local(path.posix.join(assetDir(a), 'scenes', f)), cache); }));
media.get('/assets/:id/prep/:file', route(async (req, res) => { const a = await asset(req.user._id, req.params.id), f = String(req.params.file); if (!/^[av]_[\w-]+\.(mp4|webm|png|m4a)$/.test(f)) throw missing('The preview'); res.sendFile(local(`${assetDir(a)}/prep/${f}`), cache); }));
media.get('/assets/:id/:file', route(async (req, res) => { const a = await asset(req.user._id, req.params.id), f = String(req.params.file); if (!FILE.test(f)) throw missing('The file'); res.sendFile(local(`${assetDir(a)}/${f}`), cache); }));
media.get('/exports/:id', route(async (req, res) => {
  const j = await ownJob(req.user._id, id(req.params.id, 'The export')); if (j.status !== 'done') throw missing('The finished video'); const f = await ensureLocal(jobKey(j as any));
  const name = `${j.projectName.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'video'} ${j.width}x${j.height}.${j.ext}`; return void (req.query.download ? res.download(f, name) : res.sendFile(f, cache));
}));
media.get('/exports/:id/thumb', route(async (req, res) => { const j = await ownJob(req.user._id, id(req.params.id, 'The export')); res.sendFile(local(`${jobDir(j)}/thumb.jpg`), cache); }));

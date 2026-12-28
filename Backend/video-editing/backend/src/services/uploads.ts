import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Request } from 'express';
import { Types } from 'mongoose';
import { config } from '../config';
import { HttpError, bad, missing } from '../http';
import { AssetModel } from '../models';
import { FORMATS, kindOf, process as ingestAsset, toAsset } from './assets';
import { send } from './events';
import { freeSpace, local } from './storage';

/** Uploads arrive in pieces and survive a lost connection, a page reload or a restart: the part file on disk is the record of progress. */
interface Meta { id: string; userId: string; projectId: string | null; name: string; size: number; role: string; ext: string; created: number }
const dir = () => local('tmp/uploads'), part = (id: string) => path.join(dir(), `${id}.part`), metaFile = (id: string) => path.join(dir(), `${id}.json`);
const busy = new Set<string>();
const received = async (id: string) => (await fsp.stat(part(id)).catch(() => null))?.size ?? 0;
async function own(userId: unknown, id: string): Promise<Meta> {
  const m: Meta | null = await fsp.readFile(metaFile(id), 'utf8').then(JSON.parse).catch(() => null); if (!m || m.userId !== String(userId)) throw missing('The upload'); return m;
}
export async function begin(userId: unknown, o: { name: string; size: number; projectId: string | null; role: string }) {
  const ext = path.extname(o.name).slice(1).toLowerCase(), kind = kindOf(ext);
  if (!kind) throw bad(`"${o.name}" cannot be used. Supported files: ${Object.values(FORMATS).flat().map((x) => x.toUpperCase()).join(', ')}.`);
  if (['music', 'sfx', 'voiceover'].includes(o.role) && kind === 'image') throw bad('Choose an audio file, or a video to take the sound from.');
  if (o.role === 'logo' && kind !== 'image') throw bad('A logo has to be a picture. PNG with a transparent background works best.');
  if (o.role === 'reference' && kind !== 'video') throw bad('A reference has to be a video, so that its cuts and movement can be studied.');
  if (o.size > config.maxUpload) throw new HttpError(413, `This file is larger than the ${Math.round(config.maxUpload / 1024 ** 3)} GB limit.`);
  await fsp.mkdir(dir(), { recursive: true });
  for (const f of await fsp.readdir(dir())) if (f.endsWith('.json')) {
    const m: Meta | null = await fsp.readFile(path.join(dir(), f), 'utf8').then(JSON.parse).catch(() => null);
    if (m && m.userId === String(userId) && m.name === o.name && m.size === o.size && m.projectId === o.projectId && m.role === o.role && !busy.has(m.id)) return { id: m.id, received: await received(m.id) };
  }
  // The original plus working copies need room.
  if ((await freeSpace()) < o.size * 1.6 + 1024 ** 3) throw new HttpError(507, 'There is not enough free disk space for this file.');
  const m: Meta = { ...o, ext, userId: String(userId), id: String(new Types.ObjectId()), created: Date.now() };
  await fsp.writeFile(metaFile(m.id), JSON.stringify(m)); return { id: m.id, received: 0 };
}
export async function append(userId: unknown, id: string, offset: number, req: Request) {
  const m = await own(userId, id);
  if (busy.has(id)) throw new HttpError(409, 'This upload is already receiving data.');
  busy.add(id);
  try {
    const have = await received(id); if (offset !== have) { req.resume(); return { received: have, asset: null }; }
    let n = have;
    const guard = new Transform({ transform(c, _e, cb) { n += c.length; cb(n > m.size ? new HttpError(400, 'More data arrived than the file contains.') : null, c); } });
    await pipeline(req, guard, fs.createWriteStream(part(id), { flags: 'a' }));
    if (n < m.size) return { received: n, asset: null };
    return { received: n, asset: await finish(m) };
  } finally { busy.delete(id); }
}
async function finish(m: Meta) {
  const kind = kindOf(m.ext)!, key = `users/${m.userId}/assets/${m.id}/original.${m.ext}`, to = local(key);
  await fsp.mkdir(path.dirname(to), { recursive: true }); await fsp.rename(part(m.id), to); await fsp.chmod(to, 0o444).catch(() => {});
  const role = m.role === 'auto' ? (kind === 'audio' ? 'music' : 'footage') : m.role;
  // A video uploaded as music or voiceover is used for its sound.
  const a = await AssetModel.create({ _id: m.id, userId: m.userId, projectId: m.projectId, key, ext: m.ext, name: m.name, kind, role, size: m.size, license: 'Provided by you' } as any);
  await fsp.rm(metaFile(m.id), { force: true }); const asset = toAsset(a as any); send(m.userId, { type: 'asset', asset, projectId: m.projectId }); ingestAsset(m.id); return asset;
}
export async function abandon(userId: unknown, id: string) { await own(userId, id); await fsp.rm(part(id), { force: true }); await fsp.rm(metaFile(id), { force: true }); return { ok: true }; }
/** Drop unfinished uploads nobody returned to for a week. */
export async function sweep() { for (const f of await fsp.readdir(dir()).catch(() => [])) { const p = path.join(dir(), f); if (Date.now() - (await fsp.stat(p)).mtimeMs > 7 * 864e5) await fsp.rm(p, { force: true }); } }

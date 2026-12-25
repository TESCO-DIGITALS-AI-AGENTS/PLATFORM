import fs from 'node:fs/promises';
import path from 'node:path';
import { type Asset, type Prep, type PreparedCopy, type Timeline, prepKey, prepsFor } from '@ave/shared';
import { makePreview, previewExt } from '@ave/video-engine';
import { AssetModel } from '../models';
import { assetDir, originalPath } from './assets';
import { send } from './events';
import { Queue } from './queue';
import { local } from './storage';

/** Small copies for effects a browser cannot play live: reversed, steadied and cut-out footage, and cleaned sound. The export never uses them. */
const queue = new Queue(1), state = new Map<string, PreparedCopy>(), waiting = new Map<string, Set<string>>();
const exists = (f: string) => fs.stat(f).then(() => true, () => false);
const KEEP = 14 * 864e5;

/** Start whatever the preview of this timeline still needs, and say where each copy stands. */
export async function prepare(userId: unknown, t: Timeline, assets: Asset[]): Promise<Record<string, PreparedCopy>> {
  const out: Record<string, PreparedCopy> = {}, preps = prepsFor(t, assets.filter((a) => a.status === 'ready')); if (!preps.length) return out;
  const docs = new Map((await AssetModel.find({ _id: { $in: [...new Set(preps.map((p) => p.assetId))] } }).select('userId slug kind')).map((d) => [String(d._id), d]));
  for (const p of preps) {
    const d = docs.get(p.assetId); if (!d) continue;
    const key = prepKey(p), id = `${p.assetId}/${key}`, still = d.kind === 'image', name = `${key}.${previewExt(p, still)}`, url = `/media/assets/${p.assetId}/prep/${name}`, now = state.get(id);
    const file = local(`${assetDir(d)}/prep/${name}`);
    if (now && now.status !== 'ready') { out[id] = now; if (now.status !== 'failed') follow(id, userId); continue; }
    if (await exists(file)) { out[id] = { status: 'ready', progress: 1, url }; void fs.utimes(file, new Date(), new Date()).catch(() => {}); continue; }
    follow(id, userId); set(id, { status: 'waiting', progress: 0, url: '' }, false); out[id] = state.get(id)!;
    queue.add(id, (signal) => make(id, p, still, url, signal));
  }
  return out;
}
/** Try a failed copy again. */
export function retryPrepared(id: string) { if (state.get(id)?.status === 'failed') state.delete(id); }
const follow = (id: string, userId: unknown) => { const s = waiting.get(id) ?? new Set(); s.add(String(userId)); waiting.set(id, s); };
function set(id: string, copy: PreparedCopy, tell = true) {
  state.set(id, copy); if (!tell) return; const [assetId, key] = id.split('/');
  for (const u of waiting.get(id) ?? []) send(u, { type: 'prepared', assetId, key, copy }); if (copy.status === 'ready' || copy.status === 'failed') waiting.delete(id);
}
async function make(id: string, p: Prep, still: boolean, url: string, signal: AbortSignal) {
  try {
    const a = await AssetModel.findById(p.assetId); if (!a) { state.delete(id); return; }
    set(id, { status: 'working', progress: 0, url: '' }); let last = 0;
    const dir = local(assetDir(a)), proxy = path.join(dir, a.kind === 'video' ? 'proxy.mp4' : a.kind === 'audio' ? 'proxy.m4a' : 'proxy.png');
    await makePreview(p, { file: await originalPath(a), proxy, still }, path.join(dir, 'prep', prepKey(p)), local(`tmp/prep/${p.assetId}_${prepKey(p)}`), { signal, onProgress: (f) => { if (Date.now() - last > 500) { last = Date.now(); set(id, { status: 'working', progress: f, url: '' }); } } });
    set(id, { status: 'ready', progress: 1, url });
  } catch (e) {
    if ((e as Error).name === 'CancelledError') { state.delete(id); return; }
    console.error(`[preview copy] ${id}`, (e as any).detail ?? e);
    set(id, { status: 'failed', progress: 0, url: '', error: (e as Error).name === 'MediaError' ? (e as Error).message : 'The preview of this effect could not be prepared.' });
  }
}
export function cancelPrepared(assetId: string) { for (const id of [...state.keys()]) if (id.startsWith(`${assetId}/`)) { queue.cancel(id); state.delete(id); waiting.delete(id); } }
/** Copies nobody has looked at for two weeks are removed; they are made again when needed. */
export async function prunePrepared() {
  await fs.rm(local('tmp/prep'), { recursive: true, force: true });
  for (const a of await AssetModel.find().select('userId slug')) { const dir = local(`${assetDir(a)}/prep`); for (const f of await fs.readdir(dir).catch(() => [] as string[])) { const s = await fs.stat(path.join(dir, f)).catch(() => null); if (s && Date.now() - s.mtimeMs > KEEP) await fs.rm(path.join(dir, f), { force: true }); } }
}

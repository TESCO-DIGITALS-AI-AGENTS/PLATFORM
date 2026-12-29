import fs from 'node:fs/promises';
import path from 'node:path';
import { type Usage, aiConfigured, describeScenes } from '@ave/agents';
import type { Asset } from '@ave/shared';
import { type Probe, ingest, probe, toMp3, transcribe } from '@ave/video-engine';
import { config } from '../config';
import { AssetModel, type AssetDoc, type Doc, User } from '../models';
import { send } from './events';
import { Queue } from './queue';
import { backUp, cloudEnabled, ensureLocal, local, removeTree } from './storage';

export const FORMATS = { video: ['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v'], audio: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'opus', 'weba', 'mpeg'], image: ['jpg', 'jpeg', 'png', 'webp'] };
export const kindOf = (ext: string) => (Object.keys(FORMATS) as (keyof typeof FORMATS)[]).find((k) => FORMATS[k].includes(ext));
const queue = new Queue(1);
type A = Doc<AssetDoc>;

export const assetDir = (a: { userId: unknown; _id: unknown; slug?: string }) => (a.slug ? `library/${a.slug}` : `users/${a.userId}/assets/${a._id}`);
export function toAsset(a: A | (AssetDoc & { _id: unknown })): Asset {
  const o = ('toObject' in a ? (a as A).toObject() : a) as AssetDoc & { _id: unknown }, base = `/media/assets/${o._id}`;
  const analysis = o.analysis && { ...o.analysis, sprite: o.analysis.sprite && { ...o.analysis.sprite, url: `${base}/sprite.jpg` }, scenes: o.analysis.scenes.map((s) => ({ ...s, thumb: s.thumb ? `${base}/scenes/${s.thumb}` : '' })) };
  return { id: String(o._id), name: o.name, kind: o.kind, role: o.role, status: o.status, error: o.error, stage: o.stage, progress: o.progress, duration: o.duration, width: o.width, height: o.height, fps: o.fps, hasAudio: !!o.hasAudio, codec: o.codec, size: o.size, analysis, transcript: o.transcript, described: o.described, guideId: o.guideId ?? null, tags: o.tags, license: o.license, builtin: o.builtin, projectId: o.projectId ? String(o.projectId) : null, createdAt: o.createdAt?.toISOString() ?? '',
    url: `${base}/original`, proxyUrl: `${base}/proxy.${o.kind === 'video' ? 'mp4' : o.kind === 'audio' ? 'm4a' : 'png'}`, thumbUrl: `${base}/thumb.${o.kind === 'video' ? 'jpg' : 'png'}` };
}
export const originalPath = (a: { key: string; slug?: string; ext: string }) => (a.slug ? Promise.resolve(path.join(config.library, `${a.slug}.${a.ext}`)) : ensureLocal(a.key));
const tell = (a: A) => { if (a.userId) send(a.userId, { type: 'asset', asset: toAsset(a), projectId: a.projectId ? String(a.projectId) : null }); };

/** Show what is being done with a file. An empty stage means nothing. */
export const showStage = (a: A, stage: string, progress: number) => { a.stage = stage; a.progress = progress; tell(a); };

let whenReady: (a: A) => Promise<void> = async () => {};
export const onAssetReady = (fn: typeof whenReady) => { whenReady = fn; };

/** Phones and WhatsApp save sound as .mpeg. Replace such an upload with an MP3, so everything after this works with a common file. */
async function mpegToMp3(a: A, file: string, info: Probe, signal: AbortSignal): Promise<string> {
  if (!info.hasAudio) throw Object.assign(new Error('This MPEG file has no sound in it.'), { name: 'MediaError' });
  if (info.kind === 'video' && !['music', 'sfx', 'voiceover'].includes(a.role)) throw Object.assign(new Error('This MPEG file is a video. Convert it to MP4 and upload it again.'), { name: 'MediaError' });
  showStage(a, 'Converting to MP3', 0);
  const key = a.key.replace(/\.mpeg$/i, '.mp3'), to = local(key), tmp = `${to}.part`;
  await toMp3(file, tmp, info.audioCodec, { signal }); await fs.rename(tmp, to);
  a.key = key; a.ext = 'mp3'; a.name = a.name.replace(/\.mpeg$/i, '.mp3'); await a.save();
  await fs.chmod(file, 0o666).catch(() => {}); await fs.rm(file, { force: true }).catch(() => {});
  return to;
}

export function process(assetId: string, later = false) {
  queue.add(assetId, async (signal) => {
    const a = await AssetModel.findById(assetId); if (!a) return;
    try {
      a.attempts++; a.status = 'processing'; a.error = undefined; a.stage = 'Reading the file'; a.progress = 0; await a.save(); tell(a);
      let file = await originalPath(a), info = await probe(file);
      if (a.ext === 'mpeg') { file = await mpegToMp3(a, file, info, signal); info = await probe(file); }
      if (info.kind !== a.kind && !(info.kind === 'audio' && a.kind === 'video')) throw Object.assign(new Error(`This file contains ${info.kind === 'image' ? 'a picture' : info.kind}, which does not match its name.`), { name: 'MediaError' });
      if (a.role === 'reference' && info.kind !== 'video') throw Object.assign(new Error('This file has no picture, so it cannot be used as a reference video.'), { name: 'MediaError' });
      if (info.kind === 'audio' && a.kind === 'video') { a.kind = 'audio'; if (a.role === 'footage') a.role = 'voiceover'; }
      Object.assign(a, { width: info.width, height: info.height, fps: info.fps, hasAudio: info.hasAudio, codec: info.codec, size: info.size, duration: info.duration });
      let last = 0;
      const r = await ingest(file, local(assetDir(a)), info, a.role === 'reference' ? 'both' : a.role === 'music', (stage, p) => { if (stage !== a.stage || Date.now() - last > 400) { last = Date.now(); a.stage = stage; a.progress = p; tell(a); } }, signal);
      if (!(await AssetModel.exists({ _id: a._id }))) return;
      a.analysis = r.analysis; a.duration = r.duration; a.status = 'ready'; a.stage = ''; a.progress = 1; a.markModified('analysis'); await a.save();
      if (cloudEnabled && !a.slug) a.cloud = await backUp(a.key).catch((e) => { console.error('[cloud]', e); return false; });
      if (a.cloud) await AssetModel.updateOne({ _id: a._id }, { cloud: true });
    } catch (e) {
      if ((e as Error).name === 'CancelledError') return;
      console.error(`[ingest] ${a.name}`, (e as any).detail ?? e);
      a.status = 'failed'; a.error = (e as Error).name === 'MediaError' ? (e as Error).message : 'This file could not be processed.'; await a.save().catch(() => {});
    }
    tell(a); await whenReady(a).catch((e) => console.error('[after ingest]', e));
  }, later);
}
const speech = new Map<string, Promise<void>>();
/** Speech to text, kept with the media so it is only done once. */
export function transcribeAsset(assetId: string, language?: string, signal?: AbortSignal): Promise<void> {
  const busy = speech.get(assetId); if (busy) return busy;
  const run = (async () => {
    const a = await AssetModel.findById(assetId); if (!a) throw new Error('The media was deleted.');
    let last = 0; const show = (p: number) => { if (Date.now() - last > 400) { last = Date.now(); a.stage = 'Transcribing speech'; a.progress = p; tell(a); } };
    show(0);
    try { const t = await transcribe(await originalPath(a), local('tmp/speech'), language, { signal, onProgress: show }); a.transcript = t; await AssetModel.updateOne({ _id: a._id }, { transcript: t }); }
    finally { a.stage = ''; a.progress = 1; tell(a); }
  })().finally(() => speech.delete(assetId));
  speech.set(assetId, run); return run;
}
export async function recordUsage(userId: unknown, usage: Usage[]) {
  for (const u of usage) { const k = `usage.${u.model.replace(/\./g, '_')}`; await User.updateOne({ _id: userId as any }, { $inc: { [`${k}.input`]: u.input, [`${k}.cached`]: u.cached, [`${k}.output`]: u.output } }); }
}
const looking = new Map<string, Promise<void>>();
/** Have the AI log who and what is in every scene. Kept with the media so it is only done once. */
export function describeAsset(assetId: string, signal?: AbortSignal): Promise<void> {
  const busy = looking.get(assetId); if (busy) return busy;
  const run = (async () => {
    const a = await AssetModel.findById(assetId); if (!a || a.described || a.kind === 'audio' || !a.analysis) return;
    const usage: Usage[] = [], show = (p: number) => { a.stage = 'Looking at the pictures'; a.progress = p; tell(a); }; show(0);
    try {
      const notes = await describeScenes(toAsset(a), (f) => fs.readFile(local(f === 'thumb.png' ? `${assetDir(a)}/thumb.png` : `${assetDir(a)}/scenes/${path.basename(f)}`)), signal, (u) => usage.push(u), show);
      if (a.kind === 'image') a.analysis.scenes = [{ index: 0, start: 0, end: 0, thumb: '', motion: 0, sharpness: 1, brightness: 0.5, loudness: 0, score: 0.6, flags: [], highlight: false, focusX: 0.5, focusY: 0.5 }];
      for (const s of a.analysis.scenes) Object.assign(s, notes.get(s.index)); a.described = true;
      await AssetModel.updateOne({ _id: a._id }, { analysis: a.analysis, described: true });
    } finally { a.stage = ''; a.progress = 1; tell(a); await recordUsage(a.userId, usage); }
  })().finally(() => looking.delete(assetId));
  looking.set(assetId, run); return run;
}
const eyes = new Queue(1);
/** Look at new footage in the background. `then` runs once this file is done, also when the AI could not be reached. */
export async function lookLater(a: A, then: () => Promise<void>) {
  const u = await User.findById(a.userId); if (!aiConfigured() || u?.settings.analyseUploads === false || a.status !== 'ready' || a.role !== 'footage' || a.kind === 'audio') return;
  eyes.add(String(a._id), async (signal) => { await describeAsset(String(a._id), signal).catch((e) => console.error('[look]', e.detail || e.message)); await then(); });
}
export const isLooking = (ids: string[]) => ids.some((i) => looking.has(i) || eyes.has(i));
export async function deleteAsset(a: A) { queue.cancel(String(a._id)); eyes.cancel(String(a._id)); await a.deleteOne(); await removeTree(assetDir(a)); }

/** Register the built-in music and effects, and pick up anything that was interrupted by a restart. */
export async function startAssets() {
  const list: { id: string; name: string; role: 'music' | 'sfx'; tags: string[] }[] = JSON.parse(await fs.readFile(path.join(config.library, 'library.json'), 'utf8'));
  for (const x of list) {
    const old = await AssetModel.findOne({ slug: x.id });
    if (!old) await AssetModel.create({ slug: x.id, name: x.name, kind: 'audio', role: x.role, tags: x.tags, builtin: true, ext: 'm4a', key: '', license: 'Composed for this app. Free to use in your videos.' } as any);
    else if (!(await fs.stat(local(`library/${x.id}/proxy.m4a`)).catch(() => null))) await AssetModel.updateOne({ _id: old._id }, { status: 'processing', attempts: 0 });
  }
  for (const a of await AssetModel.find({ status: 'processing' })) {
    if (a.attempts >= 3) { a.status = 'failed'; a.error = 'Processing this file stopped the app more than once. Try converting it to MP4 first.'; await a.save(); } else process(String(a._id), a.builtin);
  }
}

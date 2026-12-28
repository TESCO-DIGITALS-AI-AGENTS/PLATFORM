import { type Usage, aiConfigured, writeStyleGuide } from '@ave/agents';
import { type Asset, type Brief, type StyleGuide, zBrief } from '@ave/shared';
import { MediaError, grabFrame, studyReference } from '@ave/video-engine';
import { Types } from 'mongoose';
import { AssetModel, type AssetDoc, type Doc, Project, type ProjectDoc, User } from '../models';
import { assetDir, originalPath, recordUsage, showStage } from './assets';
import { send } from './events';
import { Queue } from './queue';
import { local } from './storage';

type P = Doc<ProjectDoc>;
export const briefOf = (p: P): Brief => zBrief.parse(p.toObject().brief ?? {});
export const guidesOf = async (userId: unknown): Promise<StyleGuide[]> => (await User.findById(userId))?.toObject().guides ?? [];
/** Tell open pages what is known about the job now. */
export async function tellProject(projectId: unknown) { const p = await Project.findById(projectId); if (p) send(p.userId, { type: 'project', projectId: String(p._id), brief: briefOf(p), guideId: p.guideId ?? null, guides: await guidesOf(p.userId) }); }
/** Add to the brief. Each field is written on its own, so two changes at once do not undo each other. */
export async function learn(projectId: unknown, facts: Partial<Brief>) {
  const known = Object.entries(facts).filter(([k, v]) => k in zBrief.shape && typeof v === 'string'); if (!known.length) return;
  await Project.updateOne({ _id: projectId as any }, { $set: Object.fromEntries(known.map(([k, v]) => [`brief.${k}`, v!.slice(0, 1000)])) }); await tellProject(projectId);
}
export const proxyPath = (a: Pick<AssetDoc, 'kind' | 'userId' | 'slug'> & { _id: unknown }) => local(`${assetDir(a)}/proxy.${a.kind === 'video' ? 'mp4' : a.kind === 'audio' ? 'm4a' : 'png'}`);

/** When to look: closely spaced at the opening to see how text and pictures move, then the middle of the shots, then the ending. */
function moments(seconds: number, shots: { start: number; end: number }[]): number[] {
  const open = [0.05, 0.3, 0.6, 1, 1.5, 2, 2.6, 3.2].filter((t) => t < seconds - 0.05), mid = shots.map((s) => (s.start + s.end) / 2).filter((t) => t > 3.4), step = Math.max(1, mid.length / 12), some = Array.from({ length: Math.min(12, mid.length) }, (_, i) => mid[Math.floor(i * step)]);
  const pairs = some.slice(0, 4).map((t) => t + 0.25), end = [seconds - 1.2, seconds - 0.15].filter((t) => t > 3.4); return [...new Set([...open, ...some, ...pairs, ...end].filter((t) => t >= 0 && t < seconds).map((t) => Math.round(t * 100) / 100))].sort((a, b) => a - b);
}
const busy = new Map<string, Promise<void>>();
/** Measure a reference video and write its style down as rules that can be used again. */
export function studyAsset(assetId: string, signal?: AbortSignal): Promise<void> {
  const now = busy.get(assetId); if (now) return now;
  const run = (async () => {
    const a = await AssetModel.findById(assetId); if (!a || a.guideId || a.status !== 'ready') return; if (a.kind !== 'video') throw new MediaError('A reference has to be a video.');
    const show = (p: number) => showStage(a, 'Studying the editing style', p), usage: Usage[] = []; show(0);
    try {
      const n = a.analysis, proxy = proxyPath(a), s = await studyReference(await originalPath(a), proxy, local('tmp/study'), n && { bpm: n.bpm, beats: n.beats, speech: n.speech ?? [], loudness: n.loudness?.integrated ?? null }, { signal, onProgress: (p) => show(p * 0.6) });
      const frames: { label: string; jpg: Buffer }[] = []; for (const t of moments(s.seconds, s.shots)) { const jpg = await grabFrame(proxy, t, { size: 512, signal }).catch((e) => { if (e.name === 'CancelledError') throw e; return null; }); if (jpg) frames.push({ label: `${t.toFixed(2)}s`, jpg }); } show(0.7);
      const g = await writeStyleGuide(s, frames, { signal, onUsage: (u) => usage.push(u) }), guide: StyleGuide = { ...g, id: String(new Types.ObjectId()), sourceName: a.name, createdAt: new Date().toISOString() };
      await User.updateOne({ _id: a.userId as any }, { $push: { guides: { $each: [guide], $slice: -40 } } }); a.guideId = guide.id; await AssetModel.updateOne({ _id: a._id }, { guideId: guide.id });
      if (a.projectId) { await Project.updateOne({ _id: a.projectId }, { guideId: guide.id }); await tellProject(a.projectId); }
    } finally { showStage(a, '', 1); await recordUsage(a.userId, usage); }
  })().finally(() => busy.delete(assetId));
  busy.set(assetId, run); return run;
}
const later = new Queue(1);
export async function studyLater(a: Doc<AssetDoc>) {
  const u = await User.findById(a.userId); if (a.role !== 'reference' || a.status !== 'ready' || a.guideId || !aiConfigured() || u?.settings.analyseUploads === false) return;
  later.add(String(a._id), async (signal) => { await studyAsset(String(a._id), signal).catch((e) => { if (e.name !== 'CancelledError') console.error('[study]', e.detail || e.message); }); });
}
/** References in this project whose style has not been written down yet. */
export const unstudied = (assets: Asset[], projectId: string) => assets.filter((a) => a.role === 'reference' && a.projectId === projectId && a.status === 'ready' && !a.guideId);
/** Removing a guide lets its reference be studied again, and projects stop following it. */
export async function deleteGuide(userId: unknown, guideId: string) { await User.updateOne({ _id: userId as any }, { $pull: { guides: { id: guideId } } }); await AssetModel.updateMany({ userId: userId as any, guideId }, { guideId: null }); const used = await Project.find({ userId: userId as any, guideId }); for (const p of used) { await Project.updateOne({ _id: p._id }, { guideId: null }); await tellProject(p._id); } }

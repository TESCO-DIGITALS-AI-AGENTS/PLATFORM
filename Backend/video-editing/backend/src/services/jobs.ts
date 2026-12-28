import fs from 'node:fs/promises';
import path from 'node:path';
import { type Usage, aiConfigured, lookAtExport } from '@ave/agents';
import { type ExportSettings, type QualityCheck, type RenderJob, isAudioOnly, layout, zTimeline } from '@ave/shared';
import { checkQuality, extension, ffmpeg, grabFrame, renderTimeline } from '@ave/video-engine';
import type { Types } from 'mongoose';
import { HttpError, missing } from '../http';
import { AssetModel, type Doc, Job, type JobDoc, User } from '../models';
import { assetDir, originalPath, recordUsage, toAsset } from './assets';
import { send } from './events';
import { current, ownProject } from './projects';
import { Queue } from './queue';
import { backUp, freeSpace, local, removeTree } from './storage';

const queue = new Queue(1);
type J = Doc<JobDoc>;
export const jobDir = (j: { userId: unknown; _id: unknown }) => `users/${j.userId}/exports/${j._id}`;
export const jobKey = (j: J) => `${jobDir(j)}/video.${j.ext}`;
export const toJob = (j: J): RenderJob => ({ id: String(j._id), projectId: String(j.projectId), projectName: j.projectName, status: j.status, progress: j.progress, stage: j.stage, error: j.error, settings: j.settings, report: j.report, size: j.size, duration: j.duration, width: j.width, height: j.height, fps: j.fps, ...live.get(String(j._id)), cloud: j.cloud, createdAt: j.createdAt.toISOString(), finishedAt: j.finishedAt?.toISOString(), url: j.status === 'done' ? `/media/exports/${j._id}` : '', thumbUrl: j.status === 'done' ? `/media/exports/${j._id}/thumb` : '' });
/** How far running exports are. It changes too often to save, but a page opened halfway needs it. */
const live = new Map<string, { status: RenderJob['status']; progress: number; stage: string }>();
const tell = (j: J) => { const k = String(j._id); if (j.status === 'rendering' || j.status === 'checking') live.set(k, { status: j.status, progress: j.progress, stage: j.stage }); else live.delete(k); send(j.userId, { type: 'job', job: toJob(j) }); };

export async function startExport(userId: unknown, projectId: string, settings: ExportSettings) {
  const p = await ownProject(userId, projectId), timeline = await current(p); if (!timeline.clips.length) throw new HttpError(400, 'The timeline is empty. Add some footage first.');
  if ((await freeSpace()) < 2 * 1024 ** 3) throw new HttpError(507, 'Less than 2 GB of disk space is left. Free some space before exporting.');
  const length = layout(timeline).duration;
  const j = await Job.create({ userId, projectId, projectName: p.name, settings, timeline, width: settings.width, height: settings.height, fps: settings.fps, duration: settings.maxDuration ? Math.min(settings.maxDuration, length) : length, ext: extension(settings) } as any);
  tell(j); enqueue(String(j._id)); return toJob(j);
}
function enqueue(jobId: string) {
  queue.add(jobId, async (signal) => {
    const j = (await Job.findById(jobId)) as J | null; if (!j || j.status === 'cancelled') return;
    const work = local(`tmp/render/${j._id}`);
    try {
      j.attempts++; j.status = 'rendering'; j.stage = 'Starting'; j.progress = 0; await j.save(); tell(j);
      j.timeline = zTimeline.parse(j.toObject().timeline);
      const ids = new Set([...j.timeline.clips.flatMap((c) => [c.assetId, c.card?.logoAssetId, c.background.imageAssetId]), ...j.timeline.overlays.map((o) => o.assetId), ...j.timeline.audio.map((a) => a.assetId)].filter(Boolean) as string[]);
      const docs = await AssetModel.find({ _id: { $in: [...ids] }, $or: [{ userId: j.userId }, { builtin: true }] }), files = new Map(await Promise.all(docs.map(async (d) => [String(d._id), await originalPath(d)] as const)));
      const small = new Map(docs.map((d) => [String(d._id), local(`${assetDir(d)}/proxy.${d.kind === 'video' ? 'mp4' : d.kind === 'audio' ? 'm4a' : 'png'}`)]));
      const out = local(jobKey(j)); let last = 0;
      const r = await renderTimeline({ timeline: j.timeline, settings: j.settings, assets: docs.map(toAsset), workDir: work, output: out, signal,
        original: (id) => { const f = files.get(id); if (!f) throw Object.assign(new Error('A media file used in this edit has been deleted. Remove it from the timeline and export again.'), { name: 'MediaError' }); return f; }, proxy: (id) => small.get(id) ?? files.get(id)!,
        onProgress: (f, stage) => { if (Date.now() - last > 300 || stage !== j.stage) { last = Date.now(); j.progress = f * 0.95; j.stage = stage; tell(j); } } });
      j.status = 'checking'; j.stage = 'Checking quality'; j.progress = 0.96; tell(j);
      const owner = await User.findById(j.userId), used = docs.map(toAsset); j.report = await checkQuality(out, { ...r, assets: used, logoId: owner?.brand.logoAssetId }, signal);
      if (!isAudioOnly(j.settings) && j.settings.quality !== 'draft' && aiConfigured() && owner?.settings?.checkExports !== false) { j.stage = 'Looking at the finished video'; j.progress = 0.98; tell(j); j.report.checks.push(...(await look(out, j, r.duration, owner?.brand.name ?? '', signal))); }
      j.duration = r.duration; j.size = (await fs.stat(out)).size;
      await ffmpeg([...(isAudioOnly(j.settings) ? ['-i', out, '-filter_complex', '[0:a:0]aformat=channel_layouts=mono,showwavespic=s=480x270:colors=0xe5484d', '-frames:v', '1'] : ['-ss', String(r.duration * 0.35), '-i', out, '-frames:v', '1', '-vf', 'scale=480:480:force_original_aspect_ratio=decrease']), path.join(path.dirname(out), 'thumb.jpg')], { signal });
      j.cloud = await backUp(jobKey(j)).catch((e) => { console.error('[cloud]', e); return false; });
      j.status = 'done'; j.stage = 'Finished'; j.progress = 1; j.finishedAt = new Date();
    } catch (e) {
      const cancelled = (e as Error).name === 'CancelledError'; if (!cancelled) console.error('[render]', (e as any).detail || e);
      j.status = cancelled ? 'cancelled' : 'failed'; j.stage = cancelled ? 'Cancelled' : 'Failed'; j.detail = String((e as any).detail ?? e).slice(0, 4000); j.finishedAt = new Date();
      if (!cancelled) j.error = (e as Error).name === 'MediaError' ? (e as Error).message : 'The video could not be rendered. Try again, or export at a lower resolution.';
      await fs.rm(local(jobKey(j)), { force: true }).catch(() => {});
    }
    live.delete(jobId); if (await Job.exists({ _id: j._id })) { await j.save(); tell(j); }
  });
}
/** Watch the finished file the way an editor does before sending it. A problem with the AI service never spoils the export. */
async function look(file: string, j: J, seconds: number, brand: string, signal: AbortSignal): Promise<QualityCheck[]> {
  const t = j.timeline, usage: Usage[] = [], key = [...t.texts.filter((x) => !x.hidden).map((x) => x.start + x.duration * 0.6), ...layout(t).clips.map((c) => (c.from + c.frames * 0.6) / t.fps), seconds - 0.2].filter((s) => s >= 0 && s < seconds).sort((a, b) => a - b), times = [...new Set(key.map((s) => Math.round(s * 10) / 10))], step = Math.max(1, times.length / 14);
  try {
    const frames: { label: string; jpg: Buffer }[] = []; for (let i = 0; Math.floor(i) < times.length; i += step) { const s = times[Math.floor(i)]; frames.push({ label: `${s.toFixed(1)}s`, jpg: await grabFrame(file, s, { size: 768, signal }) }); }
    return await lookAtExport(frames, t, brand, { signal, onUsage: (u) => usage.push(u) });
  } catch (e) { if ((e as Error).name === 'CancelledError' || signal.aborted) throw Object.assign(new Error('Cancelled'), { name: 'CancelledError' }); console.error('[look]', (e as any).detail || e); return [{ name: 'Spelling and picture', status: 'warn', detail: `Not checked by the AI this time. ${(e as Error).name === 'AIError' ? (e as Error).message : ''}`.trim() }]; }
  finally { await recordUsage(j.userId, usage); }
}
export async function ownJob(userId: unknown, jobId: string) { const j = await Job.findOne({ _id: jobId, userId: userId as Types.ObjectId }); if (!j) throw missing('The export'); return j; }
export async function cancelJob(userId: unknown, jobId: string) { const j = await ownJob(userId, jobId); if (queue.cancel(jobId) === 'waiting') { j.status = 'cancelled'; j.stage = 'Cancelled'; await j.save(); tell(j); } return toJob(j); }
export async function retryJob(userId: unknown, jobId: string) { const j = await ownJob(userId, jobId); if (!['failed', 'cancelled'].includes(j.status)) throw new HttpError(409, 'Only a failed or cancelled export can be retried.'); Object.assign(j, { status: 'queued', stage: 'Waiting', progress: 0, error: undefined, attempts: 0 }); await j.save(); tell(j); enqueue(jobId); return toJob(j); }
export async function deleteJob(userId: unknown, jobId: string) { const j = await ownJob(userId, jobId); queue.cancel(jobId); await j.deleteOne(); await removeTree(jobDir(j)); return { ok: true }; }
export async function recoverJobs() {
  for (const j of await Job.find({ status: { $in: ['queued', 'rendering', 'checking'] } }).sort({ createdAt: 1 })) {
    if (j.attempts >= 2) { j.status = 'failed'; j.stage = 'Failed'; j.error = 'The app stopped twice while rendering this. Try a lower resolution.'; await j.save(); } else { j.status = 'queued'; await j.save(); enqueue(String(j._id)); }
  }
}

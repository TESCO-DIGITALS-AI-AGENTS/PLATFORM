import { type Asset, type OpContext, type Timeline, zTimeline, TEMPLATES, FORMATS, applyOp, emptyTimeline, layout, styleById } from '@ave/shared';
import { HttpError, missing } from '../http';
import type { Types } from 'mongoose';
import { AssetModel, type AssetDoc, type Doc, Project, type ProjectDoc, Revision, User } from '../models';
import { toAsset, transcribeAsset } from './assets';
import { send } from './events';
import { prepare } from './prepared';

type P = Doc<ProjectDoc>;
const locks = new Map<string, Promise<unknown>>();
/** Edits to one project happen strictly one after another. */
export function locked<T>(projectId: string, fn: () => Promise<T>): Promise<T> {
  const run = (locks.get(projectId) ?? Promise.resolve()).catch(() => {}).then(fn); locks.set(projectId, run);
  void run.catch(() => {}).finally(() => { if (locks.get(projectId) === run) locks.delete(projectId); }); return run;
}
export async function ownProject(userId: unknown, projectId: string): Promise<P> { const p = await Project.findOne({ _id: projectId, userId: userId as Types.ObjectId }); if (!p) throw missing('The project'); return p; }
/** Media a project can use: its own, the person's library, and the built-in library. */
export async function mediaFor(p: P): Promise<Asset[]> {
  const list = await AssetModel.find({ $or: [{ userId: p.userId, projectId: { $in: [p._id, null] } }, { builtin: true }] }).sort({ createdAt: 1 }).lean<(AssetDoc & { _id: unknown })[]>(); return list.map(toAsset);
}
export async function contextFor(p: P): Promise<OpContext> { const [assets, u] = await Promise.all([mediaFor(p), User.findById(p.userId)]); return { assets, brand: u!.brand }; }
/** Projects saved by older versions get the newer fields filled in here. */
export async function current(p: P): Promise<Timeline> { return zTimeline.parse((await Revision.findOne({ projectId: p._id, index: p.head }).lean())!.timeline); }

async function announce(p: P, label: string) {
  const timeline = await current(p), last = await Revision.findOne({ projectId: p._id }).sort({ index: -1 }).select('index');
  const e = { type: 'timeline' as const, projectId: String(p._id), revision: p.head, timeline, canUndo: p.head > 0, canRedo: last!.index > p.head, label }; send(p.userId, e); void mediaFor(p).then((assets) => prepare(p.userId, timeline, assets)).then((c) => { for (const [k, copy] of Object.entries(c)) { const [assetId, key] = k.split('/'); send(p.userId, { type: 'prepared', assetId, key, copy }); } }).catch((x) => console.error('[prepare]', x)); return e;
}
export async function commit(p: P, timeline: Timeline, label: string, source: 'user' | 'ai' | 'system') {
  await Revision.deleteMany({ projectId: p._id, index: { $gt: p.head } });
  await Revision.create({ projectId: p._id, index: p.head + 1, label: label.slice(0, 200), source, timeline });
  p.head++; await p.save(); return announce(p, label);
}
export const applyOps = (userId: unknown, projectId: string, ops: { op: string; input: unknown }[], label?: string) => locked(projectId, async () => {
  const p = await ownProject(userId, projectId), ctx = await contextFor(p); let t = await current(p); const said: string[] = [];
  for (const o of ops) { const r = applyOp(t, o.op, o.input, ctx); t = r.timeline; said.push(r.message); }
  if (p.recipe && !p.recipe.done) { p.recipe = { ...p.recipe, done: true }; p.markModified('recipe'); }
  return commit(p, t, label ?? said.join(', '), 'user');
});
export const step = (userId: unknown, projectId: string, to: 'undo' | 'redo' | number) => locked(projectId, async () => {
  const p = await ownProject(userId, projectId), want = to === 'undo' ? p.head - 1 : to === 'redo' ? p.head + 1 : to;
  const r = await Revision.findOne({ projectId: p._id, index: want }); if (!r) throw new HttpError(409, to === 'redo' ? 'There is nothing to redo.' : 'There is nothing to undo.');
  p.head = want; await p.save(); return announce(p, r.label);
});
export async function createProject(userId: unknown, o: { name: string; format: keyof typeof FORMATS | 'auto' | 'custom'; width?: number; height?: number; fps: number; recipe: ProjectDoc['recipe'] }) {
  const f = o.format === 'auto' ? FORMATS.youtube : o.format === 'custom' ? { width: o.width!, height: o.height! } : FORMATS[o.format];
  const p = await Project.create({ userId, name: o.name, autoFormat: o.format === 'auto', recipe: o.recipe } as any);
  await Revision.create({ projectId: p._id, index: 0, label: 'New project', source: 'system', timeline: emptyTimeline(Math.round(f.width / 2) * 2, Math.round(f.height / 2) * 2, o.fps) }); return p;
}

/** New footage lands on the timeline by itself until the first real edit; then it waits in the media panel. */
export async function footageReady(a: Doc<AssetDoc>) {
  if (!a.projectId) return;
  await locked(String(a.projectId), async () => {
    const p = await Project.findById(a.projectId); if (!p) return;
    if (a.status === 'ready' && a.role === 'footage' && a.kind !== 'audio' && (!p.recipe || p.recipe.done) && !(await Revision.exists({ projectId: p._id, source: { $ne: 'system' } }))) {
      const ctx = await contextFor(p); let t = await current(p);
      if (!t.clips.length && p.autoFormat && a.kind === 'video') t = applyOp(t, 'set_format', a.height > a.width ? { format: 'reel' } : a.height === a.width ? { format: 'post' } : { format: 'youtube' }, ctx).timeline;
      const r = applyOp(t, 'add_clip', { assetId: String(a._id) }, ctx); await commit(p, r.timeline, r.message, 'system');
    }
  });
  await runRecipe(String(a.projectId));
}
const cooking = new Set<string>();
/** First cut from a style or template, once every upload has been analysed. Needs no AI key. */
export async function runRecipe(projectId: string) {
  const p0 = await Project.findById(projectId);
  if (!p0?.recipe?.started || p0.recipe.done || cooking.has(projectId) || (await AssetModel.exists({ projectId, status: 'processing' }))) return;
  cooking.add(projectId);
  try {
    if (p0.recipe.subtitles) for (const a of await AssetModel.find({ projectId, kind: 'video', hasAudio: true, status: 'ready', transcript: null })) await transcribeAsset(String(a._id)).catch((e) => console.error('[recipe] speech', e));
    await locked(projectId, async () => {
      const p = await Project.findById(projectId); if (!p?.recipe || p.recipe.done) return;
      const r = p.recipe, style = styleById(r.styleId)!, tpl = TEMPLATES.find((x) => x.id === r.templateId), ctx = await contextFor(p); let error = '';
      let t = await current(p); const run = (op: string, input: unknown) => { t = applyOp(t, op, input, ctx).timeline; };
      try {
        const own = ctx.assets.filter((a) => a.projectId === projectId && a.role === 'footage' && a.kind !== 'audio' && a.status === 'ready'); if (!own.length) throw new Error('None of the uploaded files could be used.');
        const first = own.find((a) => a.kind === 'video') ?? own[0];
        if (p.autoFormat) run('set_format', { format: style.format ?? (first.height > first.width ? 'reel' : 'youtube') });
        run('add_clip', { assetId: first.id });
        if (tpl?.endCard && ctx.brand.name) run('add_brand_card', { position: 'end', style: style.card, duration: Math.min(3, r.seconds / 4) });
        if (r.music) { const m = ctx.assets.find((a) => a.role === 'music' && a.projectId === projectId && a.status === 'ready') ?? style.music.map((k) => ctx.assets.find((a) => a.role === 'music' && a.builtin && a.status === 'ready' && a.tags.includes(k))).find(Boolean); if (m) run('add_audio', { assetId: m.id, kind: 'music', volume: style.musicVolume }); }
        run('auto_edit', { styleId: r.styleId, seconds: r.seconds });
        const words = (tpl?.intro ?? '').replace('{brand}', ctx.brand.name).replace('{tagline}', ctx.brand.tagline).trim(), len = layout(t).duration;
        if (words) run('add_text', { text: words, start: 0.3, duration: Math.min(3, len * 0.3), size: 0.1 });
        if (r.subtitles && ctx.assets.some((a) => a.projectId === projectId && a.transcript?.segments.length)) { if (style.footageVolume < 0.5) run('set_clip_audio', { clips: 'all', volume: 1 }); run('set_subtitles', { enabled: true, style: style.subtitles }); }
      } catch (e) { error = (e as Error).message; }
      p.recipe = { ...r, done: true, error }; p.markModified('recipe');
      if (error) { await p.save(); await announce(p, `The automatic edit stopped: ${error}`); } else await commit(p, t, `Automatic ${tpl?.name ?? style.name} edit`, 'system');
    });
  } finally { cooking.delete(projectId); }
}

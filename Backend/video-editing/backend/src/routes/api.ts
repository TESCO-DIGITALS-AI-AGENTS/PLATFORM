import fs from 'node:fs/promises';
import path from 'node:path';
import { aiConfigured, models } from '@ave/agents';
import { type EditPlan, CARD_STYLES, clipTimeToSource, cutListCsv, edl, editGuide, srt, zBrief, zStyleGuide, STYLES, FONTS, FORMATS, STYLE_IDS, TEMPLATES, layout } from '@ave/shared';
import { engineStatus, extractAudio, matchSound, trackObject } from '@ave/video-engine';
import { Router } from 'express';
import { z } from 'zod';
import { auth, bad, HttpError, body, id, missing, route } from '../http';
import { AssetModel, Chat, Job, Project, Revision, User } from '../models';
import { assetDir, deleteAsset, describeAsset, originalPath, process as ingestAsset, toAsset, transcribeAsset } from '../services/assets';
import { answerQuestions, ask, chooseDirection, decide, decidePlan, stopChat, toChat } from '../services/chat';
import { cancelJob, deleteJob, retryJob, startExport, toJob } from '../services/jobs';
import { applyOps, createProject, current, locked, mediaFor, ownProject, runRecipe, step } from '../services/projects';
import { cancelPrepared, prepare, retryPrepared } from '../services/prepared';
import { briefOf, deleteGuide, guidesOf, learn, proxyPath, studyAsset, tellProject } from '../services/references';
import { cloudCheck, cloudEnabled, folderSize, freeSpace, local } from '../services/storage';
import { abandon, append, begin } from '../services/uploads';
import { publicUser } from './auth';

export const api = Router();
api.use(auth);
const ownAsset = async (userId: any, v: unknown) => { const a = await AssetModel.findOne({ _id: id(v, 'The file'), userId }); if (!a) throw missing('The file'); return a; };

api.get('/status', route(async (req) => ({ engine: engineStatus(), ai: { configured: aiConfigured(), ...models() }, storage: { driver: cloudEnabled ? 's3' : 'local', cloud: await cloudCheck(), used: await folderSize(local(`users/${req.user._id}`)), free: await freeSpace() } })));

// Projects
api.get('/projects', route(async (req) => {
  const list = await Project.find({ userId: req.user._id }).sort({ updatedAt: -1 });
  return Promise.all(list.map(async (p) => {
    const [t, own] = await Promise.all([current(p), AssetModel.find({ projectId: p._id }).select('kind role status createdAt').sort({ createdAt: 1 })]);
    const face = t.clips.find((c) => c.assetId)?.assetId ?? own.find((a) => a.kind !== 'audio' && a.status === 'ready')?._id; const kind = own.find((a) => String(a._id) === String(face))?.kind;
    return { id: String(p._id), name: p.name, width: t.width, height: t.height, duration: layout(t).duration, clips: t.clips.length, media: own.length, styleId: t.styleId, thumbUrl: face && kind ? `/media/assets/${face}/thumb.${kind === 'video' ? 'jpg' : 'png'}` : '', updatedAt: p.updatedAt, createdAt: p.createdAt };
  }));
}));
const zCreate = z.object({
  name: z.string().trim().min(1, 'Give the project a name.').max(120), format: z.enum(['auto', 'custom', ...(Object.keys(FORMATS) as (keyof typeof FORMATS)[])]).default('auto'),
  width: z.number().int().min(64).max(4096).optional(), height: z.number().int().min(64).max(4096).optional(), fps: z.union([z.literal(24), z.literal(25), z.literal(30), z.literal(50), z.literal(60)]).default(30),
  styleId: z.enum(STYLE_IDS).nullable().default(null), templateId: z.string().nullable().default(null), seconds: z.number().min(3).max(600).default(30), music: z.boolean().default(true), subtitles: z.boolean().default(false),
});
api.post('/projects', route(async (req) => {
  const b = body(zCreate, req.body); if (b.format === 'custom' && !(b.width && b.height)) throw bad('Enter a width and height.');
  const tpl = TEMPLATES.find((t) => t.id === b.templateId), styleId = tpl?.styleId ?? b.styleId;
  const p = await createProject(req.user._id, { ...b, format: tpl && b.format === 'auto' ? tpl.format : b.format, recipe: styleId ? { styleId, seconds: b.seconds, templateId: tpl?.id ?? null, music: b.music, subtitles: b.subtitles, started: false, done: false } : null });
  return { id: String(p._id) };
}));
api.get('/projects/:id', route(async (req) => {
  const p = await ownProject(req.user._id, id(req.params.id, 'The project')), last = await Revision.findOne({ projectId: p._id }).sort({ index: -1 }).select('index');
  const timeline = await current(p), assets = await mediaFor(p);
  return { id: String(p._id), name: p.name, recipe: p.recipe, brief: briefOf(p), guideId: p.guideId ?? null, guides: await guidesOf(req.user._id), prepared: await prepare(req.user._id, timeline, assets), revision: p.head, canUndo: p.head > 0, canRedo: last!.index > p.head, timeline, assets, chat: (await Chat.find({ projectId: p._id }).sort({ createdAt: -1 }).limit(100)).reverse().map(toChat) };
}));
api.patch('/projects/:id', route(async (req) => { const p = await ownProject(req.user._id, id(req.params.id)); p.name = body(z.object({ name: z.string().trim().min(1).max(120) }), req.body).name; await p.save(); return { name: p.name }; }));
/** Removes the project and its uploads. Finished exports stay in Export History. */
api.delete('/projects/:id', route(async (req) => {
  const p = await ownProject(req.user._id, id(req.params.id)); if (await Job.exists({ projectId: p._id, status: { $in: ['queued', 'rendering', 'checking'] } })) throw new HttpError(409, 'This project is being exported. Cancel the export first.');
  stopChat(String(p._id));
  return locked(String(p._id), async () => { for (const a of await AssetModel.find({ projectId: p._id })) { cancelPrepared(String(a._id)); await deleteAsset(a as any); } await Revision.deleteMany({ projectId: p._id }); await Chat.deleteMany({ projectId: p._id }); await p.deleteOne(); return { ok: true }; });
}));
api.post('/projects/:id/start', route(async (req) => { const p = await ownProject(req.user._id, id(req.params.id)); if (p.recipe && !p.recipe.done) { p.recipe = { ...p.recipe, started: true }; p.markModified('recipe'); await p.save(); void runRecipe(String(p._id)).catch((e) => console.error('[recipe]', e)); } return { ok: true }; }));
api.post('/projects/:id/ops', route((req) => { const b = body(z.object({ ops: z.array(z.object({ op: z.string(), input: z.unknown() })).min(1).max(100), label: z.string().max(200).optional() }), req.body); return applyOps(req.user._id, id(req.params.id), b.ops, b.label); }));
api.post('/projects/:id/undo', route((req) => step(req.user._id, id(req.params.id), 'undo')));
api.post('/projects/:id/redo', route((req) => step(req.user._id, id(req.params.id), 'redo')));
api.post('/projects/:id/goto', route((req) => step(req.user._id, id(req.params.id), body(z.object({ index: z.number().int().min(0) }), req.body).index)));
api.get('/projects/:id/history', route(async (req) => { const p = await ownProject(req.user._id, id(req.params.id)); return { head: p.head, items: (await Revision.find({ projectId: p._id }).sort({ index: -1 }).limit(300).select('index label source createdAt')).map((r) => ({ index: r.index, label: r.label, source: r.source, createdAt: r.createdAt })) }; }));

api.post('/projects/:id/prepared/retry', route(async (req) => { const p = await ownProject(req.user._id, id(req.params.id)), b = body(z.object({ key: z.string().max(200) }), req.body); retryPrepared(b.key); return { prepared: await prepare(req.user._id, await current(p), await mediaFor(p)) }; }));
/** Line up a separate sound recording with a clip and use it instead of the camera sound. */
api.post('/projects/:id/sync-audio', route(async (req) => {
  const b = body(z.object({ clipId: z.string(), assetId: z.string() }), req.body), p = await ownProject(req.user._id, id(req.params.id)), clip = (await current(p)).clips.find((c) => c.id === b.clipId);
  if (!clip?.assetId || clip.kind !== 'video') throw bad('Select a video clip first.');
  const [v, r] = await Promise.all([ownAsset(req.user._id, clip.assetId), ownAsset(req.user._id, b.assetId)]); if (!v.hasAudio || !r.hasAudio) throw bad('Both files need sound to be lined up.');
  return applyOps(req.user._id, String(p._id), [{ op: 'attach_recording', input: { ...b, offset: await matchSound(await originalPath(v), await originalPath(r), local('tmp/sync')) } }]);
}));

/** What the video is for, and the style it follows. */
api.put('/projects/:id/brief', route(async (req) => {
  const p = await ownProject(req.user._id, id(req.params.id)), b = body(z.object({ brief: zBrief.partial().optional(), guideId: z.string().nullable().optional() }), req.body);
  if (b.guideId !== undefined) { if (b.guideId && !(await guidesOf(req.user._id)).some((g) => g.id === b.guideId)) throw missing('That style guide'); await Project.updateOne({ _id: p._id }, { guideId: b.guideId }); await tellProject(p._id); }
  const said = Object.keys((req.body?.brief ?? {}) as object); if (b.brief) await learn(p._id, Object.fromEntries(Object.entries(b.brief).filter(([k]) => said.includes(k)))); return { ok: true };
}));
/** Follow something the user pointed at in the picture. */
api.post('/projects/:id/track', route(async (req) => {
  const part = z.number().min(0).max(1), b = body(z.object({ clipId: z.string(), at: z.number().min(0), box: z.object({ x: part, y: part, w: z.number().min(0.01).max(1), h: z.number().min(0.01).max(1) }), use: z.enum(['blur', 'spotlight', 'attach', 'camera']), itemId: z.string().optional(), offsetX: z.number().min(-1).max(1).optional(), offsetY: z.number().min(-1).max(1).optional(), grow: z.boolean().optional(), amount: part.optional(), zoom: z.number().min(1).max(4).optional() }), req.body);
  const p = await ownProject(req.user._id, id(req.params.id)), t = await current(p), placed = layout(t).clips.find((x) => x.clip.id === b.clipId), c = placed?.clip; if (!placed || !c?.assetId || c.kind !== 'video') throw bad('Select a video clip first.'); if (c.stabilize) throw bad('This clip is steadied, which moves its picture. Turn steadying off before following something in it.');
  const local = b.at - placed.from / t.fps; if (local < 0 || local > placed.frames / t.fps) throw bad('Move the playhead onto that clip first.');
  const r = await trackObject(proxyPath(await ownAsset(req.user._id, c.assetId)), { start: c.start, end: c.end }, clipTimeToSource(c, local), b.box), { at: _at, box: _box, ...use } = b;
  return { ...(await applyOps(req.user._id, String(p._id), [{ op: 'follow_track', input: { ...use, points: r.points } }])), lost: r.lost };
}));
/** The edit written down for other programs. */
api.get('/projects/:id/files/:file', route(async (req, res) => {
  const p = await ownProject(req.user._id, id(req.params.id)), t = await current(p), assets = await mediaFor(p); if (!t.clips.length) throw bad('The timeline is empty.');
  const make: Record<string, () => string> = { 'cuts.csv': () => cutListCsv(t, assets), 'cuts.edl': () => edl(t, assets, p.name), 'captions.srt': () => { const s = srt(t); if (!s) throw bad('This video has no captions. Turn subtitles on first.'); return s; }, 'guide.md': () => editGuide(t, assets, p.name) }, file = String(req.params.file); if (!Object.hasOwn(make, file)) throw missing('That file');
  const text = make[file](); res.attachment(`${p.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'video'} ${file}`); res.type({ csv: 'text/csv', edl: 'text/plain', srt: 'application/x-subrip', md: 'text/markdown' }[file.split('.')[1]]!); res.send(text);
}));
api.patch('/guides/:gid', route(async (req) => {
  const b = body(zStyleGuide.pick({ name: true, points: true }).partial(), req.body), g = (await guidesOf(req.user._id)).find((x) => x.id === req.params.gid); if (!g) throw missing('That style guide');
  await User.updateOne({ _id: req.user._id, 'guides.id': g.id }, { $set: { 'guides.$': { ...g, ...(b.name?.trim() ? { name: b.name.trim() } : {}), ...(b.points ? { points: b.points.map((x) => x.trim()).filter(Boolean) } : {}) } } }); return { guides: await guidesOf(req.user._id) };
}));
api.delete('/guides/:gid', route(async (req) => { await deleteGuide(req.user._id, String(req.params.gid)); return { guides: await guidesOf(req.user._id) }; }));

// Assistant
const needAi = () => { if (!aiConfigured()) throw new HttpError(503, 'The AI assistant needs an Anthropic API key. Add ANTHROPIC_API_KEY to the .env file and restart the app.'); };
api.post('/projects/:id/chat', route((req) => { const { text } = body(z.object({ text: z.string().trim().min(1, 'Write what you would like to change.').max(4000) }), req.body); if (!aiConfigured()) throw new HttpError(503, 'The AI assistant needs an Anthropic API key. Add ANTHROPIC_API_KEY to the .env file and restart the app.'); return ask(req.user, id(req.params.id), text); }));
api.post('/projects/:id/chat/stop', route(async (req) => { await ownProject(req.user._id, id(req.params.id)); return stopChat(String(req.params.id)); }));
const zPlan = z.object({ summary: z.string().max(1000), styleId: z.enum(STYLES.map((s) => s.id) as [string, ...string[]]).nullable().default(null), seconds: z.number().min(1).max(3600).nullable().default(null), shots: z.array(z.object({ assetId: z.string(), start: z.number().min(0), end: z.number().min(0), why: z.string().max(200) })).max(60).default([]), limits: z.array(z.string()).default([]), hooks: z.array(z.string().max(200)).max(5).optional(),
  steps: z.array(z.object({ agent: z.enum(['analysis', 'scene', 'audio', 'text']), task: z.string().trim().min(1, 'Every step needs a description.').max(2000) })).min(1, 'Keep at least one step.').max(12) });
api.post('/projects/:id/chat/:mid/plan', route((req) => { const b = body(z.object({ approve: z.boolean(), plan: zPlan.optional() }), req.body), plan = b.plan && ({ ...b.plan, steps: b.plan.steps.map((s) => ({ ...s, status: s.agent === 'analysis' ? 'done' : 'pending', ops: [] })) } as EditPlan); return decidePlan(req.user, id(req.params.id), id(req.params.mid, 'That plan'), b.approve, plan); }));
api.post('/projects/:id/chat/:mid/answers', route((req) => { needAi(); return answerQuestions(req.user, id(req.params.id), id(req.params.mid, 'Those questions'), body(z.object({ answers: z.record(z.string(), z.string().max(1000)) }), req.body).answers); }));
api.post('/projects/:id/chat/:mid/direction', route((req) => { needAi(); const b = body(z.object({ index: z.number().int().min(0).max(2), note: z.string().trim().max(1000).default('') }), req.body); return chooseDirection(req.user, id(req.params.id), id(req.params.mid, 'Those directions'), b.index, b.note); }));
api.post('/projects/:id/chat/:mid', route((req) => decide(req.user._id, id(req.params.id), id(req.params.mid, 'That proposal'), body(z.object({ apply: z.boolean() }), req.body).apply)));

// Uploads and media
api.post('/uploads', route(async (req) => {
  const b = body(z.object({ name: z.string().min(1).max(255), size: z.number().int().min(1, 'This file is empty.'), projectId: z.string().nullable().default(null), role: z.enum(['auto', 'footage', 'music', 'sfx', 'voiceover', 'logo', 'image', 'reference']).default('auto') }), req.body);
  if (b.projectId) await ownProject(req.user._id, id(b.projectId, 'The project')); return begin(req.user._id, { ...b, name: path.basename(b.name) });
}));
api.put('/uploads/:id', route((req) => append(req.user._id, id(req.params.id, 'The upload'), Number(req.query.offset) || 0, req)));
api.delete('/uploads/:id', route((req) => abandon(req.user._id, id(req.params.id, 'The upload'))));
api.get('/library', route(async (req) => (await AssetModel.find({ $or: [{ userId: req.user._id, projectId: null }, { builtin: true }] }).sort({ builtin: 1, createdAt: -1 })).map((a) => toAsset(a as any))));
api.patch('/assets/:id', route(async (req) => { const a = await ownAsset(req.user._id, req.params.id), b = body(z.object({ name: z.string().trim().min(1).max(200).optional(), tags: z.array(z.string().trim().min(1).max(30)).max(12).optional() }), req.body); Object.assign(a, b); await a.save(); return toAsset(a as any); }));
api.delete('/assets/:id', route(async (req) => {
  const a = await ownAsset(req.user._id, req.params.id), key = String(a._id);
  for (const p of await Project.find(a.projectId ? { _id: a.projectId } : { userId: req.user._id })) if (JSON.stringify(await current(p)).includes(key)) throw new HttpError(409, `"${a.name}" is used in the project "${p.name}". Take it off the timeline first.`);
  if (req.user.brand.logoAssetId === key) { req.user.brand = { ...req.user.brand, logoAssetId: null }; req.user.markModified('brand'); await req.user.save(); }
  cancelPrepared(key); await deleteAsset(a as any); return { ok: true };
}));
api.post('/assets/:id/retry', route(async (req) => { const a = await ownAsset(req.user._id, req.params.id); if (a.status !== 'failed') throw new HttpError(409, 'This file has already been processed.'); a.attempts = 0; a.status = 'processing'; await a.save(); ingestAsset(String(a._id)); return toAsset(a as any); }));
api.post('/assets/:id/transcribe', route(async (req) => { const a = await ownAsset(req.user._id, req.params.id), b = body(z.object({ language: z.string().regex(/^[a-z]{2,3}$/).optional() }), req.body ?? {}); if (!a.hasAudio) throw bad('This file has no sound to transcribe.'); await transcribeAsset(String(a._id), b.language); return toAsset((await AssetModel.findById(a._id)) as any); }));
/** Have the AI look at a file now, for when that is not done automatically. */
api.post('/assets/:id/describe', route(async (req) => { const a = await ownAsset(req.user._id, req.params.id); if (a.status !== 'ready' || a.kind === 'audio') throw bad('Only finished videos and photos can be looked at.'); if (!aiConfigured()) throw new HttpError(503, 'This needs an Anthropic API key. Add ANTHROPIC_API_KEY to the .env file and restart the app.'); await describeAsset(String(a._id)); return toAsset((await ownAsset(req.user._id, req.params.id)) as any); }));
/** Study a reference video now. */
api.post('/assets/:id/study', route(async (req) => { const a = await ownAsset(req.user._id, req.params.id); if (a.role !== 'reference') throw bad('Only reference videos are studied.'); needAi(); await studyAsset(String(a._id)); return toAsset((await ownAsset(req.user._id, req.params.id)) as any); }));
api.get('/assets/:id/audio', route(async (req, res) => {
  const a = await ownAsset(req.user._id, req.params.id); if (!a.hasAudio) throw bad('This file has no sound.'); const wav = req.query.format === 'wav', out = local(`${assetDir(a)}/audio.${wav ? 'wav' : 'mp3'}`);
  if (!(await fs.stat(out).catch(() => null))) { const tmp = out.replace(/\.(\w+)$/, `.${Date.now()}.$1`); await extractAudio(await originalPath(a), tmp); await fs.rename(tmp, out); }
  res.download(out, `${path.parse(a.name).name}.${wav ? 'wav' : 'mp3'}`);
}));

// Brand kit
const colour = z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a colour like #1a2b3c.');
api.put('/brand', route(async (req) => {
  const b = body(z.object({ name: z.string().trim().max(80), tagline: z.string().trim().max(140), primary: colour, accent: colour, background: colour, font: z.enum(FONTS), logoAssetId: z.string().nullable(), cardStyle: z.enum(CARD_STYLES) }), req.body);
  if (b.logoAssetId) { const a = await ownAsset(req.user._id, b.logoAssetId); if (a.kind !== 'image') throw bad('The logo has to be a picture.'); }
  req.user.brand = b; req.user.markModified('brand'); await req.user.save(); return { user: publicUser(req.user) };
}));

// Exports
const even = z.number().int().min(64).max(4096).transform((v) => v - (v % 2));
api.post('/projects/:id/exports', route((req) => startExport(req.user._id, id(req.params.id), body(z.object({ width: even, height: even, fps: z.number().min(10).max(60), quality: z.enum(['draft', 'standard', 'high', 'max']), container: z.enum(['mp4', 'mov', 'webm', 'hevc', 'mp3', 'wav', 'm4a']), videoBitrate: z.number().int().min(200).max(200_000).nullable().default(null), audioBitrate: z.number().int().min(64).max(510).nullable().default(null), maxDuration: z.number().min(1).max(3600).nullable().default(null), label: z.string().max(60).default('Custom') }), req.body))));
api.get('/exports', route(async (req) => (await Job.find({ userId: req.user._id, ...(req.query.project ? { projectId: id(req.query.project) } : {}) }).sort({ createdAt: -1 }).limit(200).select('-timeline')).map((j) => toJob(j as any))));
api.post('/exports/:id/cancel', route((req) => cancelJob(req.user._id, id(req.params.id, 'The export'))));
api.post('/exports/:id/retry', route((req) => retryJob(req.user._id, id(req.params.id, 'The export'))));
api.delete('/exports/:id', route((req) => deleteJob(req.user._id, id(req.params.id, 'The export'))));

/** Previews, final renders and the checks a file must pass before it counts as delivered. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { type ExportSettings, type OpContext, PYTHON, type QualityCheck, type Timeline, applyOp, checkQuality, closeGraphics, encoderArgs, extension, ffmpeg, layout, matchSound, pyScript, renderTimeline, reviewLayout, slug, stop, cutListCsv, editGuide, edl, srt } from './engine';
import { type Project, change, context, fingerprint, inProject, load, nextVersion, originalsIntact, readAsset, shown, writeSafe } from './project';
import { fileOf, library, proxyOf, sheet } from './media';
import { overlayMotion, renderMotion } from './motion';

export type Quality = ExportSettings['quality'];
export interface Job { width: number; height: number; fps: number; quality: Quality; container: 'mp4' | 'hevc' | 'mov'; bitrate?: number }
type Say = (s: string) => void;
/** Keeps Windows from sleeping in the middle of a long render. */
async function awake<T>(fn: () => Promise<T>): Promise<T> { const h = spawn(PYTHON, [pyScript('keep_awake.py')], { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] }); h.on('error', () => {}); try { return await fn(); } finally { h.stdin?.end(); } }

/** Full-screen animations are drawn again when the output has another shape or more pixels, so that nothing is cropped or soft. */
async function redraw(p: Project, t: Timeline, ctx: OpContext, job: Job, say: Say) {
  const files = new Map<string, string>(), assets = [...ctx.assets];
  for (const id of new Set(t.clips.map((c) => c.assetId))) {
    const i = assets.findIndex((a) => a.id === id), a = assets[i], recipe = a && p.media[a.id] ? `${fileOf(p, a.id)}.json` : ''; if (!recipe || !fs.existsSync(recipe)) continue;
    if (a.width && a.height && a.width >= job.width && Math.abs(a.width / a.height - job.width / job.height) < 0.01) continue;
    const m = JSON.parse(fs.readFileSync(recipe, 'utf8')) as { template: string; props: Record<string, unknown>; seconds: number }; say(`  Drawing ${m.template} for this shape`);
    files.set(a.id, await renderMotion(p, m.template, m.props, { width: job.width, height: job.height, fps: a.fps || job.fps }, m.seconds, false)); assets[i] = { ...a, width: job.width, height: job.height };
  }
  return { ctx: { ...ctx, assets }, files };
}
async function make(p: Project, t: Timeline, ctx: OpContext, job: Job, out: string, say: Say, files: Map<string, string>) {
  const work = inProject(p.name, 'files', 'work', `${path.basename(out)}-${process.pid}`), settings: ExportSettings = { width: job.width, height: job.height, fps: job.fps, quality: job.quality, container: job.container, videoBitrate: job.bitrate ?? null, maxDuration: null, label: '' };
  const seconds = layout({ ...t, fps: job.fps }).duration, motion = p.motion.filter((m) => m.start < seconds - 0.05); let last = '';
  const show = (f: number, s: string) => { const l = `  ${Math.floor(f * 10) * 10}%  ${s.replace(/shot \d+ of/, 'shots,')}`; if (l !== last) { last = l; say(l); } };
  const run = (output: string, s: ExportSettings) => renderTimeline({ timeline: t, settings: s, assets: ctx.assets, original: (id) => files.get(id) ?? fileOf(p, id), proxy: (id) => files.get(id) ?? proxyOf(p, id), workDir: path.join(work, 'engine'), output, onProgress: show });
  try {
    if (!motion.length) return await run(out, settings);
    // The master is kept in a format without visible loss, so the final picture is only compressed once.
    const master = path.join(work, 'master.mov'), r = await run(master, { ...settings, container: 'mov', quality: 'max', videoBitrate: null }), over: { file: string; start: number }[] = [];
    for (const m of motion) { say(`  Drawing the animation ${m.template}`); over.push({ file: await renderMotion(p, m.template, m.props, job, Math.min(m.duration, seconds - m.start), true), start: m.start }); }
    await overlayMotion(master, over, { frames: Math.round(r.duration * job.fps), fps: job.fps }, encoderArgs(settings), out, (f) => show(f, 'Putting the animations on top')); return r;
  } finally { await closeGraphics(); fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}
/** Pictures of a finished file: the whole of it, and every change between shots. */
export async function sheets(file: string, t: Timeline, base: string): Promise<string[]> {
  const lay = layout(t), n = Math.min(40, Math.max(10, Math.ceil(lay.duration * 1.5))), out = [await sheet(Array.from({ length: n }, (_, i) => { const at = Math.min(lay.duration - 1 / t.fps, ((i + 0.5) / n) * lay.duration); return { file, at, label: `${at.toFixed(1)}s` }; }), `${base} - whole.jpg`)];
  const joins = lay.clips.slice(1), pick = joins.filter((_, i) => joins.length <= 16 || i % Math.ceil(joins.length / 16) === 0);
  if (pick.length) out.push(await sheet(pick.flatMap((c) => { const a = c.from / t.fps, d = c.overlap / t.fps, f = 1.5 / t.fps; return [a - f, a + d * 0.25, a + d * 0.5, a + d * 0.75, a + d + f].map((at) => ({ file, at: Math.max(0, at), label: `${c.overlap ? c.clip.transition.type : 'cut'} ${at.toFixed(2)}s` })); }), `${base} - transitions.jpg`, { cols: 5 }));
  return out;
}
/** Does the sound in the finished file belong to the moment it was filmed? Measured on speech, by comparing with the original. */
async function soundMatches(p: Project, t: Timeline, ctx: OpContext, file: string): Promise<QualityCheck | null> {
  const lay = layout(t), spots = [
    ...lay.clips.filter((c) => c.clip.kind === 'video' && c.clip.volume > 0 && c.clip.speed === 1 && c.clip.ramp === 'none' && !c.clip.reverse).map((c) => ({ id: c.clip.assetId!, at: (c.from + c.overlap) / t.fps, src: c.clip.start + c.overlap / t.fps, len: (c.frames - c.overlap) / t.fps })),
    ...t.audio.filter((a) => (a.kind === 'voiceover' || a.kind === 'extracted') && a.volume > 0).map((a) => ({ id: a.assetId, at: a.start, src: a.offset, len: Math.min(a.duration, lay.duration - a.start) })),
  ].filter((s) => s.len > 1.5 && ctx.assets.find((a) => a.id === s.id)?.analysis?.speech?.some(([x, y]) => Math.min(y, s.src + s.len) - Math.max(x, s.src) > 1)).slice(0, 5);
  if (!spots.length) return null;
  const tmp = inProject(p.name, 'files', 'work', `sync-${process.pid}`); fs.mkdirSync(tmp, { recursive: true }); const off: number[] = [];
  try {
    for (const [i, s] of spots.entries()) { const cut = path.join(tmp, `${i}.wav`); await ffmpeg(['-ss', s.at.toFixed(3), '-t', Math.min(12, s.len).toFixed(3), '-i', file, '-map', '0:a:0', '-ac', '1', cut]); try { off.push(Math.round((await matchSound(cut, fileOf(p, s.id), tmp) - s.src) * 1000)); } catch { /* covered by music, so it cannot be measured */ } }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  if (!off.length) return { name: 'Speech in time', status: 'warn', detail: 'Could not be measured because music or effects cover the speech. Listen to it' };
  const worst = off.sort((a, b) => Math.abs(b) - Math.abs(a))[0];
  return { name: 'Speech in time', status: Math.abs(worst) > 80 ? 'fail' : Math.abs(worst) > 45 ? 'warn' : 'pass', detail: `${Math.abs(worst)} ms off at most, measured in ${off.length} of ${spots.length} places` };
}
async function inspect(p: Project, t: Timeline, ctx: OpContext, job: Job, file: string, r: { duration: number; hasSound: boolean; timeline: Timeline }) {
  const q = await checkQuality(file, { timeline: r.timeline, width: job.width, height: job.height, fps: job.fps, duration: r.duration, hasSound: r.hasSound, assets: ctx.assets, logoId: p.brand.logoAssetId });
  if (r.hasSound) { const s = await soundMatches(p, r.timeline, ctx, file); if (s) q.checks.push(s); }
  const small = [...new Set(t.clips.flatMap((c) => { const a = c.assetId ? ctx.assets.find((x) => x.id === c.assetId) : null; if (!a?.width) return []; const k = Math.max(job.width / a.width, job.height / a.height); return c.fit === 'cover' && k > 1.15 ? [`${a.name} is enlarged ${k.toFixed(1)}x`] : []; }))];
  q.checks.push({ name: 'Source detail', status: small.length ? 'warn' : 'pass', detail: small.length ? `${small.slice(0, 4).join(', ')}, so it cannot be as sharp as ${job.width}x${job.height}` : 'The footage has enough detail for this size' });
  const changed = await originalsIntact(p); q.checks.push({ name: 'Original footage', status: changed.length ? 'fail' : 'pass', detail: changed.join(', ') || 'Untouched' });
  return { checks: q.checks, passed: q.checks.every((c) => c.status !== 'fail') };
}
export const table = (c: QualityCheck[]) => c.map((x) => `  ${{ pass: 'PASS', warn: 'LOOK', fail: 'FAIL' }[x.status]}  ${x.name.padEnd(22)} ${x.detail}`).join('\n');
const ready = async (name: string, say: Say) => { const p = load(name); if (!p.timeline.clips.length) stop('The edit is empty. Add shots first.'); return { p, ctx: context(p, await library(say)) }; };

export async function preview(name: string, say: Say): Promise<{ file: string; pictures: string[]; checks: QualityCheck[] }> {
  const { p, ctx } = await ready(name, say), t = p.timeline, k = Math.min(1, 540 / Math.min(t.width, t.height)), even = (v: number) => Math.round((v * k) / 2) * 2, job: Job = { width: even(t.width), height: even(t.height), fps: Math.min(30, t.fps), quality: 'draft', container: 'mp4' }, out = nextVersion(inProject(name, 'previews'), `${slug(name)} preview`, 'mp4');
  const r = await awake(() => make(p, t, ctx, job, out, say, new Map())), { checks } = await inspect(p, t, ctx, job, out, r), mark = fingerprint(p);
  change(name, (q) => { q.previewed = mark; }); return { file: out, pictures: await sheets(out, r.timeline, out.replace(/\.mp4$/, '')), checks: checks.filter((c) => c.name !== 'Source detail') };
}
export interface Made { file: string; passed: boolean; checks: QualityCheck[]; pictures: string[] }
/** Render finished files. Each is made beside the project files first and only moves to "Final Video" when it passes. */
export async function render(name: string, o: { formats: string[]; scale: number; fps?: number; quality: Quality; container: Job['container']; bitrate?: number; skipPreview: boolean }, say: Say): Promise<Made[]> {
  const { p, ctx } = await ready(name, say), made: Made[] = [];
  if (!o.skipPreview && p.previewed !== fingerprint(p)) stop('This version of the edit has not been previewed. Run preview and look at it first, or add --skip-preview when that is really not needed.');
  for (const format of o.formats.length ? o.formats : ['']) {
    const t = format ? applyOp(p.timeline, 'set_format', { format }, ctx).timeline : p.timeline, long = Math.max(t.width, t.height) * o.scale; if (long > 4096) stop(`${t.width * o.scale}x${t.height * o.scale} is larger than the 4096 pixels this can render.`);
    const job: Job = { width: Math.round((t.width * o.scale) / 2) * 2, height: Math.round((t.height * o.scale) / 2) * 2, fps: o.fps ?? t.fps, quality: o.quality, container: o.container, bitrate: o.bitrate };
    const g = (a: number, b: number): number => (b ? g(b, a % b) : a), d = g(job.width, job.height), ratio = `${job.width / d}x${job.height / d}`, ext = extension({ container: o.container } as ExportSettings), label = `${slug(name)} ${ratio} ${Math.min(job.width, job.height)}p`;
    say(`Rendering ${label} at ${job.fps} fps`);
    const tmp = nextVersion(inProject(name, 'files', 'unchecked'), label, ext), own = await redraw(p, t, ctx, job, say), r = await awake(() => make(p, t, own.ctx, job, tmp, say, own.files)); say('  Checking the finished file');
    const q = await inspect(p, t, own.ctx, job, tmp, r); let file = tmp;
    if (q.passed) { file = nextVersion(inProject(name, 'final'), label, ext); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.renameSync(tmp, file); }
    const base = path.join(inProject(name, 'files', 'checks'), path.basename(file, `.${ext}`)), pictures = await sheets(file, r.timeline, base);
    writeSafe(`${base} - checks.txt`, `${path.basename(file)}\n${q.passed ? 'Passed' : 'NOT PASSED'}\n\n${table(q.checks)}\n`); made.push({ file, passed: q.passed, checks: q.checks, pictures });
  }
  return made;
}
/** Files for finishing the edit in another program. */
export async function handoff(name: string, say: Say): Promise<string[]> {
  const { p, ctx } = await ready(name, say), dir = inProject(name, 'files', 'handoff'), t = p.timeline, out: [string, string][] = [['cut list.csv', cutListCsv(t, ctx.assets)], ['timeline.edl', edl(t, ctx.assets, name)], ['how to repeat this edit.md', editGuide(t, ctx.assets, name)]];
  if (t.subtitles.enabled) out.push(['captions.srt', srt(t)]);
  return out.map(([f, s]) => { writeSafe(path.join(dir, f), s); return shown(path.join(dir, f)); });
}
export const layoutNotes = (p: Project, ctx: OpContext) => reviewLayout(p.timeline, ctx.assets, p.brand.logoAssetId).map((f) => `  ${f.at.toFixed(1)}s: ${f.text}`);
export { readAsset };

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  type Asset, type Clip, type ExportSettings, type Matrix, type Overlay, type PlacedClip, type Timeline, blurArea, blurSigma, hasKeys, chromaKey, clipDuration, clipPose, cropPosition, hexRgb, isAudioOnly, isIdentity,
  layerBox, layerOrder, layerPose, layout, mul, needsCutout, prepKey, resolveGrade, sourceOf, speedSteps, transitionAt, videoPrep, zTimeline,
  reshape,
} from '@ave/shared';
import { type ComposeLayer, type FramePose, MEZZ, type Source, TO_RGB, TO_VIDEO, compose } from './compose';
import { type Layer, closeGraphics, imageData, renderCard, renderSubtitles, renderTitles } from './graphics';
import { BT709 } from './ingest';
import { mixAudio } from './mix';
import { ON_BLACK, n, prepareVideo, toStandard } from './prepare';
import { probe } from './probe';
import { CancelledError, MediaError, ffmpeg } from './run';

export interface RenderInput {
  timeline: Timeline; settings: ExportSettings; assets: Asset[];
  /** Absolute path of an asset's untouched original. */
  original: (assetId: string) => string;
  /** Absolute path of the small editing copy. Used only for measuring. */
  proxy?: (assetId: string) => string;
  workDir: string; output: string; signal?: AbortSignal;
  onProgress: (fraction: number, stage: string) => void;
}
const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);
const zoomOf = (m: Matrix) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

/** setpts expression that plays each step of the speed profile at its own rate. */
function speedExpr(steps: [number, number][], len: number): string {
  if (steps.length === 1) return `(PTS-STARTPTS)/${n(steps[0][1])}`;
  let src = 0, out = 0;
  const parts = steps.map(([f, v]) => { const p = { src, out, v }; src += f * len; out += (f * len) / v; return { ...p, to: src }; });
  const body = parts.reduceRight((tail, p, i) => { const e = `${n(p.out)}+(T-${n(p.src)})/${n(p.v)}`; return i === parts.length - 1 ? e : `if(lt(T,${n(p.to)}),${e},${tail})`; }, '');
  return `(${body})/TB`;
}

interface Fit { mode: 'cover' | 'contain' | 'blur' | 'stretch'; focusX: number; focusY: number }
/**
 * FFmpeg inputs and filters that play one piece of media at the right speed and frame rate, fitted into a box.
 * The result is standard video in [f], or RGB with transparency when `alpha` is set.
 */
async function footage(x: Clip | Overlay, a: Asset, w: number, h: number, frames: number, fit: Fit, r: RenderInput, fps: number, tag: string, progress: (f: number) => void): Promise<{ inputs: string[]; chain: string[]; alpha: boolean }> {
  let file = r.original(a.id), { start, end } = sourceOf(x), mask: string | null = null; const still = a.kind === 'image', prep = videoPrep(x, a);
  if (prep) {
    const got = await prepareVideo(prep, { file, proxy: r.proxy?.(a.id) ?? file }, { start, end }, `${tag}.${prepKey(prep)}`, Math.min(4096, Math.max(1280, Math.ceil(Math.max(w, h) * 1.25))), { signal: r.signal, onProgress: progress });
    file = got.file; mask = got.matte; end -= start; start = 0;
  }
  const info = await probe(file), len = end - start, alpha = !!mask || (still && !prep && fit.mode === 'stretch'), inputs: string[] = [], chain: string[] = [];
  const read = (f: string) => (still ? inputs.push('-loop', '1', '-framerate', n(fps), '-t', n(frames / fps + 0.2), '-i', f) : inputs.push('-ss', n(start), '-t', n(len + 0.05), '-i', f));
  if (still && prep) inputs.push('-i', file); else read(file);
  let from = '[0:v]';
  const clear = still && !prep && fit.mode === 'blur';
  const std = clear ? 'format=rgba,' : still && !prep ? (alpha ? '' : `${ON_BLACK}scale=out_color_matrix=bt709:out_range=tv,format=yuv444p,`) : toStandard(info);
  if (mask) { inputs.push(...(still ? ['-i', mask] : ['-ss', n(start), '-t', n(len + 0.05), '-i', mask])); chain.push(`[0:v]${std}format=yuv444p[c];[1:v]scale=${info.width}:${info.height}:flags=bicubic,format=gray[k];[c][k]alphamerge[c1]`); from = '[c1]'; }
  else if (std) { chain.push(`[0:v]${std}null[c1]`); from = '[c1]'; }
  const steps = 'fit' in x ? speedSteps(x) : [[1, x.speed] as [number, number]], slow = Math.min(...steps.map((s) => s[1])), blend = !still && !alpha && (info.fps || fps) * slow < fps * 0.8;
  const time = still ? (prep ? `loop=-1:1:0,setpts=N/${n(fps)}/TB,fps=${n(fps)}` : 'setpts=PTS-STARTPTS') : `setpts='${speedExpr(steps, len)}',${blend ? `minterpolate=fps=${n(fps)}:mi_mode=blend` : `fps=${n(fps)}:start_time=0`}`;
  const pos = cropPosition(a.width, a.height, w, h, fit.focusX, fit.focusY), flags = 'flags=bicubic';
  if (fit.mode === 'stretch') chain.push(`${from}${alpha && !mask ? 'format=rgba,' : ''}scale=${w}:${h}:${flags},setsar=1,${time}[f]`);
  else if (fit.mode === 'cover') chain.push(`${from}scale=${w}:${h}:force_original_aspect_ratio=increase:${flags},crop=${w}:${h}:(iw-ow)*${n(pos.x)}:(ih-oh)*${n(pos.y)},setsar=1,${time}[f]`);
  else if (fit.mode === 'contain' || mask) chain.push(`${from}scale=${w}:${h}:force_original_aspect_ratio=decrease:${flags},pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:black${mask ? '@0' : ''},setsar=1,${time}[f]`);
  else { const q = [even(w / 4), even(h / 4)]; chain.push(`${from}split[x][y];[y]${clear ? `${ON_BLACK}scale=out_color_matrix=bt709:out_range=tv,format=yuv444p,` : ''}scale=${q[0]}:${q[1]}:force_original_aspect_ratio=increase,crop=${q[0]}:${q[1]},scale=${even(q[0] * 1.1)}:${even(q[1] * 1.1)},crop=${q[0]}:${q[1]},gblur=sigma=${n(Math.min(w, h) * 0.005)},scale=${w}:${h},format=yuv444p[bg];[x]scale=${w}:${h}:force_original_aspect_ratio=decrease:${flags}${clear ? ':out_color_matrix=bt709:out_range=tv,format=yuva444p' : ',format=yuv444p'}[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2:format=yuv444,setsar=1,${time}[f]`); }
  return { inputs, chain, alpha };
}
/** The same picture as raw frames for the compositor. */
const frameSource = (p: Awaited<ReturnType<typeof footage>>, w: number, h: number, frames: number, still: boolean): Source => ({
  cmd: [...p.inputs, '-filter_complex', `${p.chain.join(';')};[f]${p.alpha ? 'scale=in_color_matrix=bt709:in_range=tv:flags=bicubic+accurate_rnd+full_chroma_int,format=bgra' : `format=yuv444p,${TO_RGB}`}[o]`, '-map', '[o]', ...(still ? ['-frames:v', '1'] : ['-frames:v', String(frames)])], w, h, alpha: p.alpha, still,
});

/** Where a blur shape that follows something is in this frame. */
const area = (x: Clip | Overlay, q: { blur: number }, time: number): Pick<FramePose, 'a'> => { if (q.blur <= 0 || x.blur.where === 'all' || !hasKeys(x.keys, 'areaX', 'areaY', 'areaSize')) return {}; const b = blurArea(x, time); return { a: [b.x, b.y, b.w, b.h] }; };
/** Effects that clips and layers share, in the order the preview applies them. */
function effects(x: Clip | Overlay, w: number, h: number, keyed: boolean): Partial<ComposeLayer> {
  const g = resolveGrade(x.grade), out: Partial<ComposeLayer> = {};
  if (x.chroma.enabled) out.key = chromaKey(x.chroma);
  if (!g.identity) out.lut = { matrix: g.matrix, curves: g.curves };
  if (x.mask.enabled) out.mask = x.mask;
  if (x.blur.amount > 0 || x.keys.blur?.length) out.blur = x.blur;
  if (g.vignette > 0.01 && !keyed) Object.assign(out, { vignette: g.vignette, bw: w, bh: h });
  if (g.grain > 0.01) out.grain = g.grain;
  if (x.motionBlur > 0) { out.shutter = x.motionBlur; if (('kind' in x ? x.kind : '') === 'video') out.flow = x.motionBlur; }
  return out;
}

interface Pieces { head: string | null; body: string | null; tail: string | null }
/** Render one clip at final size and split off the parts that take part in transitions. */
async function renderClip(p: PlacedClip, overlapOut: number, r: RenderInput, t: Timeline, progress: (f: number) => void): Promise<Pieces> {
  const { clip, frames } = p, { width: W, height: H, fps } = t, tag = path.join(r.workDir, `clip_${String(p.index).padStart(4, '0')}`), signal = r.signal;
  // Where the picture goes in every frame. One extra pose tells motion blur where the next frame would be.
  const seconds = frames / fps, raw = Array.from({ length: frames + 1 }, (_, i) => clipPose(clip, i / fps, seconds, W, H, fps)), card = clip.kind === 'card';
  const a = card ? undefined : r.assets.find((x) => x.id === clip.assetId);
  if (!card && !a) throw new MediaError(`The media for "${clip.label || 'a clip'}" has been deleted. Remove that clip and export again.`);
  const grade = resolveGrade(clip.grade), keyed = clip.chroma.enabled || needsCutout(clip);
  const drawn = keyed || !grade.identity || grade.vignette > 0.01 || grade.grain > 0.01 || clip.mask.enabled || clip.motionBlur > 0 || raw.some((q) => !isIdentity(q.matrix) || !isIdentity(q.motion) || q.opacity < 0.999 || q.blur > 0);
  // Zooming in reads a larger picture when the footage has the detail for it.
  const native = a ? (clip.fit === 'cover' ? Math.min(a.width / W, a.height / H) : Math.max(a.width / W, a.height / H)) : 1;
  const k = drawn ? Math.max(1, Math.min(native, Math.max(...raw.map((q) => zoomOf(mul(q.matrix, q.motion)))), 4096 / Math.max(W, H))) : 1, w = even(W * k), h = even(H * k);

  let src: Awaited<ReturnType<typeof footage>>;
  if (card) {
    const logo = clip.card?.logoAssetId, file = `${tag}.card.mp4`;
    await renderCard(clip, frames, t, logo && r.assets.some((x) => x.id === logo) ? await imageData(r.original(logo)) : undefined, file, signal, (f) => progress(f * 0.75));
    src = { inputs: ['-i', file], chain: [`[0:v]setpts=PTS-STARTPTS,fps=${n(fps)},scale=${w}:${h},setsar=1[f]`], alpha: false };
  } else src = await footage(clip, a!, w, h, frames, { mode: keyed && clip.fit === 'blur' ? 'contain' : clip.fit, focusX: clip.focusX, focusY: clip.focusY }, r, fps, tag, (f) => progress(f * 0.5));
  const base = card ? 0.75 : videoPrep(clip, a!) ? 0.5 : 0;

  // Exactly `frames` frames, whatever rounding the source brings, cut into head, body and tail.
  const head = p.overlap, tail = overlapOut, body = frames - head - tail, pieces: Pieces = { head: null, body: null, tail: null };
  const outs = ([['head', 0, head], ['body', head, head + body], ['tail', head + body, frames]] as [keyof Pieces, number, number][]).filter(([, x, y]) => y > x);
  const cut = `split=${outs.length}${outs.map((_, i) => `[p${i}]`).join('')};` + outs.map(([, x, y], i) => `[p${i}]trim=start_frame=${x}:end_frame=${y},setpts=PTS-STARTPTS[o${i}]`).join(';');
  const maps = outs.flatMap(([key], i) => { pieces[key] = `${tag}.${key}.mp4`; return ['-map', `[o${i}]`, '-r', n(fps), ...MEZZ, pieces[key]!]; });
  const show = (f: number) => progress(base + f * (1 - base));
  if (!drawn) {
    await ffmpeg([...src.inputs, '-filter_complex', `${src.chain.join(';')};[f]format=yuv420p,tpad=stop_mode=clone:stop_duration=2,trim=end_frame=${frames},setpts=N/${n(fps)}/TB,${cut}`, ...maps], { signal, duration: Math.max(0.1, seconds), onProgress: show, label: `clip ${p.index + 1}` });
    return pieces;
  }
  const inv: Matrix = [W / w, 0, 0, H / h, 0, 0], still = clip.kind === 'image', bg = clip.background;
  const poses: FramePose[] = raw.map((q, j) => ({ m: mul(mul(q.matrix, q.motion), inv), o: q.opacity, s: blurSigma(q.blur, w, h), v: isIdentity(q.matrix) ? null : q.matrix, ...area(clip, q, j / fps) }));
  let fill: ComposeLayer['fill'], hold: ComposeLayer['hold'];
  if (keyed && a && clip.fit !== 'cover') { const s = Math.min(w / a.width, h / a.height), x = (w - a.width * s) / 2, y = (h - a.height * s) / 2; if (x > 0.5 || y > 0.5) hold = [x > 0.5 ? Math.ceil(x) + 1 : 0, y > 0.5 ? Math.ceil(y) + 1 : 0, x > 0.5 ? Math.floor(w - x) - 1 : w, y > 0.5 ? Math.floor(h - y) - 1 : h]; }
  if (keyed && bg.mode === 'blur') fill = { sigma: Math.min(w, h) * 0.02 };
  else if (keyed && bg.mode === 'color') fill = { color: hexRgb(bg.color).map((v) => Math.round(v * 255)) as [number, number, number] };
  else if (keyed && bg.mode === 'image' && bg.imageAssetId && r.assets.some((x) => x.id === bg.imageAssetId)) fill = { cmd: ['-i', r.original(bg.imageAssetId), '-vf', `${ON_BLACK}scale=${w}:${h}:force_original_aspect_ratio=increase:flags=bicubic,crop=${w}:${h},format=bgr24`, '-frames:v', '1'], w, h, still: true };
  await compose({ w: W, h: H, fps, frames, layers: [{ ...frameSource(src, w, h, frames, still), from: 0, frames, poses, fill, hold, ...effects(clip, W, H, false) }],
    out: ['-filter_complex', `[0:v]${TO_VIDEO},${cut}`, ...maps] }, `${tag}.json`, { signal, onProgress: show });
  return pieces;
}

/** Halfway frames of a transition: the end of one clip and the start of the next, drawn by the shared rule. */
async function renderTransition(tail: string, head: string, clip: Clip, frames: number, t: Timeline, out: string, r: RenderInput) {
  const { width: W, height: H, fps } = t, states = Array.from({ length: frames }, (_, i) => transitionAt(clip.transition.type, (i + 0.5) / frames, W, H));
  const side = (file: string, key: 'a' | 'b'): ComposeLayer => ({
    cmd: ['-i', file, '-vf', TO_RGB], w: W, h: H, from: 0, frames,
    poses: states.map((s) => { const q = s[key]; return { m: q.matrix, o: q.opacity, bx: q.blurX, by: q.blurY, split: q.split, r: q.reveal ? [q.reveal.type, q.reveal.p] : undefined }; }),
  });
  const flash = states.some((s) => s.flash) ? states.map((s) => (s.flash ? { o: s.flash.opacity, c: hexRgb(s.flash.color).map((v) => Math.round(v * 255)) as [number, number, number], x: s.flash.glow } : null)) : undefined;
  await compose({ w: W, h: H, fps, frames, layers: [side(tail, 'a'), side(head, 'b')], flash, out: ['-vf', TO_VIDEO, '-r', n(fps), ...MEZZ, out] }, `${out}.json`, { signal: r.signal });
}

/** One layer above the main track, ready for the compositor. */
async function overlayLayer(o: Overlay, i: number, total: number, r: RenderInput, t: Timeline): Promise<ComposeLayer | null> {
  const { width: W, height: H, fps } = t, a = r.assets.find((x) => x.id === o.assetId), from = Math.round(o.start * fps), frames = Math.min(total - from, Math.max(1, Math.round(o.duration * fps)));
  if (!a) throw new MediaError('The media for a layer has been deleted. Remove that layer and export again.');
  if (frames <= 0) return null;
  const raw = Array.from({ length: frames + 1 }, (_, j) => layerPose(o, j / fps, a, W, H)), box = layerBox(o, a, W, H), big = Math.max(...raw.map((q) => zoomOf(q.matrix)));
  const native = Math.max(a.width / box.w, a.height / box.h), k = Math.min(Math.max(Math.min(1, big), Math.min(native, big)), 4096 / Math.max(box.w, box.h)), w = even(box.w * k), h = even(box.h * k), still = o.kind === 'image';
  const src = await footage(o, a, w, h, frames, { mode: o.height === null ? 'stretch' : 'cover', focusX: o.focusX, focusY: o.focusY }, r, fps, path.join(r.workDir, `layer_${i}`), () => {});
  const inv: Matrix = [box.w / w, 0, 0, box.h / h, 0, 0];
  const poses: FramePose[] = raw.map((q, j) => ({ ...area(o, q, j / fps), m: mul(q.matrix, inv), o: q.opacity, s: blurSigma(q.blur, w, h), v: q.matrix, r: q.reveal < 1 ? ['wipe', q.reveal] : undefined }));
  return { ...frameSource(src, w, h, frames, still), from, frames, poses, blend: o.blend, ...effects(o, box.w, box.h, still || o.chroma.enabled || o.cutout) };
}

export function encoderArgs(s: ExportSettings): string[] {
  const q = { draft: 0, standard: 1, high: 2, max: 3 }[s.quality], v = s.videoBitrate, sound = (d: string[]) => (s.audioBitrate ? `${s.audioBitrate}k` : d[q]);
  /** A chosen bitrate is met on average, with room for busy moments. */
  const rate = (crf: string[], extra: string[] = []) => (v ? ['-b:v', `${v}k`, '-maxrate', `${Math.round(v * 1.5)}k`, '-bufsize', `${v * 2}k`] : [...crf, ...extra]);
  const aac = ['-c:a', 'aac', '-b:a', sound(['128k', '192k', '256k', '320k'])];
  if (s.container === 'webm') return ['-c:v', 'libvpx-vp9', ...rate(['-crf', String([40, 33, 28, 22][q])], ['-b:v', '0']), '-row-mt', '1', '-cpu-used', String([8, 5, 4, 3][q]), '-deadline', q ? 'good' : 'realtime', '-pix_fmt', 'yuv420p', ...BT709, '-c:a', 'libopus', '-b:a', sound(['96k', '128k', '160k', '192k'])];
  if (s.container === 'mov') return ['-c:v', 'prores_ks', '-profile:v', String([0, 1, 2, 3][q]), '-pix_fmt', 'yuv422p10le', '-vendor', 'apl0', ...BT709, '-c:a', 'pcm_s16le'];
  if (s.container === 'hevc') return ['-c:v', 'libx265', '-preset', ['ultrafast', 'fast', 'medium', 'slow'][q], ...rate(['-crf', String([31, 25, 21, 17][q])]), '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p', '-x265-params', 'log-level=error', ...BT709, ...aac, '-movflags', '+faststart'];
  return ['-c:v', 'libx264', '-preset', ['veryfast', 'fast', 'medium', 'slow'][q], ...rate(['-crf', String([28, 21, 17, 14][q])]), '-profile:v', 'high', '-pix_fmt', 'yuv420p', ...BT709, ...aac, '-movflags', '+faststart'];
}
const audioArgs = (s: ExportSettings) => (s.container === 'wav' ? ['-c:a', 'pcm_s24le'] : s.container === 'mp3' ? ['-c:a', 'libmp3lame', '-b:a', `${s.audioBitrate ?? 320}k`] : ['-c:a', 'aac', '-b:a', `${s.audioBitrate ?? 256}k`, '-movflags', '+faststart']);
export const extension = (s: ExportSettings) => (s.container === 'hevc' ? 'mp4' : s.container);

export interface RenderResult { duration: number; width: number; height: number; fps: number; hasSound: boolean; audioOnly: boolean; timeline: Timeline }

/** Rendering Agent: turn a timeline into a finished file. */
export async function renderTimeline(r: RenderInput): Promise<RenderResult> {
  // Parsing fills in settings that did not exist when an older project was saved.
  const t: Timeline = { ...zTimeline.parse(r.timeline), fps: r.settings.fps }, audioOnly = isAudioOnly(r.settings);
  if (audioOnly) Object.assign(t, { width: r.settings.width, height: r.settings.height }); else reshape(t, r.settings.width, r.settings.height);
  if (!t.clips.length) throw new MediaError('The timeline is empty. Add some footage first.');
  const lay = layout(t), { fps, width: W, height: H } = t;
  const total = r.settings.maxDuration ? Math.min(lay.totalFrames, Math.max(1, Math.round(r.settings.maxDuration * fps))) : lay.totalFrames, seconds = total / fps;
  const check = () => { if (r.signal?.aborted) throw new CancelledError(); };
  await fs.mkdir(r.workDir, { recursive: true }); await fs.mkdir(path.dirname(r.output), { recursive: true });
  try {
    if (audioOnly) {
      r.onProgress(0.05, 'Mixing audio');
      const audio = await mixAudio(r, t, seconds); if (!audio) throw new MediaError('This edit has no sound, so there is nothing to export as audio.');
      check(); r.onProgress(0.7, 'Encoding the audio');
      await ffmpeg(['-i', audio, ...audioArgs(r.settings), r.output], { signal: r.signal, duration: seconds, onProgress: (f) => r.onProgress(0.7 + f * 0.3, 'Encoding the audio'), label: 'audio encode' });
      return { duration: seconds, width: 0, height: 0, fps, hasSound: true, audioOnly, timeline: t };
    }
    // 1. Every clip, one at a time, so memory use does not grow with the length of the edit.
    const clips = lay.clips.filter((p) => p.from < total), work = clips.reduce((s, p) => s + p.frames, 0); let done = 0;
    let parts: string[] = [], tail: string | null = null;
    for (const p of clips) {
      check();
      const overlapOut = lay.clips[p.index + 1]?.overlap ?? 0, label = p.clip.kind === 'card' ? `Animating "${p.clip.card?.title}"` : `Editing shot ${p.index + 1} of ${clips.length}`;
      r.onProgress((done / work) * 0.45, label);
      const x = await renderClip(p, overlapOut, r, t, (f) => r.onProgress(((done + f * p.frames) / work) * 0.45, label));
      if (p.overlap && tail && x.head) {
        const out = path.join(r.workDir, `join_${p.index}.mp4`);
        await renderTransition(tail, x.head, p.clip, p.overlap, t, out, r);
        parts.push(out); await Promise.all([fs.rm(tail), fs.rm(x.head)]);
      }
      if (x.body) parts.push(x.body); tail = x.tail; done += p.frames;
    }
    if (tail && clips.length < lay.clips.length) parts.push(tail);
    const join = async (name: string) => { const list = path.join(r.workDir, name); await fs.writeFile(list, `ffconcat version 1.0\n${parts.map((p) => `file '${path.basename(p)}'`).join('\n')}\n`); return ['-f', 'concat', '-safe', '0', '-i', list]; };
    // 2. Layers: picture-in-picture, logos and other overlays.
    let bar = Math.round(H * t.letterbox); const overlays = layerOrder(t).filter((o) => o.start < seconds);
    if (overlays.length) {
      check(); r.onProgress(0.45, 'Adding layers');
      const layers: ComposeLayer[] = [];
      for (const [i, o] of overlays.entries()) { const l = await overlayLayer(o, i, total, r, t); if (l) layers.push(l); }
      const out = path.join(r.workDir, 'layered.mp4');
      await compose({ w: W, h: H, fps, frames: total, base: { cmd: [...(await join('base.txt')), '-vf', `setpts=N/${n(fps)}/TB,${TO_RGB}`], w: W, h: H }, letterbox: bar, layers, out: ['-vf', TO_VIDEO, '-r', n(fps), ...MEZZ, out] }, path.join(r.workDir, 'layers.json'), { signal: r.signal, onProgress: (f) => r.onProgress(0.45 + f * 0.1, 'Adding layers') });
      await Promise.all(parts.map((p) => fs.rm(p, { force: true }))); parts = [out]; bar = 0;
    }
    check(); r.onProgress(0.55, 'Animating titles');
    // 3. Titles and subtitles.
    const layers: Layer[] = await renderTitles(t, r.workDir, r.signal, (f) => r.onProgress(0.55 + f * 0.1, 'Animating titles'));
    const subs = await renderSubtitles(t, r.workDir, r.signal, (f) => r.onProgress(0.65 + f * 0.05, 'Setting subtitles'));
    if (subs) layers.push(subs);
    await closeGraphics();
    // 4. Sound.
    check(); r.onProgress(0.7, 'Mixing audio');
    const audio = await mixAudio(r, t, seconds);
    // 5. Put it all together and encode once.
    check(); r.onProgress(0.74, 'Encoding the final video');
    const inputs = await join('parts.txt'); let count = 1, v = 0;
    const g = [`[0:v]setpts=N/${n(fps)}/TB,fps=${n(fps)}${bar > 0 ? `,drawbox=y=0:w=iw:h=${bar}:color=black:t=fill,drawbox=y=${H - bar}:w=iw:h=${bar}:color=black:t=fill` : ''}[v0]`];
    for (const l of layers) {
      inputs.push('-i', l.file);
      g.push(`[${count}:v]setpts=PTS-STARTPTS+${n(l.from / fps)}/TB[l${count}]`, `[v${v}][l${count}]overlay=eof_action=pass:format=auto[v${v + 1}]`); count++; v++;
    }
    // FFmpeg's fade works from the time of the frame before, so the clock runs one frame ahead while fading.
    const fades = t.fadeIn > 0 || t.fadeOut > 0;
    const end = [fades ? `setpts=(N+1)/${n(fps)}/TB` : '', t.fadeIn > 0 ? `fade=t=in:d=${n(t.fadeIn)}` : '', t.fadeOut > 0 ? `fade=t=out:st=${n(Math.max(0, seconds - t.fadeOut))}:d=${n(t.fadeOut)}` : '', fades ? `setpts=N/${n(fps)}/TB` : '', 'tpad=stop_mode=clone:stop_duration=1', `trim=end_frame=${total}`].filter(Boolean).join(',');
    g.push(`[v${v}]${end}[out]`);
    if (audio) inputs.push('-i', audio);
    await ffmpeg([...inputs, '-filter_complex', g.join(';'), '-map', '[out]', ...(audio ? ['-map', `${count}:a`] : ['-an']), '-r', n(fps), ...encoderArgs(r.settings), '-t', n(seconds + 0.001), r.output], { signal: r.signal, duration: seconds, onProgress: (f) => r.onProgress(0.74 + f * 0.26, 'Encoding the final video'), label: 'final encode' });
    return { duration: seconds, width: W, height: H, fps, hasSound: !!audio, audioOnly, timeline: t };
  } finally {
    await closeGraphics();
    await fs.rm(r.workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }
}
export const stillDuration = clipDuration;

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { type Clip, type Timeline, effectOrder, layout, placeCues, subtitleY, textOrder } from '@ave/shared';
import { bundle } from '@remotion/bundler';
import { RenderInternals, makeCancelSignal, openBrowser, renderFrames, renderMedia, selectComposition } from '@remotion/renderer';
import { FFMPEG, ROOT, THREADS, limitThreads } from './env';
import { CancelledError, MediaError, ffmpeg } from './run';

let bundled: Promise<string> | null = null;
type Browser = Awaited<ReturnType<typeof openBrowser>>;
let browser: Promise<Browser> | null = null;

async function sourceHash() {
  const h = crypto.createHash('sha1');
  for (const d of ['graphics/src', 'shared/src']) for (const f of (await fs.readdir(path.join(ROOT, d))).sort()) h.update(f).update(await fs.readFile(path.join(ROOT, d, f)));
  return h.digest('hex').slice(0, 12);
}
/** The title and card compositions are bundled once and reused until their source changes. */
export function serveUrl(): Promise<string> {
  bundled ??= (async () => {
    const base = path.join(ROOT, '.cache/remotion'), out = path.join(base, await sourceHash());
    if (await fs.stat(path.join(out, 'done')).catch(() => null)) return out;
    await fs.rm(base, { recursive: true, force: true }); await fs.mkdir(base, { recursive: true });
    await bundle({ entryPoint: path.join(ROOT, 'graphics/src/entry.tsx'), outDir: out, enableCaching: false });
    await fs.writeFile(path.join(out, 'done'), '');
    return out;
  })().catch((e) => { bundled = null; throw new MediaError('The title renderer could not be prepared.', String(e?.stack ?? e)); });
  return bundled;
}
export const getBrowser = () => (browser ??= openBrowser('chrome', { logLevel: 'error' }).catch((e) => { browser = null; throw new MediaError('The title renderer could not start its browser.', String(e)); }));
/** Free the browser's memory once a render has finished with it. */
export async function closeGraphics() { const b = browser; browser = null; if (b) await (await b.catch(() => null))?.close({ silent: true }).catch(() => {}); }

/** Titles drawn at the same time. The renderer refuses more than the processors it may use, which on a small server is 1 or 2. */
const CONCURRENCY = Math.max(1, Math.min(3, THREADS || 3, RenderInternals.resolveConcurrency('100%')));
function cancel(signal?: AbortSignal) {
  const { cancelSignal, cancel: stop } = makeCancelSignal();
  signal?.addEventListener('abort', stop, { once: true });
  return cancelSignal;
}
async function media(id: string, props: Record<string, unknown>, out: string, alpha: boolean, signal?: AbortSignal, onProgress?: (p: number) => void) {
  if (signal?.aborted) throw new CancelledError();
  const url = await serveUrl(), puppeteerInstance = await getBrowser();
  try {
    const composition = await selectComposition({ serveUrl: url, id, inputProps: props, puppeteerInstance, logLevel: 'error' });
    await renderMedia({ serveUrl: url, composition, inputProps: props, puppeteerInstance, outputLocation: out, concurrency: CONCURRENCY, muted: true, logLevel: 'error', cancelSignal: cancel(signal), onProgress: ({ progress }) => onProgress?.(progress),
      ...(alpha ? { codec: 'prores' as const, proResProfile: '4444' as const, imageFormat: 'png' as const, pixelFormat: 'yuva444p10le' as const } : { codec: 'h264' as const, crf: 8, imageFormat: 'jpeg' as const, jpegQuality: 98, x264Preset: 'veryfast' as const, colorSpace: 'bt709' as const }) });
  } catch (e) { if (signal?.aborted) throw new CancelledError(); throw e instanceof MediaError ? e : new MediaError('Titles could not be rendered.', String((e as Error).stack ?? e)); }
}

/** Images go to the renderer as data so that it never needs access to private files. */
export async function imageData(file: string): Promise<string> {
  const { execFile } = await import('node:child_process');
  const png = await new Promise<Buffer>((res, rej) => execFile(FFMPEG, limitThreads(['-v', 'error', '-i', file, '-vf', "scale='min(1600,iw)':'min(1600,ih)':force_original_aspect_ratio=decrease", '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', '-']), { encoding: 'buffer', maxBuffer: 80e6, windowsHide: true }, (e, out) => (e ? rej(new MediaError('An image in this project could not be read.', String(e))) : res(out))));
  return `data:image/png;base64,${png.toString('base64')}`;
}
export const renderCard = async (clip: Clip, frames: number, t: Timeline, logo: string | undefined, out: string, signal?: AbortSignal, onProgress?: (p: number) => void) =>
  media('card', { width: t.width, height: t.height, fps: t.fps, frames, card: clip.card, logo }, out, false, signal, onProgress);

export interface Layer { file: string; from: number; frames: number }
/** Titles, rendered with transparency only for the stretches where something is on screen. */
export async function renderTitles(t: Timeline, dir: string, signal?: AbortSignal, onProgress?: (p: number) => void): Promise<Layer[]> {
  const total = layout(t).totalFrames;
  const texts = textOrder(t), effects = effectOrder(t);
  const spans = [...effects, ...texts].map((x) => [Math.max(0, Math.floor(x.start * t.fps)), Math.min(total, Math.ceil((x.start + x.duration) * t.fps))]).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
  const groups: number[][] = [];
  for (const [a, b] of spans) { const g = groups.at(-1); if (g && a <= g[1]) g[1] = Math.max(g[1], b); else groups.push([a, b]); }
  const all = groups.reduce((n, [a, b]) => n + b - a, 0); let done = 0;
  const out: Layer[] = [];
  for (const [i, [from, to]] of groups.entries()) {
    const file = path.join(dir, `titles_${i}.mov`);
    await media('graphics', { width: t.width, height: t.height, fps: t.fps, frames: to - from, from, texts: texts.filter((x) => x.start * t.fps < to && (x.start + x.duration) * t.fps > from), effects: effects.filter((x) => x.start * t.fps < to && (x.start + x.duration) * t.fps > from) }, file, true, signal, (p) => onProgress?.((done + p * (to - from)) / all));
    done += to - from; out.push({ file, from, frames: to - from });
  }
  return out;
}

/** Subtitles only change when a word does, so each distinct picture is drawn once and then held. */
export async function renderSubtitles(t: Timeline, dir: string, signal?: AbortSignal, onProgress?: (p: number) => void): Promise<Layer | null> {
  const total = layout(t).totalFrames, cues = placeCues(t);
  if (!t.subtitles.enabled || !cues.length) return null;
  const perWord = t.subtitles.style === 'karaoke' || t.subtitles.style === 'bold_pop';
  const states: { cue: (typeof cues)[number] | null; active: number; at: number }[] = [];
  const f = (s: number) => Math.round(s * t.fps);
  let last = 0;
  for (const c of cues) {
    const a = Math.min(total, f(c.start)), b = Math.min(total, f(c.end)); if (b <= a) continue;
    if (a > last || !states.length) states.push({ cue: null, active: -1, at: Math.min(last, a) });
    const marks = perWord ? c.words.map((w, i) => ({ at: Math.max(a, f(w.s)), active: i })).filter((m) => m.at < b) : [];
    if (!marks.length || marks[0].at > a) marks.unshift({ at: a, active: -1 });
    for (const m of marks) { while (states.at(-1)?.at === m.at) states.pop(); states.push({ cue: c, active: m.active, at: m.at }); }
    last = b;
  }
  if (last < total) states.push({ cue: null, active: -1, at: last });
  const folder = path.join(dir, 'subs'); await fs.mkdir(folder, { recursive: true });
  const { cues: _c, ...look } = t.subtitles, sub = { ...look, y: subtitleY(t) };
  const props = { width: t.width, height: t.height, fps: t.fps, frames: states.length, sub, states: states.map(({ cue, active }) => ({ cue, active })) };
  if (signal?.aborted) throw new CancelledError();
  const url = await serveUrl(), puppeteerInstance = await getBrowser();
  const names: string[] = [], pending: Promise<void>[] = [];
  try {
    const composition = await selectComposition({ serveUrl: url, id: 'subtitles', inputProps: props, puppeteerInstance, logLevel: 'error' });
    await renderFrames({ serveUrl: url, composition, inputProps: props, puppeteerInstance, outputDir: null, imageFormat: 'png', concurrency: CONCURRENCY, muted: true, logLevel: 'error', cancelSignal: cancel(signal), onStart: () => {}, onFrameUpdate: (n: number) => onProgress?.(n / states.length),
      onFrameBuffer: (buf: Buffer, frame: number) => { names[frame] = `s${frame}.png`; pending.push(fs.writeFile(path.join(folder, names[frame]), buf)); } } as any);
    await Promise.all(pending);
  } catch (e) { if (signal?.aborted) throw new CancelledError(); throw new MediaError('Subtitles could not be rendered.', String((e as Error).stack ?? e)); }
  const list = states.map((s, i) => `file '${names[i]}'\nduration ${(((states[i + 1]?.at ?? total) - s.at) / t.fps).toFixed(6)}`).join('\n') + `\nfile '${names[states.length - 1]}'\n`;
  await fs.writeFile(path.join(folder, 'list.txt'), `ffconcat version 1.0\n${list}`);
  const file = path.join(dir, 'subtitles.mov');
  await ffmpeg(['-f', 'concat', '-safe', '0', '-i', path.join(folder, 'list.txt'), '-vf', `fps=${t.fps},format=argb`, '-frames:v', String(total), '-c:v', 'qtrle', file], { signal, label: 'subtitles' });
  return { file, from: 0, frames: total };
}


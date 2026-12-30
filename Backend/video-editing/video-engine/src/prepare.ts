import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { AudioPrep, Matrix, VideoPrep } from '@ave/shared';
import { mul } from '@ave/shared';
import { MEZZ, TO_RGB, TO_VIDEO, compose } from './compose';
import { FFMPEG, MATTE_MODEL, PYTHON, limitThreads, pyScript } from './env';
import { TONEMAP } from './ingest';
import { type Probe, probe } from './probe';
import { CancelledError, MediaError, type RunOptions, ffmpeg, python } from './run';

export const n = (v: number) => (Math.abs(v) < 1e-9 ? '0' : v.toFixed(6).replace(/0+$/, '').replace(/\.$/, ''));
const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);
/** See-through parts of a picture turn black instead of showing whatever colour is stored there. */
export const ON_BLACK = 'format=rgba,premultiply=inplace=1,format=rgb24,';
/** Bring any footage to standard colours. */
export const toStandard = (i: Probe) => (i.hdr ? `${TONEMAP},` : i.kind === 'image' ? '' : `scale=in_color_matrix=${i.matrix}:out_color_matrix=bt709:out_range=tv,`);

/** A black and white video of the main subject, made by U2-Net. */
async function matte(cut: string, w: number, h: number, frames: number, rate: number, out: string, o: RunOptions) {
  const s = Math.min(1, 384 / Math.max(w, h)), mw = even(w * s), mh = even(h * s), { signal } = o;
  await new Promise<void>((resolve, reject) => {
    const dec = spawn(FFMPEG, limitThreads(['-v', 'error', '-i', cut, '-vf', `scale=${mw}:${mh}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']), { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    const py = spawn(PYTHON, [pyScript('remove_background.py'), MATTE_MODEL, String(mw), String(mh), String(frames)], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
    const enc = spawn(FFMPEG, limitThreads(['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${mw}x${mh}`, '-r', n(rate), '-i', '-', '-c:v', 'libx264', '-crf', '8', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', out]), { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
    let err = '';
    dec.stdout.pipe(py.stdin); py.stdout.pipe(enc.stdin);
    for (const x of [py.stdin, enc.stdin]) x.on('error', () => {});
    py.stderr.on('data', (d) => { err = (err + d).slice(-3000); const m = /progress ([\d.]+)/.exec(String(d)); if (m) o.onProgress?.(+m[1]); });
    const stop = () => { dec.kill(); py.kill(); enc.kill(); };
    signal?.addEventListener('abort', stop, { once: true });
    for (const p of [dec, py, enc]) p.on('error', (e) => { stop(); reject(new MediaError('Background removal could not start. Run "npm run setup".', e.message)); });
    enc.on('close', (code) => { signal?.removeEventListener('abort', stop); if (signal?.aborted) reject(new CancelledError()); else if (code === 0) resolve(); else reject(new MediaError('Background removal failed.', err)); });
  });
}
/** Play a constant-rate file backwards. FFmpeg holds what it reverses in memory, so this works in short pieces. */
async function backwards(file: string, out: string, info: Probe, frames: number, o: RunOptions) {
  const size = Math.max(4, Math.min(120, Math.floor(160e6 / (info.width * info.height * 1.5)))), parts: string[] = [];
  for (let end = frames; end > 0; end -= size) {
    const a = Math.max(0, end - size), part = `${out}.${parts.length}.mp4`;
    await ffmpeg([...(a ? ['-ss', n((a - 0.5) / info.fps)] : []), '-i', file, '-vf', `trim=end_frame=${end - a},reverse,setpts=N/${n(info.fps)}/TB`, '-r', n(info.fps), ...MEZZ, part], { signal: o.signal, label: 'reverse' });
    parts.push(part); o.onProgress?.(1 - a / frames);
  }
  await fs.writeFile(`${out}.txt`, `ffconcat version 1.0\n${parts.map((p) => `file '${path.basename(p)}'`).join('\n')}\n`);
  await ffmpeg(['-f', 'concat', '-safe', '0', '-i', `${out}.txt`, '-c', 'copy', out], { signal: o.signal, label: 'reverse' });
  await Promise.all([...parts, `${out}.txt`].map((p) => fs.rm(p, { force: true })));
}

export interface Prepared { file: string; matte: string | null; fps: number }
/**
 * Steady, reverse and cut out part of a file. The camera path is always measured on the small editing copy over the
 * whole block, so the preview and the export move in exactly the same way.
 */
export async function prepareVideo(p: VideoPrep, src: { file: string; proxy: string }, range: { start: number; end: number }, tag: string, maxSide: number, o: RunOptions = {}): Promise<Prepared> {
  const info = await probe(src.file), still = info.kind === 'image', rate = still ? 25 : Math.min(info.fps || 30, p.cutout ? 30 : 60);
  const k = Math.min(1, maxSide / Math.max(info.width, info.height)), W = even(info.width * k), H = even(info.height * k), len = range.end - range.start;
  const show = (a: number, b: number) => (f: number) => o.onProgress?.(a + (b - a) * f), first = p.cutout ? 0.3 : p.reverse ? 0.6 : 1;
  const input = still ? ['-i', src.file] : ['-ss', n(range.start), '-t', n(len), '-i', src.file], vf = `${toStandard(info)}scale=${W}:${H}:flags=bicubic,setsar=1,fps=${n(rate)}:start_time=0`;
  const temp: string[] = []; let file = `${tag}.cut.mp4`;
  if (p.stabilize > 0 && !still) {
    const path_ = await python<{ frames: [number, number, number, number, number][] }>('track_motion.py', [src.proxy, String(p.from), String(p.to), String(p.stabilize)], { signal: o.signal, onProgress: show(0, first * 0.4) });
    const list = path_.frames, count = Math.max(1, Math.round(len * rate)), step = list.length > 1 ? list[1][0] - list[0][0] : 1;
    const at = (t: number) => { const u = Math.min(list.length - 1, Math.max(0, (t - list[0][0]) / step)), i = Math.floor(u), a = list[i], b = list[Math.min(list.length - 1, i + 1)], w = Math.abs(a[4] - b[4]) > 1e-6 ? 0 : u - i; return a.map((v, j) => v + (b[j] - v) * w); };
    const poses = Array.from({ length: count }, (_, i) => {
      const [, x, y, r, z] = at(range.start + i / rate), c = Math.cos((r * Math.PI) / 180) * z, s = Math.sin((r * Math.PI) / 180) * z;
      return { m: mul([c, s, -s, c, W / 2 + x * W, H / 2 + y * H], [1, 0, 0, 1, -W / 2, -H / 2]) as Matrix, o: 1 };
    });
    await compose({ w: W, h: H, fps: rate, frames: count, layers: [{ cmd: [...input, '-vf', `${vf},${TO_RGB}`], w: W, h: H, from: 0, frames: count, poses }], out: ['-vf', TO_VIDEO, ...MEZZ, file] }, `${tag}.json`, { signal: o.signal, onProgress: show(first * 0.4, first) });
  } else await ffmpeg([...input, '-vf', `${still ? `${ON_BLACK}scale=out_color_matrix=bt709:out_range=tv,` : ''}${vf}`, ...(still ? ['-frames:v', '1'] : []), ...MEZZ, file], { signal: o.signal, duration: len, onProgress: show(0, first), label: 'prepare footage' });
  const frames = (await probe(file, true)).frames ?? 1;
  if (p.reverse && !still) {
    temp.push(file); const out = `${tag}.rev.mp4`;
    await backwards(file, out, { ...(await probe(file)), fps: rate }, frames, { signal: o.signal, onProgress: show(first, p.cutout ? 0.45 : 1) }); file = out;
  }
  let mask: string | null = null;
  if (p.cutout) { mask = `${tag}.matte.mp4`; await matte(file, W, H, frames, rate, mask, { signal: o.signal, onProgress: show(p.reverse ? 0.45 : 0.3, 1) }); }
  await Promise.all(temp.map((f) => fs.rm(f, { force: true })));
  return { file, matte: mask, fps: rate };
}

/** Level of the steady background noise in dB, from the quiet moments of the recording. */
async function noiseFloor(file: string, signal?: AbortSignal): Promise<number> {
  const rate = 48000, size = rate / 20, bins = new Array<number>(121).fill(0); let sum = 0, count = 0, odd: Buffer | null = null;
  await new Promise<void>((ok, bad) => {
    const p = spawn(FFMPEG, limitThreads(['-v', 'error', '-i', file, '-map', '0:a:0', '-af', 'highpass=f=80', '-ac', '1', '-ar', String(rate), '-f', 's16le', '-']), { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }), stop = () => p.kill();
    signal?.addEventListener('abort', stop, { once: true });
    p.stdout.on('data', (d: Buffer) => { const x: Buffer = odd ? Buffer.concat([odd, d]) : d; for (let i = 0; i + 1 < x.length; i += 2) { const v = x.readInt16LE(i) / 32768; sum += v * v; if (++count === size) { bins[Math.min(120, Math.max(0, Math.round(-10 * Math.log10(sum / size + 1e-12))))]++; sum = 0; count = 0; } } odd = x.length % 2 ? x.subarray(x.length - 1) : null; });
    p.on('error', bad); p.on('close', () => { signal?.removeEventListener('abort', stop); if (signal?.aborted) bad(new CancelledError()); else ok(); });
  });
  const heard = bins.slice(0, 76), all = heard.reduce((x, y) => x + y, 0), at = (part: number) => { let n = 0; for (let db = 75; db >= 0; db--) { n += heard[db]; if (n >= all * part) return -db; } return -75; };
  return all ? Math.min(at(0.06), at(0.8) - 20) : -75;
}
/** Rumble and steady hiss out. Enhancing also adds clarity, softens S sounds and evens out the level. */
async function cleaning(kind: AudioPrep['clean'], file: string, signal?: AbortSignal): Promise<string> {
  if (kind === 'none') return '';
  const less = `highpass=f=80,afftdn=nr=24:nf=${n(Math.max(-80, Math.min(-20, (await noiseFloor(file, signal)) + 8)))}`; if (kind === 'denoise') return less;
  const clear = `${less},equalizer=f=280:t=q:w=1.1:g=-2.5,equalizer=f=3300:t=q:w=1.2:g=3,equalizer=f=9500:t=q:w=1:g=1.5,deesser=i=0.4,acompressor=threshold=-24dB:ratio=3:attack=6:release=140:makeup=1`;
  const log = await ffmpeg(['-i', file, '-map', '0:a:0', '-af', `aresample=48000,aformat=channel_layouts=stereo,${clear},ebur128=framelog=quiet`, '-f', 'null', '-'], { signal, label: 'voice level' }), I = Number(/Integrated loudness:\s+I:\s+(-?[\d.]+)/.exec(log)?.[1] ?? -70);
  // One steady gain, so that pauses are not lifted along with the voice.
  return `${clear},volume=${n(I > -60 ? Math.max(-12, Math.min(24, -16 - I)) : 0)}dB,alimiter=limit=0.84:level=0:attack=3:release=80`;
}
/** Clean or reverse the sound of a file. Whole files are cleaned at once so that trimming never changes the result. */
export async function prepareAudio(p: AudioPrep, file: string, out: string, o: RunOptions = {}) {
  const codec = out.endsWith('.m4a') ? ['-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart'] : ['-c:a', 'pcm_s16le'];
  const range = p.reverse ? ['-ss', n(p.from), '-t', n(p.to - p.from)] : [];
  const af = ['aresample=48000:async=1:first_pts=0', 'aformat=sample_fmts=fltp:channel_layouts=stereo', await cleaning(p.clean, file, o.signal), 'aresample=48000', p.reverse ? `apad,atrim=0:${n(p.to - p.from)},aformat=sample_fmts=s16,areverse` : ''].filter(Boolean).join(',');
  await ffmpeg([...range, '-i', file, '-map', '0:a:0', '-vn', '-af', af, '-ar', '48000', '-ac', '2', ...codec, out], { ...o, duration: Math.max(0.1, p.to - p.from), label: 'sound clean-up' });
}

/** Make the small copy that the browser preview plays. Returns the file extension. */
export async function makePreview(p: VideoPrep | AudioPrep, src: { file: string; proxy: string; still: boolean }, outBase: string, workDir: string, o: RunOptions = {}): Promise<string> {
  await fs.mkdir(path.dirname(outBase), { recursive: true }); await fs.mkdir(workDir, { recursive: true });
  const ext = previewExt(p, src.still), part = path.join(workDir, `out.${ext}`);
  try {
    if (p.type === 'audio') await prepareAudio(p, src.file, part, o);
    else {
      const r = await prepareVideo(p, { file: src.proxy, proxy: src.proxy }, { start: p.from, end: p.to }, path.join(workDir, 'prep'), src.still ? 1280 : 960, { signal: o.signal, onProgress: (f) => o.onProgress?.(f * 0.85) });
      const join = r.matte ? ['-i', r.file, '-i', r.matte, '-filter_complex', '[1:v][0:v]scale2ref=flags=bicubic[m][c];[m]format=gray[g];[c][g]alphamerge[v]', '-map', '[v]'] : ['-i', r.file];
      const enc = ext === 'png' ? ['-frames:v', '1'] : ext === 'webm' ? ['-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '34', '-g', '12', '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1', '-auto-alt-ref', '0'] : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-g', '12', '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart'];
      await ffmpeg([...join, '-an', ...enc, part], { signal: o.signal, label: 'preview copy' });
    }
    await fs.rename(part, `${outBase}.${ext}`); o.onProgress?.(1); return ext;
  } finally { await fs.rm(workDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 }).catch(() => {}); }
}
export const previewExt = (p: VideoPrep | AudioPrep, still: boolean) => (p.type === 'audio' ? 'm4a' : still ? 'png' : p.cutout ? 'webm' : 'mp4');

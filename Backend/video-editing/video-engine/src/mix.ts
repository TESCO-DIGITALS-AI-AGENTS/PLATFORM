import fs from 'node:fs/promises';
import path from 'node:path';
import { type Asset, type AudioItem, type Clip, type Overlay, type Timeline, audioGain, audioPrep, clipGain, layerGain, layerSource, layout, prepKey, speechIn, speechRanges, speedSteps } from '@ave/shared';
import { findSpeech } from './ingest';
import { n, prepareAudio } from './prepare';
import { ffmpeg } from './run';

export interface MixInput { assets: Asset[]; original: (id: string) => string; workDir: string; signal?: AbortSignal }
const PCM = ['-ar', '48000', '-ac', '2'];
const STEREO = 'aresample=48000:async=1,aformat=sample_fmts=fltp:channel_layouts=stereo';
const atempo = (v: number) => { const out: string[] = []; while (v < 0.5) { out.push('atempo=0.5'); v /= 0.5; } while (v > 2) { out.push('atempo=2'); v /= 2; } out.push(`atempo=${n(v)}`); return out.join(','); };
const RATE = 1000;

/** Mix clip sound, layers, voice, music and effects into one WAV. Every level comes from the same functions the preview uses. Returns null when the edit is silent. */
export async function mixAudio(r: MixInput, t: Timeline, seconds: number): Promise<string | null> {
  const lay = layout(t);
  let assets = r.assets;
  // Files from before voice detection existed are listened to now.
  if (t.audio.some((a) => a.duck && a.kind === 'music')) assets = await Promise.all(assets.map(async (a) => (a.hasAudio && a.role !== 'music' && a.role !== 'sfx' && !a.analysis?.speech && !speechIn(a).length ? { ...a, analysis: { ...(a.analysis as any), speech: await findSpeech(r.original(a.id), r.workDir, r.signal).catch((e) => { if (e.name === 'CancelledError') throw e; return []; }) } } : a)));
  const get = (id: string | null) => assets.find((a) => a.id === id), speech = speechRanges(t, assets, lay);
  const cleaned = new Map<string, string>();
  /** The file to read, and where to start in it, after any clean-up or reversing. */
  const source = async (x: Clip | Overlay | AudioItem, a: Asset, range: { start: number; end: number }) => {
    const p = audioPrep(x as any, a, range); if (!p) return { file: r.original(a.id), start: range.start };
    const key = `${a.id}_${prepKey(p)}`; let file = cleaned.get(key);
    if (!file) { file = path.join(r.workDir, `clean_${cleaned.size}.wav`); await prepareAudio(p, r.original(a.id), file, { signal: r.signal }); cleaned.set(key, file); }
    return { file, start: Math.max(0, p.reverse ? p.to - range.end : range.start) };
  };
  interface Src { args: string[]; filter: string; at: number; gain: string }
  const list: Src[] = [];
  const envelope = async (len: number, at: (s: number) => number) => {
    const size = Math.ceil(len * RATE) + RATE / 2, data = new Float32Array(size); for (let i = 0; i < size; i++) data[i] = at(Math.min(i / RATE, len)) / 4;
    const file = path.join(r.workDir, `gain_${list.length}.f32`); await fs.writeFile(file, Buffer.from(data.buffer)); return file;
  };
  const paced = (steps: [number, number][], src: number) => {
    if (steps.length === 1) return Math.abs(steps[0][1] - 1) > 0.001 ? `,${atempo(steps[0][1])}` : '';
    let at = 0;
    return `,asplit=${steps.length}${steps.map((_, k) => `[#s${k}]`).join('')};` + steps.map(([fr, v], k) => { const a = at; at += fr * src; return `[#s${k}]atrim=${n(a)}:${n(at)},asetpts=PTS-STARTPTS,${atempo(v)}[#t${k}]`; }).join(';') + `;${steps.map((_, k) => `[#t${k}]`).join('')}concat=n=${steps.length}:v=0:a=1`;
  };
  for (const [i, p] of lay.clips.entries()) {
    const c = p.clip, a = get(c.assetId); if (c.kind !== 'video' || (c.volume === 0 && !c.keys.volume?.length) || !a?.hasAudio || p.from / t.fps >= seconds) continue;
    const len = p.frames / t.fps, src = c.end - c.start, s = await source(c, a, c);
    // A few milliseconds of fade on hard cuts prevents clicks.
    const inn = Math.max(0.008, p.overlap / t.fps), out = Math.max(0.008, (lay.clips[i + 1]?.overlap ?? 0) / t.fps);
    list.push({ args: ['-ss', n(s.start), '-t', n(src), '-i', s.file], filter: `${STEREO}${paced(speedSteps(c), src)},apad,atrim=0:${n(len)}`, at: p.from / t.fps, gain: await envelope(len, (x) => clipGain(c, x, len, inn, out)) });
  }
  for (const o of t.overlays) {
    const a = get(o.assetId); if (o.kind !== 'video' || o.hidden || (o.volume === 0 && !o.keys.volume?.length) || !a?.hasAudio || o.start >= seconds) continue;
    const g = layerSource(o), s = await source(o, a, g), len = Math.min(o.duration, seconds - o.start);
    list.push({ args: ['-ss', n(s.start), '-t', n(g.end - g.start), '-i', s.file], filter: `${STEREO}${paced([[1, o.speed]], g.end - g.start)},apad,atrim=0:${n(len)}`, at: o.start, gain: await envelope(len, (x) => layerGain(o, x)) });
  }
  for (const a of t.audio) {
    const asset = get(a.assetId); if (!asset?.hasAudio || (a.volume === 0 && !a.keys.volume?.length)) continue;
    const len = Math.min(a.duration, seconds - a.start); if (len <= 0) continue;
    const s = await source(a, asset, { start: a.offset, end: a.offset + len }), gain = audioGain(a, speech);
    if (a.loop) list.push({ args: ['-stream_loop', '-1', '-ss', n(s.start), '-t', n(len), '-i', s.file], filter: `${STEREO},atrim=0:${n(len)}`, at: a.start, gain: await envelope(len, gain) });
    else list.push({ args: ['-ss', n(s.start), '-t', n(len), '-i', s.file], filter: `${STEREO},apad,atrim=0:${n(len)}`, at: a.start, gain: await envelope(len, gain) });
  }
  if (!list.length) return null;

  // Mix in batches so that long edits never open hundreds of files at once.
  const mixed: string[] = [];
  for (let i = 0; i < list.length; i += 16) {
    const part = list.slice(i, i + 16), file = path.join(r.workDir, `mix_${i}.wav`);
    const graph = part.flatMap((x, k) => [`[${k * 2}:a:0]${x.filter.replace(/#/g, `c${k}_`)}[a${k}]`, `[${k * 2 + 1}:a:0]aresample=48000,volume=4,pan=stereo|c0=c0|c1=c0,aformat=sample_fmts=fltp:channel_layouts=stereo[g${k}]`, `[a${k}][g${k}]amultiply,adelay=${Math.round(x.at * 48000)}S:all=1[m${k}]`]);
    graph.push(`${part.map((_, k) => `[m${k}]`).join('')}amix=inputs=${part.length}:normalize=0:duration=longest,apad,atrim=0:${n(seconds)}[out]`);
    await ffmpeg([...part.flatMap((x) => [...x.args, '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', x.gain]), '-filter_complex', graph.join(';'), '-map', '[out]', ...PCM, '-c:a', 'pcm_f32le', file], { signal: r.signal, label: 'audio mix' });
    mixed.push(file);
  }
  const fades = [t.fadeIn > 0 ? `afade=t=in:d=${n(t.fadeIn)}` : '', t.fadeOut > 0 ? `afade=t=out:st=${n(Math.max(0, seconds - t.fadeOut))}:d=${n(t.fadeOut)}` : ''];
  const out = path.join(r.workDir, 'audio.wav');
  await ffmpeg([...mixed.flatMap((m) => ['-i', m]), '-filter_complex', `${mixed.map((_, i) => `[${i}:a]`).join('')}amix=inputs=${mixed.length}:normalize=0:duration=longest,${[`volume=${n(t.masterVolume)}`, 'alimiter=limit=0.89:level=0:attack=3:release=60', ...fades, 'apad', `atrim=0:${n(seconds)}`].filter(Boolean).join(',')}[out]`, '-map', '[out]', ...PCM, '-c:a', 'pcm_s24le', out], { signal: r.signal, label: 'audio master' });
  return out;
}

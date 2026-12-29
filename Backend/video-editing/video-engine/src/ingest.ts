import fs from 'node:fs/promises';
import path from 'node:path';
import type { Analysis, Scene, Transcript } from '@ave/shared';
import { whisperDir } from './env';
import { type Probe, probe } from './probe';
import { type RunOptions, MediaError, ffmpeg, python } from './run';

export const TONEMAP = 'zscale=t=linear:npl=100,format=gbrpf32le,tonemap=hable:desat=0,zscale=p=bt709:t=bt709:m=bt709:r=tv,format=yuv420p';
/** Label the picture so that browsers and players show the same colours. */
export const BT709 = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];
export type Stage = (stage: string, progress: number) => void;

/** Everything derived from an upload. The original file is only ever read. */
export async function ingest(file: string, dir: string, info: Probe, isMusic: boolean | 'both', stage: Stage, signal?: AbortSignal): Promise<{ analysis: Analysis; duration: number }> {
  await fs.mkdir(dir, { recursive: true });
  const analysis: Analysis = { scenes: [], samples: [], peaks: [], loudness: null, silences: [], beats: [], bpm: 0, sprite: null };
  let duration = info.duration;

  if (info.kind === 'image') {
    stage('Preparing image', 0.3);
    await ffmpeg(['-i', file, '-vf', "scale='min(1920,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease", '-frames:v', '1', path.join(dir, 'proxy.png')], { signal });
    await ffmpeg(['-i', file, '-vf', 'scale=480:480:force_original_aspect_ratio=decrease', '-frames:v', '1', path.join(dir, 'thumb.png')], { signal });
    return { analysis, duration: 0 };
  }

  if (info.kind === 'video') {
    stage('Making an editing copy', 0.02);
    const vf = [info.hdr ? TONEMAP : '', `scale='if(gt(iw,ih),-2,min(540,iw))':'if(gt(iw,ih),min(540,ih),-2)':in_color_matrix=${info.hdr ? 'bt709' : info.matrix}:out_color_matrix=bt709:out_range=tv`, 'setsar=1', 'format=yuv420p'].filter(Boolean).join(',');
    // Frequent keyframes make scrubbing in the browser instant.
    await ffmpeg(['-i', file, '-map', '0:v:0', '-map', '0:a:0?', '-vf', vf, '-fps_mode', 'cfr', '-r', String(Math.min(30, info.fps || 30)), '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '25', '-g', '12', ...BT709, '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '48000', '-movflags', '+faststart', path.join(dir, 'proxy.mp4')],
      { signal, duration: info.duration, onProgress: (p) => stage('Making an editing copy', 0.02 + p * 0.43) });
    const px = await probe(path.join(dir, 'proxy.mp4'));
    duration = info.duration > 0 ? Math.min(info.duration, px.duration + 0.1) : px.duration;
    stage('Detecting scenes', 0.45);
    const r = await python<{ scenes: Scene[]; samples: Analysis['samples'] }>('analyze_video.py', [path.join(dir, 'proxy.mp4'), path.join(dir, 'scenes')], { signal, onProgress: (p) => stage('Detecting scenes', 0.45 + p * 0.3) });
    analysis.scenes = r.scenes; analysis.samples = r.samples;
    const last = analysis.scenes.at(-1); if (last) last.end = Math.min(duration, Math.max(last.end, duration - 0.02));
    stage('Drawing the filmstrip', 0.76);
    const count = Math.min(100, Math.max(4, Math.ceil(duration * 2))), th = 90, tw = Math.round((th * info.width) / info.height / 2) * 2;
    await ffmpeg(['-i', path.join(dir, 'proxy.mp4'), '-vf', `fps=${count / duration},scale=${tw}:${th},tile=${count}x1:nb_frames=${count}`, '-frames:v', '1', '-q:v', '5', path.join(dir, 'sprite.jpg')], { signal });
    analysis.sprite = { url: 'sprite.jpg', count, width: tw, height: th };
    const best = [...analysis.scenes].sort((a, b) => b.score - a.score)[0];
    if (best?.thumb) await fs.copyFile(path.join(dir, 'scenes', best.thumb), path.join(dir, 'thumb.jpg'));
  }

  if (info.hasAudio) {
    stage('Listening to the audio', 0.82);
    if (info.kind === 'audio') await ffmpeg(['-i', file, '-map', '0:a:0', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', path.join(dir, 'proxy.m4a')], { signal });
    const wav = path.join(dir, 'analysis.wav');
    await ffmpeg(['-i', file, '-map', '0:a:0', '-ac', '1', '-ar', '22050', '-c:a', 'pcm_s16le', wav], { signal });
    const r = await python<{ peaks: number[]; loud: number[]; beats: number[]; bpm: number }>('analyze_audio.py', [wav, ...(isMusic || info.kind === 'audio' ? ['--beats'] : [])], { signal });
    Object.assign(analysis, { peaks: r.peaks, beats: r.beats, bpm: r.bpm });
    analysis.speech = isMusic === true ? [] : await findSpeech(file, dir, signal);
    const log = await ffmpeg(['-i', wav, '-af', 'silencedetect=noise=-38dB:d=0.6,ebur128=framelog=quiet:peak=true', '-f', 'null', '-'], { signal });
    const I = Number(/Integrated loudness:\s+I:\s+(-?[\d.]+|-inf)/.exec(log)?.[1] ?? -70), P = Number(/Peak:\s+(-?[\d.]+)/.exec(log)?.[1] ?? -90);
    analysis.loudness = { integrated: Number.isFinite(I) ? I : -70, peak: Number.isFinite(P) ? P : -90, silent: !(I > -60) };
    const starts = [...log.matchAll(/silence_start: (-?[\d.]+)/g)].map((m) => Math.max(0, +m[1])), ends = [...log.matchAll(/silence_end: ([\d.]+)/g)].map((m) => +m[1]);
    analysis.silences = starts.map((s, i) => [s, ends[i] ?? duration]);
    const top = Math.max(0.001, ...r.loud);
    for (const s of analysis.scenes) {
      const part = r.loud.slice(Math.floor(s.start * 2), Math.max(Math.floor(s.start * 2) + 1, Math.ceil(s.end * 2)));
      s.loudness = Math.round((part.reduce((a, b) => a + b, 0) / Math.max(1, part.length) / top) * 1000) / 1000;
    }
    await fs.rm(wav, { force: true });
    if (info.kind === 'audio') await ffmpeg(['-i', file, '-filter_complex', '[0:a:0]aformat=channel_layouts=mono,showwavespic=s=480x270:colors=0xe5484d[w]', '-map', '[w]', '-frames:v', '1', path.join(dir, 'thumb.png')], { signal });
  }
  stage('Ready', 1);
  return { analysis, duration };
}

/** The seconds in which someone is speaking. Quick, because nothing is written down. */
export async function findSpeech(file: string, workDir: string, signal?: AbortSignal): Promise<[number, number][]> {
  await fs.mkdir(workDir, { recursive: true });
  const wav = path.join(workDir, `voice-${Date.now()}.wav`);
  try {
    await ffmpeg(['-i', file, '-map', '0:a:0', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wav], { signal });
    return (await python<{ speech: [number, number][] }>('find_speech.py', [wav], { signal })).speech;
  } finally { await fs.rm(wav, { force: true }); }
}

/** Where a separate recording lines up with the sound of a video: the time in `recording` that matches the start of `video`. */
export async function matchSound(video: string, recording: string, workDir: string, signal?: AbortSignal): Promise<number> {
  await fs.mkdir(workDir, { recursive: true });
  const id = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`, wavs = [path.join(workDir, `sync-${id}-a.wav`), path.join(workDir, `sync-${id}-b.wav`)];
  try {
    for (const [i, f] of [video, recording].entries()) await ffmpeg(['-i', f, '-map', '0:a:0', '-ac', '1', '-ar', '8000', '-c:a', 'pcm_s16le', wavs[i]], { signal }).catch((e) => { throw e.name === 'CancelledError' ? e : new MediaError('One of these files has no sound to compare.', e.detail); });
    const r = await python<{ offset: number; confidence: number; margin: number }>('sync_audio.py', wavs, { signal });
    if (r.confidence < 6 || r.margin < 1.25) throw new MediaError('These two recordings do not seem to contain the same sound, so they cannot be lined up automatically.', JSON.stringify(r));
    return r.offset;
  } finally { await Promise.all(wavs.map((w) => fs.rm(w, { force: true }))); }
}
export async function transcribe(file: string, workDir: string, language: string | undefined, o: RunOptions): Promise<Transcript> {
  await fs.mkdir(workDir, { recursive: true });
  const wav = path.join(workDir, `speech-${Date.now()}.wav`);
  try {
    await ffmpeg(['-i', file, '-map', '0:a:0', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wav], o).catch((e) => { throw e.name === 'CancelledError' ? e : new MediaError('This file has no sound to transcribe.', e.detail); });
    const r = await python<Transcript>('transcribe.py', [wav, whisperDir(), ...(language ? [language] : [])], o);
    return { language: r.language, segments: r.segments };
  } finally { await fs.rm(wav, { force: true }); }
}
/** Make an MP3 of a file's sound. Sound that is already MP3, as in most .mpeg voice notes, is moved over without losing quality. */
export const toMp3 = (file: string, out: string, codec: string, o: RunOptions = {}) => ffmpeg(['-i', file, '-map', '0:a:0', '-vn', ...(codec === 'mp3' ? ['-c:a', 'copy'] : ['-c:a', 'libmp3lame', '-q:a', '1']), '-f', 'mp3', out], o);
/** Save the sound of a video as its own file. */
export const extractAudio = (file: string, out: string) => ffmpeg(['-i', file, '-map', '0:a:0', '-vn', ...(out.endsWith('.wav') ? ['-c:a', 'pcm_s16le'] : ['-c:a', 'libmp3lame', '-q:a', '1']), out]);

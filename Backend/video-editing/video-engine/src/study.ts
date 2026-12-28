import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ReferenceStudy } from '@ave/shared';
import { probe } from './probe';
import { MediaError, type RunOptions, ffmpeg, python } from './run';

/** One frame as a JPEG no larger than `size`, with a box drawn on it if one is given. */
export async function grabFrame(file: string, at: number, o: { size?: number; box?: { x: number; y: number; w: number; h: number }; signal?: AbortSignal } = {}): Promise<Buffer> {
  const out = path.join(os.tmpdir(), `ave-frame-${randomUUID()}.jpg`), n = o.size ?? 768, b = o.box, f = (v: number) => Math.min(1, Math.max(0, v)).toFixed(4), x = b ? f(b.x - b.w / 2) : '', y = b ? f(b.y - b.h / 2) : '';
  try { await ffmpeg(['-ss', Math.max(0, at).toFixed(3), '-i', file, '-frames:v', '1', '-vf', `scale=${n}:${n}:force_original_aspect_ratio=decrease${b ? `,drawbox=x=iw*${x}:y=ih*${y}:w=iw*${f(b.w)}:h=ih*${f(b.h)}:color=lime:t=3` : ''}`, '-q:v', '3', out], { signal: o.signal, label: 'frame' }); return await fs.readFile(out); }
  finally { await fs.rm(out, { force: true }); }
}

export interface TrackPoint { t: number; x: number; y: number; w: number; h: number }
export interface Track { points: TrackPoint[]; /** Parts where it could not be seen, in source seconds. */ lost: [number, number][]; /** Share of frames in which it was found. */ held: number }
/** Follow something through part of a video. The box is its centre and size at the time `at`, as fractions of the picture. */
export async function trackObject(file: string, range: { start: number; end: number }, at: number, box: { x: number; y: number; w: number; h: number }, o: RunOptions = {}): Promise<Track> {
  const r = await python<{ points: number[][]; lost: [number, number][]; held: number }>('track_object.py', [file, range.start, range.end, at, box.x, box.y, box.w, box.h].map(String), o);
  if (r.held < 0.5) throw new MediaError('It could not be followed: it is hidden, too small or moves too fast in most of the shot. Try a clearer moment, a larger area or a shorter part.');
  return { points: r.points.map(([t, x, y, w, h]) => ({ t, x, y, w, h })), lost: r.lost, held: r.held };
}

/** Measure the editing of a reference video. Its beats come from the analysis made when it was uploaded. */
export async function studyReference(original: string, proxy: string, workDir: string, sound: { bpm: number; beats: number[]; speech: [number, number][]; loudness: number | null } | null, o: RunOptions = {}): Promise<ReferenceStudy> {
  await fs.mkdir(workDir, { recursive: true });
  const info = await probe(original), wav = path.join(workDir, `study-${Date.now()}.wav`);
  try {
    if (info.hasAudio) await ffmpeg(['-i', original, '-map', '0:a:0', '-ac', '1', '-ar', '22050', '-c:a', 'pcm_s16le', wav], { signal: o.signal });
    const r = await python<Pick<ReferenceStudy, 'shots' | 'colour' | 'soundOnCuts' | 'fps' | 'seconds'>>('study_reference.py', [proxy, ...(info.hasAudio ? [wav] : [])], o);
    const len = r.shots.map((s) => s.end - s.start), cuts = r.shots.slice(1).map((s) => s.start), near = 0.07;
    const beats = (sound?.beats ?? []).filter((b) => b <= r.seconds), music = beats.length > 7 && cuts.length ? { bpm: Math.round(sound!.bpm), onBeat: cuts.filter((c) => beats.some((b) => Math.abs(b - c) <= near)).length / cuts.length, chance: Math.min(1, (beats.length * near * 2) / r.seconds) } : null;
    return { ...r, width: info.width, height: info.height, fps: info.fps || r.fps, shotLength: { average: r.seconds / len.length, shortest: Math.min(...len), longest: Math.max(...len), opening: len[0] }, music,
      speech: sound?.speech.length ? Math.min(1, sound.speech.reduce((n, [a, b]) => n + b - a, 0) / r.seconds) : 0, loudness: sound?.loudness ?? null };
  } finally { await fs.rm(wav, { force: true }); }
}

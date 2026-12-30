import fs from 'node:fs/promises';
import path from 'node:path';
import type { Matrix } from '@ave/shared';
import { FFMPEG, THREADS, limitThreads } from './env';
import { BT709 } from './ingest';
import { type RunOptions, python } from './run';

/** Frames from FFmpeg. cmd holds the inputs and filters; it must give exactly w x h. */
export interface Source { cmd: string[]; w: number; h: number; alpha?: boolean; still?: boolean }
export interface FramePose {
  /** Picture pixels to frame pixels. */ m: Matrix; /** Opacity. */ o: number; /** Blur radius of the picture. */ s?: number;
  /** Blur across and down, after everything else. */ bx?: number; by?: number; /** Red and blue split. */ split?: number;
  /** Reveal shape and how far it has opened. */ r?: ['left' | 'wipe' | 'circle' | 'clock', number];
  /** Blur shape in this frame, when it follows something: x, y, width and height as fractions. */ a?: [number, number, number, number];
  /** Where the vignette goes. Empty means it fills the frame. */ v?: Matrix | null;
}
export interface ComposeLayer extends Source {
  from: number; frames: number; poses: FramePose[];
  fill?: Source | { sigma: number } | { color: [number, number, number] };
  key?: { p: number[]; lo: number; hi: number; spill: number[] };
  /** Where the picture sits inside the frame when it is shown whole: left, top, right, bottom in pixels. Outside it is see-through. */
  hold?: [number, number, number, number]; lut?: { matrix: number[][]; curves: number[][] };
  mask?: object; blur?: object; vignette?: number; bw?: number; bh?: number; grain?: number; flow?: number; shutter?: number; blend?: string;
}
export interface ComposeJob { w: number; h: number; fps: number; frames: number; base?: Source; layers: ComposeLayer[]; letterbox?: number; flash?: ({ o: number; c: [number, number, number]; x: number | null } | null)[]; out: string[] }

/** Intermediate files: visually lossless and quick. */
export const MEZZ = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '10', '-pix_fmt', 'yuv420p', ...BT709, '-video_track_timescale', '90000', '-an'];
/** Filters that turn drawn RGB frames into standard video, and back. */
export const TO_VIDEO = 'scale=out_color_matrix=bt709:out_range=tv:flags=bicubic+accurate_rnd+full_chroma_int,format=yuv420p,setsar=1';
export const TO_RGB = 'scale=in_color_matrix=bt709:in_range=tv:flags=bicubic+accurate_rnd+full_chroma_int,format=bgr24';
const tidy = (m: Matrix) => m.map((v) => Math.round(v * 1e6) / 1e6);

export async function compose(job: ComposeJob, file: string, o: RunOptions = {}): Promise<void> {
  const layers = job.layers.map((l) => ({ ...l, poses: l.poses.map((p) => ({ ...p, m: tidy(p.m), v: p.v ? tidy(p.v) : null })) }));
  const held = (s: Source): Source => ({ ...s, cmd: limitThreads(s.cmd, THREADS, true) });
  for (const l of layers) { l.cmd = limitThreads(l.cmd, THREADS, true); if (l.fill && 'cmd' in l.fill) l.fill = held(l.fill); }
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify({ ...job, base: job.base && held(job.base), layers, out: limitThreads(job.out), ffmpeg: FFMPEG }));
  try { await python('compose.py', [file], o); } finally { await fs.rm(file, { force: true }); }
}

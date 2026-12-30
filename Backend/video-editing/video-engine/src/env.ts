import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const FFMPEG: string = process.env.FFMPEG_PATH || require('ffmpeg-static');
export const FFPROBE: string = process.env.FFPROBE_PATH || require('@ffprobe-installer/ffprobe').path;
/** How many threads each FFmpeg step may use. 0 leaves it to FFmpeg, which counts the processors of the whole machine.
 * On a rented server that is far more than the service may use, and every thread takes memory, so the online server sets this. */
export const THREADS = Math.max(0, Math.floor(Number(process.env.FFMPEG_THREADS) || 0));
/** Hold FFmpeg to `max` threads: for each input, each encoder and the filters. `inputsOnly` is for a command that is finished elsewhere. */
export function limitThreads(args: string[], max = THREADS, inputsOnly = false): string[] {
  if (!max) return args;
  const t = String(max), out = ['-filter_threads', t, '-filter_complex_threads', t]; let encoder = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-i') out.push('-threads', t);
    out.push(args[i]);
    if (args[i] === '-c:v' && args[i + 1] !== 'copy') { out.push(args[++i], '-threads', t); encoder = true; }
    else if (args[i] === '-x265-params') out.push(`${args[++i]}:pools=${t}:frame-threads=1`);
    else if (args[i] === '-i') out.push(args[++i]);
  }
  if (!encoder && !inputsOnly) out.splice(-1, 0, '-threads', t);
  return out;
}
const venv = path.join(ROOT, 'tools/venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
export const PYTHON = process.env.PYTHON_PATH || venv;
export const MATTE_MODEL = path.join(ROOT, 'models/u2netp.onnx');
export const whisperDir = () => path.join(ROOT, 'models', `whisper-${process.env.WHISPER_MODEL || 'base'}`);
export const pyScript = (name: string) => path.join(ROOT, 'python', name);

export function engineStatus() {
  return {
    ffmpeg: fs.existsSync(FFMPEG), ffprobe: fs.existsSync(FFPROBE), python: fs.existsSync(PYTHON),
    whisper: fs.existsSync(path.join(whisperDir(), 'model.bin')), backgroundRemoval: fs.existsSync(MATTE_MODEL),
  };
}

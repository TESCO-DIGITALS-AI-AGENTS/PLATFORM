import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const FFMPEG: string = process.env.FFMPEG_PATH || require('ffmpeg-static');
export const FFPROBE: string = process.env.FFPROBE_PATH || require('@ffprobe-installer/ffprobe').path;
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

import { spawn } from 'node:child_process';
import readline from 'node:readline';
import { FFMPEG, PYTHON, limitThreads, pyScript } from './env';

export class CancelledError extends Error { constructor() { super('Cancelled'); this.name = 'CancelledError'; } }
/** An error whose message is safe and useful to show to the person using the app. */
export class MediaError extends Error { constructor(message: string, readonly detail = '') { super(message); this.name = 'MediaError'; } }

export const OUT_OF_MEMORY = 'The server ran out of memory while working on this file. Try again, or use a smaller or shorter file.';
/** The system ends a program with SIGKILL when memory runs out. A cancelled step is handled before this is asked. */
const explain = (log: string, killed: NodeJS.Signals | null): string => {
  if (killed === 'SIGKILL') return OUT_OF_MEMORY;
  const l = log.toLowerCase();
  if (l.includes('no space left')) return 'The disk is full. Free some space and try again.';
  if (l.includes('invalid data found') || l.includes('moov atom not found')) return 'The file is damaged or was not fully uploaded.';
  if (l.includes('cannot allocate memory') || l.includes('malloc')) return 'The computer ran out of memory. Close other programs or export at a lower resolution.';
  if (l.includes('unknown decoder') || l.includes('decoder not found') || l.includes('could not find codec')) return 'This file uses a format that cannot be decoded.';
  if (l.includes('no such file')) return 'A media file this project needs is missing from storage.';
  return 'Video processing failed.';
};

export interface RunOptions { signal?: AbortSignal; onProgress?: (fraction: number) => void; duration?: number; label?: string }

/** Run FFmpeg. Progress is reported against `duration` seconds of output. Returns the log. */
export function ffmpeg(args: string[], o: RunOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    if (o.signal?.aborted) return reject(new CancelledError());
    const p = spawn(FFMPEG, ['-hide_banner', '-nostdin', '-y', '-progress', 'pipe:1', '-nostats', ...limitThreads(args)], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '';
    const stop = () => p.kill('SIGKILL');
    o.signal?.addEventListener('abort', stop, { once: true });
    readline.createInterface({ input: p.stdout }).on('line', (line) => {
      const m = /^out_time_us=(\d+)/.exec(line);
      if (m && o.duration) o.onProgress?.(Math.min(1, Number(m[1]) / 1e6 / o.duration));
    });
    p.stderr.on('data', (d) => { log += d; if (log.length > 400_000) log = log.slice(-300_000); });
    p.on('error', (e) => reject(new MediaError('FFmpeg could not be started. Run "npm run setup".', e.message)));
    p.on('close', (code, killed) => {
      o.signal?.removeEventListener('abort', stop);
      if (o.signal?.aborted) reject(new CancelledError());
      else if (code === 0) resolve(log);
      else reject(new MediaError(explain(log, killed), `${o.label ?? 'ffmpeg'} exited ${killed ?? code}\n${log.slice(-3000)}`));
    });
  });
}

export function python<T>(script: string, args: string[], o: RunOptions = {}): Promise<T> {
  return new Promise((resolve, reject) => {
    if (o.signal?.aborted) return reject(new CancelledError());
    const p = spawn(PYTHON, [pyScript(script), ...args], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1', HF_HUB_OFFLINE: '1' } });
    let result: T | null = null, message = '', err = '';
    const stop = () => p.kill('SIGKILL');
    o.signal?.addEventListener('abort', stop, { once: true });
    readline.createInterface({ input: p.stdout }).on('line', (line) => {
      try {
        const m = JSON.parse(line);
        if (m.type === 'progress') o.onProgress?.(m.value); else if (m.type === 'result') result = m; else if (m.type === 'error') message = m.message;
      } catch { /* library chatter */ }
    });
    p.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    p.on('error', (e) => reject(new MediaError('Python could not be started. Run "npm run setup".', e.message)));
    p.on('close', (code, killed) => {
      o.signal?.removeEventListener('abort', stop);
      if (o.signal?.aborted) reject(new CancelledError());
      else if (code === 0 && result) resolve(result);
      else reject(new MediaError(message || (killed === 'SIGKILL' ? OUT_OF_MEMORY : 'Analysis failed.'), `${script} exited ${killed ?? code}\n${err}`));
    });
  });
}

/** What is installed, what works, and what is missing. */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ENGINE, FFMPEG, HOME, engineStatus } from './engine';
const run = (c: string, a: string[]) => { try { return execFileSync(c, a, { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); } catch { return ''; } };
export function doctor(): { ok: boolean; text: string } {
  const e = engineStatus(), pf = process.env.ProgramFiles ?? 'C:/Program Files', local = process.env.LOCALAPPDATA ?? '', adobe = fs.existsSync(path.join(pf, 'Adobe')) ? fs.readdirSync(path.join(pf, 'Adobe')) : [], rem = path.join(ENGINE, 'node_modules/remotion/package.json');
  const must: [string, boolean, string][] = [
    ['FFmpeg (cutting, colour, sound, export)', e.ffmpeg, /version (\S+)/.exec(run(FFMPEG, ['-version']))?.[1] ?? ''], ['FFprobe (reading and checking files)', e.ffprobe, ''],
    ['Remotion (titles, logos, motion graphics)', fs.existsSync(rem), fs.existsSync(rem) ? JSON.parse(fs.readFileSync(rem, 'utf8')).version : ''], ['Python tools (scenes, beats, tracking)', e.python, ''],
    ['Whisper (speech to captions)', e.whisper, ''], ['Background removal model', e.backgroundRemoval, ''], ['Built-in music and effects', fs.existsSync(path.join(ENGINE, 'library/library.json')), ''],
  ];
  const find = (name: string, ok: boolean, without: string): [string, boolean, string] => [name, ok, ok ? 'installed' : without];
  const more = [
    find('DaVinci Resolve', fs.existsSync(path.join(pf, 'Blackmagic Design/DaVinci Resolve/Resolve.exe')), 'not installed. Not needed; "handoff" writes files it can open'),
    find('Adobe Premiere Pro', adobe.some((x) => /Premiere/.test(x)), 'not installed. Not needed; "handoff" writes files it can open'),
    find('Adobe After Effects', adobe.some((x) => /After Effects/.test(x)), 'not installed. Remotion does the motion graphics'),
    find('CapCut', !!local && fs.existsSync(path.join(local, 'CapCut')), 'not installed. Not needed'),
  ];
  const free = fs.statfsSync(HOME), gb = (free.bavail * free.bsize) / 1e9, ram = os.totalmem() / 1e9;
  return { ok: must.every((m) => m[1]), text: [...must.map(([n, ok, d]) => `  ${ok ? 'OK     ' : 'MISSING'} ${n}${d ? `  ${d}` : ''}`), '', ...more.map(([n, ok, d]) => `  ${ok ? 'OK     ' : '-      '} ${n}: ${d}`),
    '', `  Computer: ${os.cpus()[0].model.trim()}, ${ram.toFixed(0)} GB memory, ${gb.toFixed(0)} GB free on this drive`, ...(ram < 12 ? ['  4K works but is slow on this computer. Close other programs first.'] : []), ...(gb < 10 ? ['  Little disk space is left. A long 4K render needs more than 10 GB.'] : []), ...(must.every((m) => m[1]) ? [] : ['', `  To install what is missing: run "npm run setup" in ${ENGINE}`])].join('\n') };
}

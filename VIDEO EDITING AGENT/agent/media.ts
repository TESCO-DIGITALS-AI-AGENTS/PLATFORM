/** Bringing media in: copying, analysing, looking at it, listening to it, studying references. */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { type Asset, CACHE, ENGINE, FFMPEG, HOME, type StyleGuide, SKILLS, STYLE_IDS, ffmpeg, findRepeats, ingest, probe, slug, stop, studyReference, transcribe } from './engine';
import { FOLDERS, type Project, assetsOf, change, dirOf, inProject, load, mediaDir, mediaFile, nextVersion, readAsset, saveAsset, seal, writeSafe } from './project';

const KINDS = { video: ['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v'], audio: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'opus'], image: ['jpg', 'jpeg', 'png', 'webp'] };
const extOf = (f: string) => path.extname(f).slice(1).toLowerCase();
const known = (f: string) => Object.values(KINDS).some((l) => l.includes(extOf(f)));
export type Role = Asset['role'];
const guess = (f: string, folder: 'footage' | 'reference'): Role => {
  const n = path.basename(f).toLowerCase(), e = extOf(f);
  if (KINDS.audio.includes(e)) return /voice|narrat|\bvo\b|speech|recorder/.test(n) ? 'voiceover' : /sfx|effect|whoosh|hit\b/.test(n) ? 'sfx' : 'music';
  if (KINDS.image.includes(e)) return /logo/.test(n) ? 'logo' : folder === 'reference' ? 'reference' : 'image';
  return folder === 'reference' ? 'reference' : 'footage';
};
export type Say = (line: string) => void;
let last = ''; const stage = (say: Say, name: string) => (s: string) => { const l = `  ${name}: ${s}`; if (l !== last) { last = l; say(l); } };

async function analyse(f: string, dir: string, id: string, name: string, role: Role, extra: Partial<Asset>, say: Say): Promise<Asset> {
  const info = await probe(f), r = await ingest(f, dir, info, role === 'reference' ? 'both' : role === 'music', stage(say, name));
  if (info.kind === 'image') r.analysis.scenes = [{ index: 0, start: 0, end: 0, thumb: '', motion: 0, sharpness: 1, brightness: 0.5, loudness: 0, score: 0.6, flags: [], highlight: false, focusX: 0.5, focusY: 0.5 }];
  return { id, name, kind: info.kind, role, status: 'ready', duration: r.duration, width: info.width, height: info.height, fps: info.fps, hasAudio: info.hasAudio, codec: info.codec, size: info.size, url: '', proxyUrl: '', thumbUrl: '', analysis: r.analysis, transcript: null, described: false, tags: [], license: '', builtin: false, projectId: 'p', createdAt: new Date().toISOString(), ...extra };
}
/** Copy files into the project. The files given are only read. */
export function copyIn(p: Project, files: string[], folder: 'footage' | 'reference'): string[] {
  return files.map((f) => {
    const from = path.resolve(f); if (!fs.existsSync(from) || !fs.statSync(from).isFile()) stop(`There is no file at ${from}.`);
    if (!known(from)) stop(`${path.basename(from)} is not a video, sound or picture this agent can read.`);
    const to = inProject(p.name, folder, path.basename(from)); if (from.toLowerCase() === to.toLowerCase()) return to;
    if (fs.existsSync(to)) { if (fs.statSync(to).size === fs.statSync(from).size) return to; stop(`The project already has a different file called ${path.basename(to)}. Rename the new one first.`); }
    fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL); return to;
  });
}
/** Analyse everything in the footage and reference folders that has not been analysed yet. */
export async function analyseNew(name: string, say: Say, roles: Record<string, Role> = {}): Promise<Asset[]> {
  const p = load(name), done = new Set(Object.values(p.media).map((m) => m.file.toLowerCase())), out: Asset[] = [];
  for (const folder of ['footage', 'reference'] as const) {
    const base = inProject(name, folder);
    for (const rel of fs.readdirSync(base, { recursive: true }).map(String).sort()) {
      const f = path.join(base, rel), key = path.relative(dirOf(name), f);
      if (!fs.statSync(f).isFile() || !known(f) || done.has(key.toLowerCase())) continue;
      let id = slug(path.basename(f, path.extname(f))); const now = load(name); for (let i = 2, b = id; now.media[id]; i++) id = `${b}-${i}`;
      const role = roles[path.basename(f)] ?? guess(f, folder);
      try {
        const original = await seal(p, f), a = await analyse(f, mediaDir(name, id), id, path.basename(f), role, {}, say);
        saveAsset(name, a); change(name, (q) => { q.media[id] = { file: key, original }; if (role === 'logo' && !q.brand.logoAssetId) q.brand.logoAssetId = id; }); out.push(a);
      } catch (e) { say(`  ${path.basename(f)} could not be used: ${(e as Error).message}`); process.exitCode = 1; }
    }
  }
  return out;
}
/** A file the agent made itself, such as a voiceover or an animation. */
export async function register(name: string, f: string, role: Role, say: Say): Promise<Asset> {
  const p = load(name); let id = slug(path.basename(f, path.extname(f))); for (let i = 2, b = id; p.media[id]; i++) id = `${b}-${i}`;
  const a = await analyse(f, mediaDir(name, id), id, path.basename(f), role, { license: 'Made by the agent' }, say); saveAsset(name, a);
  change(name, (q) => { q.media[id] = { file: path.relative(dirOf(name), f), original: null }; }); return a;
}
/** Built-in music and sound effects. Analysed once, for their beats and loudness. */
export async function library(say: Say = () => {}): Promise<Asset[]> {
  const lib = path.join(ENGINE, 'library'), all = JSON.parse(fs.readFileSync(path.join(lib, 'library.json'), 'utf8')) as { id: string; name: string; role: Role; tags: string[] }[], out: Asset[] = []; let told = false;
  const one = async (x: (typeof all)[number]) => {
    const dir = path.join(CACHE, 'library', x.id), note = path.join(dir, 'asset.json'), f = path.join(lib, `${x.id}.m4a`), size = fs.statSync(f).size, old: Asset | null = fs.existsSync(note) ? JSON.parse(fs.readFileSync(note, 'utf8')) : null;
    if (old?.size === size) return old;
    if (!told) { told = true; say('  Preparing the built-in music and effects (first time only)'); }
    const a = await analyse(f, dir, `lib-${x.id}`, x.name, x.role, { builtin: true, projectId: null, tags: x.tags, license: 'Composed for this app' }, () => {}); writeSafe(note, JSON.stringify(a)); return a;
  };
  for (let i = 0; i < all.length; i += 3) out.push(...await Promise.all(all.slice(i, i + 3).map(one)));
  return out;
}
export const fileOf = (p: Project, id: string) => (id.startsWith('lib-') ? path.join(ENGINE, 'library', `${id.slice(4)}.m4a`) : p.media[id] ? mediaFile(p, id) : stop(`There is no media called "${id}".`));
export const proxyOf = (p: Project, id: string) => { const lib = id.startsWith('lib-'), dir = lib ? path.join(CACHE, 'library', id.slice(4)) : mediaDir(p.name, id); return ['proxy.mp4', 'proxy.m4a', 'proxy.png'].map((x) => path.join(dir, x)).find((x) => fs.existsSync(x)) ?? fileOf(p, id); };
export const need = (p: Project, id: string) => readAsset(p.name, id) ?? stop(`There is no media called "${id}". This project has: ${Object.keys(p.media).join(', ') || 'none yet'}.`);

export async function write(name: string, id: string, language: string | undefined, say: Say) {
  const p = load(name), a = need(p, id); if (!a.hasAudio) stop(`${a.name} has no sound.`);
  a.transcript = await transcribe(fileOf(p, id), path.join(mediaDir(name, id), 'tmp'), language, { onProgress: () => {} }); saveAsset(name, a); say(`${a.name}: ${a.transcript.segments.length} lines of speech (${a.transcript.language})`); return a;
}

// ---------- Seeing ----------
const FONT = 'C\\:/Windows/Fonts/arialbd.ttf';
/** Frames side by side with their times, as one picture to look at. */
export async function sheet(shots: { file: string; at: number; label: string }[], out: string, o: { cols?: number; cell?: number } = {}): Promise<string> {
  if (!shots.length) return stop('There are no frames to show.');
  const tall = await probe(shots[0].file).then((i) => i.height > i.width), cols = Math.min(shots.length, o.cols ?? (tall ? 8 : 5)), w = o.cell ?? (tall ? 200 : 340), h = Math.round((tall ? w * 16 / 9 : w * 9 / 16) / 2) * 2, tmp = `${out}.parts`;
  fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
  try {
    const one = async (s: typeof shots[number], i: number) => {
      const text = path.join(tmp, `${i}.txt`); fs.writeFileSync(text, s.label);
      const esc = text.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "'\\''");
      await ffmpeg([...(s.at > 0 ? ['-ss', s.at.toFixed(3)] : []), '-i', s.file, '-frames:v', '1', '-vf', `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:0x303030,setsar=1,pad=iw+6:ih+26:3:23:0x101010,drawtext=fontfile='${FONT}':textfile='${esc}':expansion=none:x=6:y=5:fontsize=14:fontcolor=white`, '-pix_fmt', 'yuvj444p', '-q:v', '3', path.join(tmp, `${String(i).padStart(4, '0')}.jpg`)]);
    };
    for (let i = 0; i < shots.length; i += 3) await Promise.all(shots.slice(i, i + 3).map((s, k) => one(s, i + k)));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    await ffmpeg(['-framerate', '1', '-i', path.join(tmp, '%04d.jpg'), '-vf', `tile=${cols}x${Math.ceil(shots.length / cols)}`, '-frames:v', '1', '-q:v', '3', out]); return out;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
export async function look(name: string, id: string, o: { at?: number[]; every?: number }): Promise<string> {
  const p = load(name), a = need(p, id), f = proxyOf(p, id), out = path.join(mediaDir(name, id), o.at ? `look-${o.at.join('_')}.jpg` : o.every ? 'look-even.jpg' : 'look.jpg');
  if (a.kind === 'audio') stop(`${a.name} is sound only.`);
  if (a.kind === 'image') return sheet([{ file: f, at: 0, label: a.name }], out, { cell: 900 });
  if (o.at) return sheet(o.at.map((t) => ({ file: f, at: Math.min(t, a.duration - 0.05), label: `${t.toFixed(2)}s` })), out, { cell: o.at.length === 1 ? 960 : o.at.length < 5 ? 480 : undefined });
  if (o.every) return sheet(Array.from({ length: Math.min(60, Math.ceil(a.duration / o.every)) }, (_, i) => ({ file: f, at: Math.min(i * o.every!, a.duration - 0.05), label: `${(i * o.every!).toFixed(1)}s` })), out);
  // Three frames of each scene show what happens in it, not just what it looks like.
  const s = a.analysis!.scenes, per = s.length > 20 ? 1 : s.length > 10 ? 2 : 3;
  return sheet(s.slice(0, 60).flatMap((x) => Array.from({ length: per }, (_, k) => { const t = x.start + (x.end - x.start) * ((k + 0.5) / per); return { file: f, at: t, label: `scene ${x.index}  ${t.toFixed(1)}s` }; })), out, per === 3 ? { cols: 6, cell: 280 } : {});
}
export function report(p: Project): string {
  const all = assetsOf(p), out: string[] = [], again = new Map(findRepeats(all.filter((a) => a.role === 'footage')).map((r) => [`${r.assetId}/${r.scene}`, r.of]));
  for (const a of all) {
    out.push(`\n${a.id}  "${a.name}"  ${a.role}, ${a.kind}${a.kind === 'image' ? '' : `, ${a.duration.toFixed(1)}s`}${a.width ? `, ${a.width}x${a.height}` : ''}${a.kind === 'video' ? `, ${a.fps.toFixed(2)} fps, ${a.codec}` : ''}${a.kind === 'video' && !a.hasAudio ? ', silent' : ''}`);
    const n = a.analysis; if (!n) continue;
    if (n.loudness && !n.loudness.silent) out.push(`  sound ${n.loudness.integrated.toFixed(0)} LUFS${n.bpm ? `, ${Math.round(n.bpm)} bpm` : ''}${n.speech?.length ? `, speech at ${n.speech.slice(0, 8).map(([x, y]) => `${x.toFixed(1)}-${y.toFixed(1)}`).join(', ')}` : ''}`);
    if (a.kind === 'video') for (const s of n.scenes) {
      const rep = again.get(`${a.id}/${s.index}`), bad = [...s.flags, ...(s.unwanted ? [s.unwanted] : []), ...(rep ? [`repeats ${rep.assetId} scene ${rep.scene}`] : [])];
      out.push(`  scene ${s.index}: ${s.start.toFixed(2)}-${s.end.toFixed(2)}s  score ${s.score.toFixed(2)}  movement ${s.motion.toFixed(2)}${s.highlight ? '  HIGHLIGHT' : ''}${bad.length ? `  WEAK: ${bad.join(', ')}` : ''}${s.description ? `  | ${s.description}` : ''}`);
    }
    if (a.transcript) for (const s of a.transcript.segments) out.push(`  says ${s.start.toFixed(1)}-${s.end.toFixed(1)}s: ${s.text}`);
  }
  return out.join('\n').trim() || 'No media yet. Put files in "01 Original Footage" and run analyse.';
}
/** What was seen in the pictures, so that shots can be chosen by content. */
export function note(name: string, id: string, scenes: { index: number; description?: string; tags?: string[]; unwanted?: string; focusX?: number; focusY?: number }[]) {
  const a = need(load(name), id); let n = 0;
  for (const s of scenes) { const x = a.analysis?.scenes.find((y) => y.index === s.index) ?? stop(`${id} has no scene ${s.index}.`); const { index: _, ...rest } = s; Object.assign(x, rest); n++; }
  a.described = true; saveAsset(name, a); return n;
}

// ---------- Voice ----------
export function voices(): string[] { return execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(HOME, 'agent/speak.ps1')], { encoding: 'utf8', windowsHide: true }).split(/\r?\n/).filter(Boolean); }
export async function speak(name: string, text: string, o: { voice?: string; rate?: number }, say: Say): Promise<Asset> {
  if (!text.trim()) stop('There are no words to speak.');
  const dir = inProject(name, 'files', 'generated'), out = nextVersion(dir, 'voiceover', 'wav'), words = `${out}.txt`, raw = `${out}.raw.wav`; fs.writeFileSync(words, text, 'utf8');
  try {
    execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(HOME, 'agent/speak.ps1'), '-TextFile', words, '-Out', raw, '-Rate', String(o.rate ?? 0), ...(o.voice ? ['-Voice', o.voice] : [])], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    await ffmpeg(['-i', raw, '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-ar', '48000', out]);
  } catch (e) { return stop(`The voice could not be made: ${String((e as any).stderr ?? (e as Error).message).slice(0, 300)}`); } finally { fs.rmSync(raw, { force: true }); fs.rmSync(words, { force: true }); }
  const a = await register(name, out, 'voiceover', say); return write(name, a.id, undefined, say);
}

// ---------- References ----------
export async function study(name: string, id: string, say: Say) {
  const p = load(name), a = need(p, id); if (a.kind !== 'video') stop('Only a video can be studied for its editing.');
  const n = a.analysis!, s = await studyReference(fileOf(p, id), proxyOf(p, id), path.join(mediaDir(name, id), 'tmp'), n.loudness ? { bpm: n.bpm, beats: n.beats, speech: n.speech ?? [], loudness: n.loudness.silent ? null : n.loudness.integrated } : null);
  const dir = inProject(name, 'instructions'), f = proxyOf(p, id), T = s.seconds, near = (t: number) => Math.min(T - 0.05, Math.max(0, t));
  writeSafe(path.join(dir, `reference ${id}.json`), JSON.stringify(s, null, 1)); say('Drawing the frames');
  const opening = await sheet(Array.from({ length: 16 }, (_, i) => near(i * Math.min(3, T) / 16)).map((t) => ({ file: f, at: t, label: `${t.toFixed(2)}s` })), path.join(dir, `reference ${id} - opening.jpg`));
  const cuts = s.shots.slice(1).filter((_, i, l) => l.length <= 12 || i % Math.ceil(l.length / 12) === 0).slice(0, 12);
  const changes = cuts.length ? await sheet(cuts.flatMap((c) => [-0.3, -0.12, 0, 0.12, 0.3].map((d) => ({ file: f, at: near(c.start + d), label: `${c.into} ${near(c.start + d).toFixed(2)}s` }))), path.join(dir, `reference ${id} - transitions.jpg`), { cols: 5 }) : null;
  const whole = await sheet(s.shots.slice(0, 48).map((x) => ({ file: f, at: near((x.start + x.end) / 2), label: `${x.start.toFixed(1)}-${x.end.toFixed(1)}s` })), path.join(dir, `reference ${id} - shots.jpg`));
  return { study: s, pictures: [whole, opening, ...(changes ? [changes] : [])] };
}
export interface Saved extends Pick<StyleGuide, 'name' | 'points'> { when?: string; styleId?: string | null; shotLength?: number | null; steps?: unknown[] }
/** Keep a style as a skill, so that it can be asked for by name in any later project. */
export function saveStyle(s: Saved, source: string, replace: boolean): string {
  if (!s.name || !Array.isArray(s.points) || s.points.length < 3) stop('A style needs a name and at least three rules in "points".');
  if (s.styleId && !STYLE_IDS.includes(s.styleId)) stop(`Unknown base style "${s.styleId}". Use ${STYLE_IDS.join(', ')}.`);
  const id = `style-${slug(s.name)}`, f = path.join(SKILLS, id, 'SKILL.md'); if (fs.existsSync(f) && !replace) stop(`There is already a style called ${id}. Add --replace to change it.`);
  const line = (x: string) => x.replace(/\s+/g, ' ').trim();
  writeSafe(f, `---
name: ${id}
description: ${JSON.stringify(`Editing style "${line(s.name)}". ${line(s.when ?? 'Use when a video should be edited in this style or the style is asked for by name.')}`)}
---

# ${line(s.name)}

${source ? `Learned from the reference video "${line(source)}". These are rules about the editing only. Never use the reference's footage, music, logo, wording or people.\n` : ''}
## Rules

${s.points.map((x, i) => `${i + 1}. ${line(x)}`).join('\n')}

## Starting point

- Built-in style to begin from: ${s.styleId ?? 'none'}
- Average shot length: ${s.shotLength ? `${s.shotLength} s` : 'not fixed'}
${s.steps?.length ? `\nSteps for \`ve edit\`, to adapt to the footage at hand:\n\n\`\`\`json\n${JSON.stringify(s.steps, null, 1)}\n\`\`\`\n` : ''}
Follow the edit-video skill for the workflow. Where the client's brief differs from these rules, the brief wins.
`); return f;
}
export { FFMPEG, FOLDERS };

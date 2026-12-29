/** A project folder: where files live, how they are saved, and how originals are protected. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { type Asset, type BrandKit, type Brief, type OpContext, type Timeline, DEFAULT_BRAND, FORMATS, HOME, PROJECTS, applyOp, emptyBrief, emptyTimeline, slug, stop, zTimeline } from './engine';

export const FOLDERS = {
  footage: '01 Original Footage', reference: '02 Reference Materials', instructions: '03 Editing Instructions',
  files: '04 Project Files', previews: '05 Preview Exports', final: '06 Final Video',
} as const;
/** An animated graphic drawn by Remotion on top of the finished picture, made again for every output size. */
export interface MotionItem { id: string; template: string; props: Record<string, unknown>; start: number; duration: number }
export interface Original { file: string; size: number; mtime: number; sha256: string }
export interface Project {
  name: string; createdAt: string; brief: Brief; brand: BrandKit; timeline: Timeline; motion: MotionItem[];
  /** Files by asset id. `original` is set for files the client supplied, which must never change. */
  media: Record<string, { file: string; original: Original | null }>;
  revision: number;
  /** Fingerprint of the edit that was last previewed. */
  previewed: string | null;
}
export const dirOf = (name: string) => path.join(PROJECTS, slug(name));
export const inProject = (name: string, folder: keyof typeof FOLDERS, ...rest: string[]) => path.join(dirOf(name), FOLDERS[folder], ...rest);
const file = (name: string) => inProject(name, 'files', 'project.json');
const mediaDir = (name: string, id: string) => inProject(name, 'files', 'media', id);
export { mediaDir };

export function writeSafe(to: string, data: string) { fs.mkdirSync(path.dirname(to), { recursive: true }); const tmp = `${to}.${process.pid}.tmp`; fs.writeFileSync(tmp, data); fs.renameSync(tmp, to); }

export function create(name: string, o: { format?: string; width?: number; height?: number; fps?: number }): Project {
  if (!slug(name) || fs.existsSync(dirOf(name))) stop(`There is already a project called "${slug(name)}". Choose another name or keep working in that one.`);
  const f = FORMATS[(o.format ?? 'youtube') as keyof typeof FORMATS] ?? stop(`Unknown format "${o.format}". Use ${Object.keys(FORMATS).join(', ')}.`);
  for (const d of Object.values(FOLDERS)) fs.mkdirSync(path.join(dirOf(name), d), { recursive: true });
  const p: Project = { name, createdAt: new Date().toISOString(), brief: emptyBrief(), brand: { ...DEFAULT_BRAND }, timeline: emptyTimeline(o.width ?? f.width, o.height ?? f.height, o.fps ?? 30), motion: [], media: {}, revision: 0, previewed: null };
  writeSafe(file(name), JSON.stringify(p, null, 1)); return p;
}
export function load(name: string): Project {
  if (!name) stop('Say which project.');
  if (!fs.existsSync(file(name))) stop(`There is no project "${name}". Projects: ${list().join(', ') || 'none yet'}.`);
  const p = JSON.parse(fs.readFileSync(file(name), 'utf8')) as Project; p.timeline = zTimeline.parse(p.timeline); return p;
}
export const list = () => (fs.existsSync(PROJECTS) ? fs.readdirSync(PROJECTS).filter((d) => fs.existsSync(path.join(PROJECTS, d, FOLDERS.files, 'project.json'))) : []);
const history = (name: string, r: number) => inProject(name, 'files', 'history', `${String(r).padStart(4, '0')}.json`);
/** Read the newest saved state, change it, save it. `label` makes it an edit that can be undone. */
export function change(name: string, fn: (p: Project) => void, label?: string): Project {
  const p = load(name), before = label ? JSON.stringify({ label, timeline: p.timeline, motion: p.motion }) : '';
  fn(p);
  if (label) { writeSafe(history(name, p.revision), before); p.revision++; }
  writeSafe(file(name), JSON.stringify(p, null, 1)); return p;
}
export function undo(name: string): string {
  const p = load(name); if (!p.revision) stop('There is nothing to undo.');
  const h = history(name, p.revision - 1), old = JSON.parse(fs.readFileSync(h, 'utf8'));
  p.revision--; p.timeline = zTimeline.parse(old.timeline); p.motion = old.motion; writeSafe(file(name), JSON.stringify(p, null, 1)); fs.rmSync(h); return old.label;
}
export const fingerprint = (p: Project) => crypto.createHash('sha1').update(JSON.stringify([p.timeline, p.motion, p.brand.logoAssetId])).digest('hex').slice(0, 16);

// ---------- Media ----------
export const readAsset = (name: string, id: string): Asset | null => { const f = path.join(mediaDir(name, id), 'asset.json'); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; };
export const saveAsset = (name: string, a: Asset) => writeSafe(path.join(mediaDir(name, a.id), 'asset.json'), JSON.stringify(a));
export const assetsOf = (p: Project) => Object.keys(p.media).map((id) => readAsset(p.name, id)).filter((a): a is Asset => !!a);
export const context = (p: Project, library: Asset[]): OpContext => ({ assets: [...assetsOf(p), ...library], brand: p.brand });
export const mediaFile = (p: Project, id: string) => path.join(dirOf(p.name), p.media[id].file);

export async function sha256(f: string) { const h = crypto.createHash('sha256'); await pipeline(fs.createReadStream(f, { highWaterMark: 4 << 20 }), h); return h.digest('hex'); }
export async function seal(p: Project, f: string): Promise<Original> {
  const s = fs.statSync(f), hash = await sha256(f); fs.chmodSync(f, 0o444);
  return { file: path.relative(dirOf(p.name), f), size: s.size, mtime: Math.round(s.mtimeMs), sha256: hash };
}
/** Have the client's files changed? `full` compares the whole contents, otherwise size and date. */
export async function originalsIntact(p: Project, full = false): Promise<string[]> {
  const bad: string[] = [];
  for (const m of Object.values(p.media)) if (m.original) {
    const f = path.join(dirOf(p.name), m.original.file);
    if (!fs.existsSync(f)) { bad.push(`${m.original.file} is missing`); continue; }
    const s = fs.statSync(f);
    if (s.size !== m.original.size || (full ? (await sha256(f)) !== m.original.sha256 : Math.round(s.mtimeMs) !== m.original.mtime)) bad.push(`${m.original.file} has changed`);
  }
  return bad;
}
/** The next unused file name, so that no export ever replaces another. */
export function nextVersion(dir: string, base: string, ext: string) { fs.mkdirSync(dir, { recursive: true }); for (let v = 1; ; v++) { const f = path.join(dir, `${base} v${v}.${ext}`); if (!fs.existsSync(f)) return f; } }

// ---------- Edits ----------
export interface Step { op: string; input?: any; /** A name for what this step adds, to use later as "$name". */ as?: string }
const ids = (t: Timeline) => new Set([...t.clips, ...t.texts, ...t.overlays, ...t.effects, ...t.audio, ...t.subtitles.cues].map((x) => x.id));
/** Apply steps in order, all or nothing. "#2" means the second shot and "$name" something added earlier in the list. */
export function runSteps(t: Timeline, steps: Step[], ctx: OpContext): { timeline: Timeline; log: string[] } {
  const names = new Map<string, string>(), log: string[] = [];
  steps.forEach((s, i) => {
    if (!s?.op) stop(`Step ${i + 1} has no "op".`);
    const clip = (k: number) => t.clips.at(k > 0 ? k - 1 : k)?.id ?? stop(`Step ${i + 1} (${s.op}): there is no shot #${k}. The edit has ${t.clips.length}.`);
    const swap = (v: any, key = ''): any => typeof v === 'string' ? (key === 'text' || key === 'title' || key === 'tagline' || /color|colour|accent|background/i.test(key) ? v : /^#-?\d{1,3}$/.test(v) ? clip(+v.slice(1)) : /^\$\w+$/.test(v) ? names.get(v.slice(1)) ?? stop(`Step ${i + 1} (${s.op}): nothing earlier is named "${v}".`) : v)
      : Array.isArray(v) ? v.map((x) => swap(x, key)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x, k)])) : v;
    const was = ids(t);
    try { const r = applyOp(t, s.op, swap(s.input ?? {}), ctx); t = r.timeline; log.push(r.message); } catch (e) { stop(`Step ${i + 1} (${s.op}) was refused, so nothing was changed: ${(e as Error).message}`); }
    if (s.as) { const made = [...ids(t)].filter((x) => !was.has(x)); names.set(s.as, made.at(-1) ?? stop(`Step ${i + 1} (${s.op}) added nothing to name "${s.as}".`)); }
  });
  return { timeline: t, log };
}
export const shown = (f: string) => path.relative(HOME, f).startsWith('..') ? f : path.relative(HOME, f);

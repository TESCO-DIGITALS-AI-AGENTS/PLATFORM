/** Motion graphics written as Remotion components: the ones in /motion, or a .tsx made for one project. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CACHE, ENGINE, HOME, ffmpeg, getBrowser, imageData, probe, stop } from './engine';
import { type Project, inProject } from './project';
import { fileOf } from './media';

const from = createRequire(path.join(ENGINE, 'package.json'));
const lib = async <T>(name: string): Promise<T> => { const m = await import(pathToFileURL(from.resolve(name)).href); return (m.default && Object.keys(m).length <= 2 ? m.default : m) as T; };
const TEMPLATES = path.join(HOME, 'motion');
export const templates = () => fs.readdirSync(TEMPLATES).filter((f) => /^[a-z].*\.tsx$/.test(f)).map((f) => { const text = fs.readFileSync(path.join(TEMPLATES, f), 'utf8'); return { id: f.replace('.tsx', ''), about: /\/\*\*\s*([\s\S]*?)\*\//.exec(text)?.[1].replace(/\s*\n\s*\*?\s*/g, ' ').trim() ?? '' }; });
export function sourceOfMotion(p: Project, template: string) {
  const own = inProject(p.name, 'files', 'motion', `${path.basename(template, '.tsx')}.tsx`), shared = path.join(TEMPLATES, `${path.basename(template, '.tsx')}.tsx`);
  return fs.existsSync(own) ? own : fs.existsSync(shared) ? shared : stop(`There is no animation called "${template}". Available: ${templates().map((t) => t.id).join(', ')}. For a new one, write ${own}.`);
}
/** Bundle one component. Done again only when its source changes. */
async function bundled(file: string): Promise<{ url: string; key: string }> {
  const h = crypto.createHash('sha1').update(file); for (const f of [file, path.join(TEMPLATES, '_kit.tsx')]) h.update(fs.readFileSync(f));
  const key = h.digest('hex').slice(0, 14), out = path.join(CACHE, 'motion', key), entry = path.join(CACHE, 'motion', `${key}-src`);
  if (fs.existsSync(path.join(out, 'done'))) return { url: out, key };
  fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(entry, { recursive: true });
  const rel = (f: string) => JSON.stringify(f.replace(/\\/g, '/'));
  fs.writeFileSync(path.join(entry, 'entry.tsx'), `import React from 'react';\nimport { Composition, registerRoot } from 'remotion';\nimport Motion from ${rel(file)};\nimport { Ready } from ${rel(path.join(TEMPLATES, '_kit.tsx'))};
const Wrapped = (p) => <Ready><Motion {...p} /></Ready>;
registerRoot(() => <Composition id="motion" component={Wrapped} width={640} height={360} fps={30} durationInFrames={1} defaultProps={{ width: 640, height: 360, fps: 30, frames: 1 }} calculateMetadata={({ props }) => ({ width: props.width, height: props.height, fps: props.fps, durationInFrames: Math.max(1, props.frames) })} />);\n`);
  const { bundle } = await lib<any>('@remotion/bundler'), dirs = ['react', 'react-dom', 'remotion'].map((n) => [n, path.dirname(from.resolve(`${n}/package.json`))]);
  await bundle({ entryPoint: path.join(entry, 'entry.tsx'), outDir: out, enableCaching: false, webpackOverride: (c: any) => ({ ...c, resolve: { ...c.resolve, alias: { ...c.resolve?.alias, ...Object.fromEntries(dirs), '@kit': path.join(TEMPLATES, '_kit.tsx') }, modules: ['node_modules', path.join(ENGINE, 'node_modules')] } }) });
  fs.writeFileSync(path.join(out, 'done'), ''); return { url: out, key };
}
/** Draw an animation. With `clear` the background stays transparent, for use on top of footage. Text values "asset:<id>" become pictures. */
export async function renderMotion(p: Project, template: string, props: Record<string, unknown>, size: { width: number; height: number; fps: number }, seconds: number, clear: boolean): Promise<string> {
  const { url, key } = await bundled(sourceOfMotion(p, template)), frames = Math.max(1, Math.round(seconds * size.fps)), filled: Record<string, unknown> = {}; let marks = '';
  for (const [k, v] of Object.entries(props)) if (typeof v === 'string' && v.startsWith('asset:')) { const f = fileOf(p, v.slice(6)); marks += `${fs.statSync(f).size}/${fs.statSync(f).mtimeMs};`; filled[k] = await imageData(f); } else filled[k] = v;
  const id = crypto.createHash('sha1').update(JSON.stringify([key, props, size, frames, clear, marks])).digest('hex').slice(0, 8), dir = inProject(p.name, 'files', 'generated', 'motion'), out = path.join(dir, `${path.basename(template, '.tsx')}-${id}.${clear ? 'mov' : 'mp4'}`);
  if (fs.existsSync(out)) return out;
  fs.mkdirSync(dir, { recursive: true }); const tmp = out.replace(/\.(\w+)$/, '.part.$1');
  const { renderMedia, selectComposition } = await lib<any>('@remotion/renderer'), inputProps = { ...filled, ...size, frames, clear }, puppeteerInstance = await getBrowser();
  try {
    const composition = await selectComposition({ serveUrl: url, id: 'motion', inputProps, puppeteerInstance, logLevel: 'error' });
    await renderMedia({ serveUrl: url, composition, inputProps, puppeteerInstance, outputLocation: tmp, concurrency: 2, muted: true, logLevel: 'error', ...(clear ? { codec: 'prores', proResProfile: '4444', imageFormat: 'png', pixelFormat: 'yuva444p10le' } : { codec: 'h264', crf: 8, imageFormat: 'jpeg', jpegQuality: 98, x264Preset: 'veryfast', colorSpace: 'bt709' }) });
    fs.renameSync(tmp, out); return out;
  } catch (e) { fs.rmSync(tmp, { force: true }); return stop(`The animation "${template}" could not be drawn: ${String((e as Error).message).slice(0, 600)}`); }
}
/** Put animations on top of a finished picture and encode once. The sound is passed on to the same encode. */
export async function overlayMotion(base: string, items: { file: string; start: number }[], total: { frames: number; fps: number }, encode: string[], out: string, onProgress: (f: number) => void) {
  const { hasAudio } = await probe(base), g = items.map((m, i) => `[${i + 1}:v]setpts=PTS-STARTPTS+${m.start.toFixed(4)}/TB[m${i}];[${i ? `v${i - 1}` : '0:v'}][m${i}]overlay=eof_action=pass:format=auto[v${i}]`).join(';');
  await ffmpeg(['-i', base, ...items.flatMap((m) => ['-i', m.file]), '-filter_complex', `${g};[v${items.length - 1}]trim=end_frame=${total.frames}[o]`, '-map', '[o]', ...(hasAudio ? ['-map', '0:a'] : []), '-r', String(total.fps), ...encode, out], { duration: total.frames / total.fps, onProgress, label: 'motion graphics' });
}

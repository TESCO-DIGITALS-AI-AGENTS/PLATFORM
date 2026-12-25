/** Shared by the effect tests: test media, rendering, and still frames of the live preview to compare exports with. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { type Asset, type Timeline, DEFAULT_BRAND, applyOp, emptyTimeline, layout, prepKey, prepsFor } from '@ave/shared';
import { ROOT, closeGraphics, ffmpeg, getBrowser, ingest, makePreview, previewExt, probe, renderTimeline, FFMPEG, serveUrl } from '@ave/video-engine';
import { renderStill, selectComposition } from '@remotion/renderer';
import { MEDIA, makeMedia } from './make-media';

export const OUT = path.join(ROOT, 'tests/output', process.env.SET ?? 'effects'), CACHE = path.join(ROOT, 'tests/output/media-cache');
export const assets: Asset[] = [], files: Record<string, string> = {};
export async function load(id: string, file: string, role: Asset['role'] = 'footage') {
  await makeMedia();
  const f = path.isAbsolute(file) ? file : path.join(MEDIA, file), dir = path.join(CACHE, id), h = crypto.createHash('sha1').update(fs.readFileSync(f));
  for (const s of ['python/analyze_video.py', 'python/analyze_audio.py', 'python/find_speech.py', 'video-engine/src/ingest.ts']) h.update(fs.readFileSync(path.join(ROOT, s)));
  const key = h.digest('hex'), note = path.join(dir, 'asset.json'), old = fs.existsSync(note) ? JSON.parse(fs.readFileSync(note, 'utf8')) : null;
  files[id] = f;
  if (old?.key === key) { assets.push(old.asset); return old.asset as Asset; }
  fs.rmSync(dir, { recursive: true, force: true });
  const p = await probe(f), r = await ingest(f, dir, p, role === 'music', () => {});
  const a: Asset = { id, name: path.basename(file), kind: p.kind, role, status: 'ready', duration: r.duration, width: p.width, height: p.height, fps: p.fps, hasAudio: p.hasAudio, codec: p.codec, size: p.size, url: '', proxyUrl: '', thumbUrl: '', analysis: r.analysis, transcript: null, described: false, tags: [], license: '', builtin: false, projectId: 'p', createdAt: '' };
  fs.writeFileSync(note, JSON.stringify({ key, asset: a })); assets.push(a); return a;
}
export const proxy = (id: string) => { const a = assets.find((x) => x.id === id)!; return path.join(CACHE, id, `proxy.${a.kind === 'video' ? 'mp4' : a.kind === 'audio' ? 'm4a' : 'png'}`); };
export const ctx = () => ({ assets, brand: { ...DEFAULT_BRAND, name: 'REDVEIN', tagline: 'Bleed bold', logoAssetId: assets.some((a) => a.id === 'logo') ? 'logo' : null } });
export const edit = (t: Timeline, ...ops: [string, any][]) => ops.reduce((x, [n, i]) => applyOp(x, n, i, ctx()).timeline, t);
export const start = (...ops: [string, any][]) => edit(emptyTimeline(640, 360, 30), ...ops);
export async function render(name: string, t: Timeline, set: object = {}) {
  const container = (set as any).container ?? 'mp4', output = path.join(OUT, `${name}.${container === 'hevc' ? 'mp4' : container}`), began = Date.now(); fs.mkdirSync(OUT, { recursive: true });
  const r = await renderTimeline({ timeline: t, settings: { width: t.width, height: t.height, fps: t.fps, quality: 'max', container, maxDuration: null, label: '', ...set } as any, assets, original: (id) => files[id], proxy, workDir: path.join(OUT, `work-${name}`), output, onProgress: () => {} });
  console.log(`   ${name}: ${r.duration.toFixed(2)}s rendered in ${((Date.now() - began) / 1000).toFixed(1)}s`); return { output, r };
}
export const pixels = async (file: string, w: number, h: number, frame?: number): Promise<Buffer> => {
  const raw = `${path.join(OUT, crypto.randomUUID())}.rgb`;
  await ffmpeg(['-i', file, '-vf', `${frame === undefined ? '' : `select=eq(n\\,${frame}),`}scale=${w}:${h}:in_color_matrix=bt709:flags=bicubic+accurate_rnd+full_chroma_int,format=rgb24`, '-frames:v', '1', '-f', 'rawvideo', raw]); const b = fs.readFileSync(raw); fs.rmSync(raw); return b;
};

let server: http.Server | null = null, base = '';
async function serve() {
  if (server) return;
  server = http.createServer((q, s) => {
    const f = path.join(CACHE, decodeURIComponent(new URL(q.url!, 'http://x').pathname)), size = fs.existsSync(f) ? fs.statSync(f).size : -1; if (size < 0) { s.writeHead(404).end(); return; }
    const type = { mp4: 'video/mp4', webm: 'video/webm', m4a: 'audio/mp4', png: 'image/png' }[f.split('.').pop()!] ?? 'application/octet-stream', m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? ''), a = m ? +m[1] : 0, b = m?.[2] ? +m[2] : size - 1;
    s.writeHead(m ? 206 : 200, { 'content-type': type, 'content-length': b - a + 1, 'accept-ranges': 'bytes', 'access-control-allow-origin': '*', ...(m ? { 'content-range': `bytes ${a}-${b}/${size}` } : {}) }); fs.createReadStream(f, { start: a, end: b }).pipe(s);
  });
  await new Promise<void>((ok) => server!.listen(0, '127.0.0.1', ok)); base = `http://127.0.0.1:${(server.address() as any).port}`;
}
export async function stop() { server?.closeAllConnections(); server?.close(); await closeGraphics(); }

/** The same frames from the live preview and from the export. Returns how alike they are, 1 being identical. */
export async function compare(name: string, t: Timeline, at: { frame: number; label: string }[], output: string): Promise<{ label: string; ssim: number; diff: number }[]> {
  await serve(); const prepared: Record<string, string> = {};
  for (const p of prepsFor(t, assets)) {
    const still = assets.find((a) => a.id === p.assetId)!.kind === 'image', key = prepKey(p), rel = `${p.assetId}/preview/${key}.${previewExt(p, still)}`;
    if (!fs.existsSync(path.join(CACHE, rel)) || process.env.FRESH) await makePreview(p, { file: files[p.assetId], proxy: proxy(p.assetId), still }, path.join(CACHE, p.assetId, 'preview', key), path.join(OUT, `prep-${key}`));
    prepared[`${p.assetId}/${key}`] = `${base}/${rel}`;
  }
  const media = Object.fromEntries(assets.map((a) => [a.id, { ...a, proxyUrl: `${base}/${a.id}/${path.basename(proxy(a.id))}` }]));
  const props = { width: t.width, height: t.height, fps: t.fps, frames: layout(t).totalFrames, timeline: t, media, prepared } as any, url = await serveUrl(), puppeteerInstance = await getBrowser();
  const composition = await selectComposition({ serveUrl: url, id: 'preview', inputProps: props, puppeteerInstance, logLevel: 'error' }), out: { label: string; ssim: number; diff: number }[] = [], dir = path.join(OUT, `cmp-${name}`);
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  for (const [i, { frame, label }] of at.entries()) {
    const a = path.join(dir, `${i}-preview.png`), b = path.join(dir, `${i}-export.png`);
    await ffmpeg(['-i', output, '-vf', `select=eq(n\\,${frame}),scale=in_color_matrix=bt709:flags=bicubic+accurate_rnd+full_chroma_int,format=rgb24`, '-frames:v', '1', b]);
    // The browser sometimes takes its picture before a video has finished seeking, so a poor match gets two more tries.
    let best = { label, ssim: 0, diff: 255 }; const y = await pixels(b, t.width, t.height);
    for (let go = 0; go < 3 && (best.ssim < 0.96 || best.diff > 4); go++) {
      const shot = `${a}.${go}.png`; await renderStill({ serveUrl: url, composition, inputProps: props, puppeteerInstance, output: shot, frame, imageFormat: 'png', logLevel: 'error', timeoutInMilliseconds: 60000 });
      const x = await pixels(shot, t.width, t.height); let d = 0; for (let k = 0; k < x.length; k++) d += Math.abs(x[k] - y[k]);
      const s = await ssim(shot, b); if (go) console.log(`   retook "${label}": ${best.ssim.toFixed(3)} then ${s.toFixed(3)}`); if (s > best.ssim) { best = { label, ssim: s, diff: d / x.length }; fs.copyFileSync(shot, a); } fs.rmSync(shot);
    }
    out.push(best);
  }
  const w = 240, cols = 6, args = at.flatMap((_, i) => ['-i', path.join(dir, `${i}-preview.png`), '-i', path.join(dir, `${i}-export.png`)]);
  const g = at.map((_, i) => `[${i * 2}:v]scale=${w}:-2,setsar=1,format=rgb24,split[a${i}][x${i}];[${i * 2 + 1}:v]scale=${w}:-2,setsar=1,format=rgb24,split[b${i}][y${i}];[x${i}][y${i}]blend=all_mode=difference,lutrgb=r=val*4:g=val*4:b=val*4[d${i}];[a${i}][b${i}][d${i}]vstack=3,pad=iw+4:ih+6[s${i}]`).join(';');
  const rows = Math.ceil(at.length / cols), lines = Array.from({ length: rows }, (_, r) => { const n = Math.min(cols, at.length - r * cols), blanks = r && n < cols ? `,pad=${(w + 4) * cols}:ih` : ''; return n > 1 ? `${Array.from({ length: n }, (_, c) => `[s${r * cols + c}]`).join('')}hstack=${n}${blanks}[r${r}]` : `[s${r * cols}]${blanks ? blanks.slice(1) : 'null'}[r${r}]`; }).join(';');
  await ffmpeg([...args, '-filter_complex', `${g};${lines};${rows > 1 ? `${lines ? Array.from({ length: rows }, (_, r) => `[r${r}]`).join('') : ''}vstack=${rows}` : '[r0]null'}[o]`, '-map', '[o]', '-frames:v', '1', path.join(OUT, `cmp-${name}.png`)]);
  console.log(out.map((o) => `   ${o.label.padEnd(22)} ssim ${o.ssim.toFixed(3)}  mean difference ${o.diff.toFixed(1)}/255`).join('\n')); return out;
}
async function ssim(a: string, b: string): Promise<number> {
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync(FFMPEG, ['-hide_banner', '-i', a, '-i', b, '-filter_complex', '[0:v]format=yuv444p[x];[1:v]format=yuv444p[y];[x][y]ssim', '-f', 'null', '-'], { encoding: 'utf8', windowsHide: true }); return +(/All:([\d.]+)/.exec(r.stderr)?.[1] ?? 0);
}

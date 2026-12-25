import fs from 'node:fs/promises';
import { Resvg } from '@resvg/resvg-js';
import { z } from 'zod';
import { config } from '../config';
import type { MediaDoc, Uid } from '../db';
import { HttpError } from '../lib/http';
import { fileOf, saveMedia } from '../services/media';
import { structured } from './claude';

export const SIZES = { '1:1': [1080, 1080], '4:5': [1080, 1350], '9:16': [1080, 1920], '1.91:1': [1200, 628] } as const;
export type Ratio = keyof typeof SIZES;
const PHOTO = 'product-photo';

/** Accepts plain drawing only: nothing that runs, loads or reaches outside the file. */
export function safeSvg(svg: string) {
  const s = svg.trim().replace(/^```(?:svg|xml)?\s*|\s*```$/g, '');
  if (!/^<svg[\s>]/.test(s) || !s.endsWith('</svg>') || s.length > 200_000) throw new HttpError(502, 'The banner design came back unusable. Try again.');
  if (/<(script|foreignObject|iframe|use\s[^>]*href="(?!#))|<!|<\?|\son\w+\s*=|@import/i.test(s)) throw new HttpError(502, 'The banner design contained something that is not allowed. Try again.');
  for (const [, v] of s.matchAll(/(?:xlink:)?href\s*=\s*["']([^"']*)["']/gi)) if (v !== PHOTO && !v.startsWith('#')) throw new HttpError(502, 'The banner design tried to load an outside file. Try again.');
  for (const [, v] of s.matchAll(/url\(\s*["']?([^"')]*)/gi)) if (!v.startsWith('#')) throw new HttpError(502, 'The banner design tried to load an outside file. Try again.');
  return s;
}
export function render(svg: string, width: number, photo?: string) {
  const full = photo ? svg.replace(new RegExp(`(href\\s*=\\s*["'])${PHOTO}(["'])`, 'g'), `$1${photo}$2`) : svg;
  return Buffer.from(new Resvg(full, { fitTo: { mode: 'width', value: width }, font: { loadSystemFonts: true, defaultFontFamily: 'Arial' }, background: '#ffffff' }).render().asPng());
}
const Design = z.object({ svg: z.string(), name: z.string().describe('A short name for this banner') });
const rules = (w: number, h: number, photo?: MediaDoc) => `You are an art director who designs finished ad banners as SVG.
Return one complete <svg> with viewBox="0 0 ${w} ${h}" and width/height to match. It is rendered to PNG by resvg, so use only rect, circle, ellipse, path, line, polygon, g, defs, clipPath, mask, linearGradient, radialGradient, text, tspan${photo ? ' and one image' : ''}. No filters, CSS classes, scripts or outside files.
Text does not wrap by itself: break lines with tspan and x/dy, and make sure each line fits. Assume a character is about 0.55 of the font size wide, or 0.62 in bold. Keep everything ${h > 1700 ? 'between y=270 and y=1540, because the app covers the top and bottom of Stories and Reels' : 'at least 60 units from the edges'}.
Fonts: Arial, "Segoe UI", Georgia, "Trebuchet MS", Impact, and "Nirmala UI" for Tamil, Hindi and other Indian scripts.
Aim for one clear focal point, strong contrast, generous space, at most three colours and at most 15 words. ${photo ? `Include the product photo as <image href="${PHOTO}" .../> and make it the hero. It is ${photo.width}x${photo.height}; keep its proportions with preserveAspectRatio="xMidYMid slice" or "meet" and clip it nicely.` : 'There is no photo, so build the design from typography and bold shapes. Do not draw a fake product.'}
Use only facts and offers the user gave. Never invent prices, discounts, logos, ratings or claims.`;

/** Claude designs, this computer renders, and Claude checks the picture once before it counts as finished. */
export async function makeBanner(user: Uid, d: { brief: string; text?: string; colors?: string; ratio: Ratio; photo?: MediaDoc }) {
  const [w, h] = SIZES[d.ratio], photo = d.photo ? `data:${d.photo.mime};base64,${(await fs.readFile(fileOf(d.photo))).toString('base64')}` : undefined, system = rules(w, h, d.photo);
  const ask = `Brief: ${d.brief}\nExact text to use: ${d.text || 'choose short text from the brief'}\nColours: ${d.colors || 'your choice'}`;
  const draw = (svg: string) => { try { return render(svg, w, photo); } catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(502, 'The banner design could not be drawn. Try again.'); } };
  const first = await structured(Design, { system, content: ask, effort: 'medium' }); let svg = safeSvg(first.svg), png = draw(svg);
  try {
    const Review = z.object({ good: z.boolean(), fixes: z.string(), svg: z.string().nullable().describe('The complete corrected SVG, or null if nothing needs fixing') });
    const r = await structured(Review, { system, effort: 'low', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: render(svg, Math.min(w, 800), photo).toString('base64') } }, { type: 'text', text: `${ask}\n\nThis is how your banner rendered. Look for text that is cut off, overlapping, too small or hard to read, and for poor balance. Fix real problems only.\n\n${svg}` }] });
    if (!r.good && r.svg) { const s = safeSvg(r.svg); png = draw(s); svg = s; }
  } catch { /* The first version already rendered, so a failed check does not lose it. */ }
  return saveMedia(user, png, { name: first.name, source: 'banner', prompt: d.brief, svg });
}
export const photoReady = () => Boolean(config.openai.key);
export async function makePhoto(user: Uid, d: { prompt: string; ratio: Ratio; photo?: MediaDoc }) {
  if (!photoReady()) throw new HttpError(503, 'Photo-style generation needs an OpenAI key. Add OPENAI_API_KEY to .env, or use the banner designer.', 'IMAGES_NOT_READY');
  const size = { '1:1': '1024x1024', '4:5': '1024x1536', '9:16': '1024x1536', '1.91:1': '1536x1024' }[d.ratio]; let body: string | FormData;
  if (d.photo) { body = new FormData(); body.set('model', config.openai.model); body.set('prompt', d.prompt); body.set('size', size); body.append('image[]', new Blob([new Uint8Array(await fs.readFile(fileOf(d.photo)))], { type: d.photo.mime! }), d.photo.file!); }
  else body = JSON.stringify({ model: config.openai.model, prompt: d.prompt, size });
  let r: Response, j: any;
  try { r = await fetch(`https://api.openai.com/v1/images/${d.photo ? 'edits' : 'generations'}`, { method: 'POST', body, headers: { Authorization: `Bearer ${config.openai.key}`, ...(typeof body === 'string' ? { 'Content-Type': 'application/json' } : {}) }, signal: AbortSignal.timeout(300_000) }); j = await r.json(); }
  catch { throw new HttpError(502, 'The image service could not be reached. Try again.'); }
  const data = j?.data?.[0]?.b64_json; if (!r.ok || !data) throw new HttpError(502, `The image service refused the request: ${j?.error?.message ?? r.status}`);
  return saveMedia(user, Buffer.from(data, 'base64'), { name: d.prompt.slice(0, 60), source: 'openai', prompt: d.prompt });
}

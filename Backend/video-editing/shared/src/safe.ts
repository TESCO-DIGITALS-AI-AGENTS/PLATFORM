import { textPose } from './fx';
import { layout, placeCues, subtitleY } from './layout';
import type { Asset } from './assets';
import { layerPose } from './fx';
import type { TextItem, Timeline } from './timeline';

export interface Box { left: number; top: number; right: number; bottom: number }
/** The part of the frame that no app covers with its own buttons and captions, as fractions. */
export function safeArea(width: number, height: number): Box {
  if (height / width > 1.5) return { left: 0.05, right: 0.88, top: 0.1, bottom: 0.8 };
  return { left: 0.04, right: 0.96, top: 0.04, bottom: 0.95 };
}
const WIDE: Record<string, number> = { 'Bebas Neue': 0.4, Oswald: 0.45, Anton: 0.45 };
/** Roughly the space a block of text takes. Fonts differ, so this errs a little on the small side. */
export function textBox(text: string, size: number, o: { font: string; uppercase: boolean; letterSpacing?: number; align?: 'left' | 'center' | 'right' }, x: number, y: number, W: number, H: number): Box {
  const px = size * Math.min(W, H), per = (WIDE[o.font] ?? 0.52) * (o.uppercase ? 1.15 : 1) + (o.letterSpacing ?? 0), max = W * 0.9;
  let lines = 0, wide = 0;
  for (const l of text.split('\n')) { const w = [...l].length * px * per, n = Math.max(1, Math.ceil(w / max)); lines += n; wide = Math.max(wide, n > 1 ? max * 0.92 : w); }
  const w = wide / W, h = (lines * px * 1.15) / H, left = o.align === 'left' ? x : o.align === 'right' ? x - w : x - w / 2;
  return { left, right: left + w, top: y - h / 2, bottom: y + h / 2 };
}
const boxOf = (x: TextItem, t: number, W: number, H: number) => { const p = textPose(x, t); return textBox(x.text, x.size * p.scale, x, p.x, p.y, W, H); };
const outside = (b: Box, s: Box, slack = 0.012) => [b.left < s.left - slack && 'left', b.right > s.right + slack && 'right', b.top < s.top - slack && 'top', b.bottom > s.bottom + slack && 'bottom'].filter(Boolean) as string[];
const meet = (a: Box, b: Box) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

/** Change the frame of a timeline. When its shape changes, titles and captions are made to fit the new one. Items in `keep` and locked titles stay as they are. */
export function reshape(t: Timeline, width: number, height: number, keep: ReadonlySet<string> = new Set()) {
  const was = { W: t.width, H: t.height }, W = width, H = height; t.width = W; t.height = H;
  if (Math.abs((W / H) / (was.W / was.H) - 1) < 0.02) return;
  const s = t.subtitles, tall = H / W > 1.5, wasTall = was.H / was.W > 1.5;
  if (tall && s.y > 0.78) s.y = 0.74; else if (!tall && wasTall && s.y === 0.74) s.y = 0.85;
  const safe = safeArea(W, H), cues = s.enabled ? placeCues(t) : [], at = (x: TextItem) => x.duration / 2, before = new Map(t.texts.map((x) => [x.id, boxOf(x, at(x), was.W, was.H)])), done: TextItem[] = [];
  const moves = t.texts.filter((x) => !x.hidden && !x.locked && !keep.has(x.id) && !x.keys.x?.length && !x.keys.y?.length && !outside(before.get(x.id)!, { left: 0, right: 1, top: 0, bottom: 1 }).length);
  done.push(...t.texts.filter((x) => !x.hidden && !moves.includes(x)));
  // From the bottom up, so that lines pushed off the bottom stack above each other in their old order.
  for (const x of moves.sort((a, b) => b.y - a.y)) {
    const size = x.size, room = Math.abs(x.x - 0.5) < 0.02 && x.align === 'center' ? 2 * Math.min(0.5 - safe.left, safe.right - 0.5) : safe.right - safe.left, wide = () => { const b = boxOf(x, at(x), W, H); return b.right - b.left; };
    for (let k = 1; k >= 0.6; k -= 0.02) { x.size = size * k; if (wide() <= room) break; }
    if (wide() > room) x.size = size; // too long for one line at a readable size: it wraps instead
    const inside = () => { const b = boxOf(x, at(x), W, H); if (b.right > safe.right) x.x -= b.right - safe.right; else if (b.left < safe.left) x.x += safe.left - b.left; if (b.bottom > safe.bottom) x.y -= b.bottom - safe.bottom; else if (b.top < safe.top) x.y += safe.top - b.top; };
    inside();
    const together = (o: { start: number; duration: number }) => Math.min(x.start + x.duration, o.start + o.duration) - Math.max(x.start, o.start) > 0.1;
    const block = [...done.filter((o) => together(o) && meet(before.get(x.id)!, before.get(o.id)!) < 1e-4).map((o) => boxOf(o, at(o), W, H)), ...cues.filter((c) => together({ start: c.start, duration: c.end - c.start })).map((c) => textBox(c.text, s.size, s, 0.5, subtitleY(t), W, H))];
    for (const o of block.sort((a, b) => b.top - a.top)) { const b = boxOf(x, at(x), W, H); if (meet(b, o) > 1e-4 && x.y - (b.bottom - o.top) - 0.012 - (b.bottom - b.top) / 2 >= safe.top) x.y -= b.bottom - o.top + 0.012; }
    done.push(x);
  }
}

export interface Finding { kind: 'edge' | 'overlap' | 'short' | 'logo' | 'end'; at: number; id: string | null; text: string }
const name = (s: string) => `"${s.replace(/\s+/g, ' ').trim().slice(0, 40)}"`;
/** Things a careful editor would notice in the layout before exporting. */
export function reviewLayout(t: Timeline, assets: Asset[] = [], logoId: string | null = null): Finding[] {
  const out: Finding[] = [], W = t.width, H = t.height, safe = safeArea(W, H), lay = layout(t), texts = t.texts.filter((x) => !x.hidden && x.text.trim());
  for (const x of texts) {
    const times = [0.25, 0.5, 0.75].map((k) => x.duration * k), sides = new Set(times.flatMap((k) => outside(boxOf(x, k, W, H), safe)));
    if (sides.size) out.push({ kind: 'edge', at: x.start, id: x.id, text: `${name(x.text)} is too close to the ${[...sides].join(' and ')} edge` });
    const words = x.text.trim().split(/\s+/).length, need = Math.max(0.7, words * 0.24);
    if (x.duration < need - 0.05 && x.animation !== 'none') out.push({ kind: 'short', at: x.start, id: x.id, text: `${name(x.text)} is on screen for ${x.duration.toFixed(1)}s, which is too short to read` });
  }
  const both = (a: { start: number; duration: number }, b: { start: number; duration: number }) => Math.min(a.start + a.duration, b.start + b.duration) - Math.max(a.start, b.start);
  for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
    const a = texts[i], b = texts[j]; if (both(a, b) < 0.25) continue; const at = Math.max(a.start, b.start) + both(a, b) / 2, p = boxOf(a, at - a.start, W, H), q = boxOf(b, at - b.start, W, H);
    if (meet(p, q) > 0.15 * Math.min((p.right - p.left) * (p.bottom - p.top), (q.right - q.left) * (q.bottom - q.top))) out.push({ kind: 'overlap', at, id: b.id, text: `${name(a.text)} and ${name(b.text)} overlap` });
  }
  if (t.subtitles.enabled) {
    const cues = placeCues(t, lay), y = subtitleY(t), s = t.subtitles; let far = 0;
    for (const c of cues) {
      const b = textBox(c.text, s.size, s, 0.5, y, W, H); if (outside(b, safe).some((k) => k === 'top' || k === 'bottom')) far++;
      const hit = texts.find((x) => both(x, { start: c.start, duration: c.end - c.start }) > 0.25 && meet(boxOf(x, Math.max(0, c.start - x.start), W, H), b) > 0.004);
      if (hit) out.push({ kind: 'overlap', at: c.start, id: hit.id, text: `The caption ${name(c.text)} runs into ${name(hit.text)}` });
    }
    if (far) out.push({ kind: 'edge', at: cues[0].start, id: null, text: `Captions sit where ${H > W * 1.5 ? 'apps show their own buttons and text' : 'the edge of a screen may cut them off'}` });
  }
  for (const o of t.overlays) {
    const a = assets.find((x) => x.id === o.assetId); if (o.hidden || !a || !(a.role === 'logo' || a.id === logoId)) continue;
    const g = o.grade, tinted = g.preset !== 'none' || [g.brightness, g.contrast, g.saturation, g.temperature].some((v) => Math.abs(v) > 0.01);
    if (o.height !== null) { const shape = (o.width * W) / (o.height * H), real = a.width / (a.height || 1); if (Math.abs(shape / real - 1) > 0.03) out.push({ kind: 'logo', at: o.start, id: o.id, text: 'The logo is cropped' }); }
    if (o.flipX || o.flipY) out.push({ kind: 'logo', at: o.start, id: o.id, text: 'The logo is mirrored' });
    if (tinted) out.push({ kind: 'logo', at: o.start, id: o.id, text: 'The logo has a colour grade, so its colours are not the original ones' });
    const q = layerPose(o, o.duration / 2, a, W, H), xs = [0, q.w].flatMap((x) => [0, q.h].map((y) => [q.matrix[0] * x + q.matrix[2] * y + q.matrix[4], q.matrix[1] * x + q.matrix[3] * y + q.matrix[5]]));
    if (xs.some(([x, y]) => x < -2 || y < -2 || x > W + 2 || y > H + 2)) out.push({ kind: 'logo', at: o.start, id: o.id, text: 'Part of the logo is outside the picture' });
  }
  const last = lay.clips.at(-1);
  if (last && last.frames / t.fps < 0.8 && lay.clips.length > 2) out.push({ kind: 'end', at: lay.duration, id: last.clip.id, text: `The last shot lasts only ${(last.frames / t.fps).toFixed(1)}s, so the ending feels cut off` });
  const cut = texts.find((x) => x.start + x.duration >= lay.duration - 0.02 && x.duration < 0.8); if (cut) out.push({ kind: 'end', at: cut.start, id: cut.id, text: `${name(cut.text)} is cut off by the end of the video` });
  return out;
}

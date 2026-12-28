import { cropPosition, motionAt } from './layout';
import type { AudioItem, Blur, Chroma, Clip, Key, KeyProp, Keys, Mask, Overlay, TextItem, Timeline, TRANSITIONS } from './timeline';

/**
 * Where every picture sits, frame by frame. The browser preview turns these numbers into CSS and the
 * renderer applies the same numbers to full-quality frames, so what you see is what you export.
 */

// ---------- Keyframes ----------
const EASE: Record<Key['ease'], (u: number) => number> = {
  linear: (u) => u, ease: (u) => u * u * (3 - 2 * u), ease_in: (u) => u * u * u, ease_out: (u) => 1 - (1 - u) ** 3, hold: () => 0,
};
export function valueAt(keys: Key[] | undefined, t: number, fallback: number): number {
  if (!keys?.length) return fallback;
  if (t <= keys[0].t) return keys[0].v;
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1], b = keys[i];
    if (t < b.t) return a.v + (b.v - a.v) * EASE[a.ease]((t - a.t) / Math.max(1e-6, b.t - a.t));
  }
  return keys[keys.length - 1].v;
}
export const hasKeys = (k: Keys | undefined, ...props: KeyProp[]) => (props.length ? props : (Object.keys(k ?? {}) as KeyProp[])).some((p) => !!k?.[p]?.length);
/** Keyframes of the part between two times, starting again from zero. */
export function sliceKeys(keys: Keys, from: number, to: number): Keys {
  const out: Keys = {};
  for (const [p, list] of Object.entries(keys) as [KeyProp, Key[]][]) {
    if (!list?.length) continue;
    const inside = list.filter((k) => k.t > from + 1e-3 && k.t < to - 1e-3).map((k) => ({ ...k, t: k.t - from }));
    const first = [...list].reverse().find((k) => k.t <= from + 1e-3) ?? list[0];
    out[p] = [{ t: 0, v: valueAt(list, from, 0), ease: first.ease }, ...inside, { t: Math.max(0.001, to - from), v: valueAt(list, to, 0), ease: 'linear' }];
    if (out[p]!.every((k) => Math.abs(k.v - out[p]![0].v) < 1e-6)) out[p] = [{ t: 0, v: out[p]![0].v, ease: 'linear' }];
  }
  return out;
}
export const scaleKeys = (keys: Keys, k: number): Keys => Object.fromEntries(Object.entries(keys).map(([p, l]) => [p, (l ?? []).map((x) => ({ ...x, t: x.t * k }))]));

// ---------- Matrices, in CSS order: x' = ax + cy + e, y' = bx + dy + f ----------
export type Matrix = [number, number, number, number, number, number];
const I: Matrix = [1, 0, 0, 1, 0, 0];
export const mul = (m: Matrix, n: Matrix): Matrix => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const move = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];
const size = (x: number, y = x): Matrix => [x, 0, 0, y, 0, 0];
const turn = (deg: number): Matrix => { const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return [c, s, -s, c, 0, 0]; };
export const isIdentity = (m: Matrix) => m.every((v, i) => Math.abs(v - I[i]) < 1e-5);
export const css = (m: Matrix) => `matrix(${m.map((v) => +v.toFixed(6)).join(',')})`;
/** How far a picture must grow so that turning it never shows its corners. */
const cover = (deg: number, W: number, H: number) => { const r = Math.abs((deg * Math.PI) / 180), c = Math.abs(Math.cos(r)), s = Math.sin(r); return Math.max(c + (H / W) * Math.abs(s), c + (W / H) * Math.abs(s)); };

const seed = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9973, 7) / 97;
/** Handheld movement: slow drift with faster tremor on top. Always the same for the same item. */
function shakeAt(id: string, amount: number, speed: number, t: number): { x: number; y: number; r: number; zoom: number } {
  if (amount <= 0) return { x: 0, y: 0, r: 0, zoom: 1 };
  const p = seed(id), w = t * speed * 2 * Math.PI;
  const n = (a: number) => 0.5 * Math.sin(w * 1.1 + p * a) + 0.3 * Math.sin(w * 2.7 + p * a * 1.7) + 0.2 * Math.sin(w * 6.3 + p * a * 2.3);
  return { x: n(1.3) * amount * 0.03, y: n(2.9) * amount * 0.03, r: n(4.1) * amount * 1.6, zoom: 1 + amount * 0.13 };
}

// ---------- Clips on the main track ----------
export interface Pose { matrix: Matrix; motion: Matrix; opacity: number; blur: number }
/** time is seconds into the clip; both matrices work in frame pixels. */
export function clipPose(c: Clip, time: number, seconds: number, W: number, H: number, fps: number): Pose {
  const last = Math.max(1 / fps, seconds - 1 / fps), mo = motionAt(c.motion.type, c.motion.amount, Math.min(1, Math.max(0, time / last)), time);
  const room = 1 - 1 / mo.zoom, motion = mul(size(mo.zoom), move(-mo.px * room * W, -mo.py * room * H));
  const sh = shakeAt(c.id, c.shake.amount, c.shake.speed, time), k = c.keys;
  const x = valueAt(k.x, time, c.x) + sh.x, y = valueAt(k.y, time, c.y) + sh.y, r = valueAt(k.rotation, time, c.rotation) + sh.r, z = Math.max(1e-4, valueAt(k.scale, time, c.scale) * sh.zoom);
  const matrix = mul(mul(mul(move(W / 2 + x * W, H / 2 + y * H), turn(r)), size(z * (c.flipX ? -1 : 1), z * (c.flipY ? -1 : 1))), move(-W / 2, -H / 2));
  return { matrix, motion, opacity: Math.min(1, Math.max(0, valueAt(k.opacity, time, c.opacity))), blur: Math.min(1, Math.max(0, valueAt(k.blur, time, c.blur.amount))) };
}

// ---------- Layers above the main track ----------
const soft = (u: number) => { const v = Math.min(1, Math.max(0, u)); return 1 - (1 - v) ** 4; };
const spring = (u: number) => { const v = Math.min(1, Math.max(0, u)); return 1 - Math.exp(-6 * v) * Math.cos(v * 9.5); };
export interface LayerPose extends Pose { reveal: number; w: number; h: number }
/** The size of a layer's box in frame pixels before scaling. */
export function layerBox(o: Overlay, a: { width: number; height: number }, W: number, H: number) { const w = o.width * W; return { w, h: o.height !== null ? o.height * H : (w * (a.height || 1)) / (a.width || 1) }; }
export function layerPose(o: Overlay, t: number, a: { width: number; height: number }, W: number, H: number): LayerPose {
  const { w, h } = layerBox(o, a, W, H), d = Math.min(0.6, o.duration * 0.35), e = Math.min(0.35, o.duration * 0.25), kind = o.animation, p = soft(t / d), k = o.keys;
  let dx = 0, dy = 0, zx = 1, zy = 1, r = 0, fade = p, blur = 0, reveal = 1;
  if (kind === 'none') fade = 1;
  else if (kind === 'slide_up') dy = (1 - p) * w * 0.6;
  else if (kind === 'slide_left') dx = (1 - p) * w;
  else if (kind === 'scale_in') zx = zy = 0.4 + 0.6 * p;
  else if (kind === 'spin_in') { r = (1 - p) * -180; zx = zy = Math.max(0.001, p); }
  else if (kind === 'pulse') zx = zy = (0.8 + 0.2 * p) * (1 + 0.035 * Math.sin(t * 4));
  else if (kind === 'bounce') { zx = zy = Math.max(0.001, spring(t / Math.min(1, o.duration * 0.5))); fade = Math.min(1, t / 0.12); }
  else if (kind === 'drop') { dy = -(1 - spring(t / Math.min(1, o.duration * 0.5))) * H * 0.35; fade = Math.min(1, t / 0.15); }
  else if (kind === 'zoom_blur') { zx = zy = 1 + (1 - p) * 1.4; blur = (1 - p) * 0.6; }
  else if (kind === 'wipe') { reveal = p; fade = 1; }
  else if (kind === 'flip') { zx = Math.max(0.001, Math.abs(Math.cos(((1 - p) * Math.PI) / 2))); fade = Math.min(1, p * 2); }
  if (kind !== 'none') fade *= Math.min(1, Math.max(0, (o.duration - t) / e));
  const sh = shakeAt(o.id, o.shake.amount, o.shake.speed, t), z = Math.max(1e-4, valueAt(k.scale, t, 1) * sh.zoom);
  const x = valueAt(k.x, t, o.x) + sh.x, y = valueAt(k.y, t, o.y) + sh.y;
  const matrix = mul(mul(mul(move(x * W + dx, y * H + dy), turn(valueAt(k.rotation, t, o.rotation) + r + sh.r)), size(z * zx * (o.flipX ? -1 : 1), z * zy * (o.flipY ? -1 : 1))), move(-w / 2, -h / 2));
  return { matrix, motion: I, w, h, reveal, opacity: Math.min(1, Math.max(0, valueAt(k.opacity, t, o.opacity) * fade)), blur: Math.min(1, Math.max(0, valueAt(k.blur, t, o.blur.amount) + blur)) };
}
/** Draw order: lower tracks first. Items on one track keep videos under pictures, as they always were. */
export const layerOrder = (t: Timeline) => t.overlays.filter((o) => !o.hidden).sort((a, b) => a.track - b.track || (a.kind === b.kind ? 0 : a.kind === 'video' ? -1 : 1));
export const textOrder = (t: Timeline) => t.texts.filter((x) => !x.hidden).sort((a, b) => a.track - b.track);
/** Position, scale, turn and opacity of a title; its own entrance animation is drawn on top of this. */
export const textPose = (x: TextItem, t: number) => ({ x: valueAt(x.keys.x, t, x.x), y: valueAt(x.keys.y, t, x.y), scale: valueAt(x.keys.scale, t, 1), rotation: valueAt(x.keys.rotation, t, x.rotation), opacity: Math.min(1, Math.max(0, valueAt(x.keys.opacity, t, x.opacity))), blur: valueAt(x.keys.blur, t, 0) });

// ---------- Blur, shapes and green screen ----------
/** Blur radius in pixels for a frame of this size. */
export const blurSigma = (amount: number, W: number, H: number) => amount * amount * 0.09 * Math.min(W, H) + amount * 0.012 * Math.min(W, H);
/** A soft-edged shape as CSS. compose.py draws the same ramps. */
export function shapeCss(s: Pick<Mask | Blur, 'shape' | 'x' | 'y' | 'w' | 'h' | 'feather'>, invert: boolean): Record<string, string> {
  const f = Math.max(0.004, s.feather), pc = (v: number) => `${+(v * 100).toFixed(3)}%`;
  const full = 'linear-gradient(#000,#000)';
  let list: string[];
  if (s.shape === 'ellipse') {
    // The ramp runs from 1 - f to 1 + f of the radius.
    const k = 1 + f, stops = invert ? `transparent ${pc((1 - f) / k)}, #000 100%` : `#000 ${pc((1 - f) / k)}, transparent 100%`;
    list = [`radial-gradient(${pc((s.w / 2) * k)} ${pc((s.h / 2) * k)} at ${pc(s.x)} ${pc(s.y)}, ${stops})`];
    return { maskImage: list[0], maskRepeat: 'no-repeat' };
  }
  const ramp = (dir: string, c: number, half: number) => { const g = half * f; return `linear-gradient(${dir}, transparent ${pc(c - half - g)}, #000 ${pc(c - half + g)}, #000 ${pc(c + half - g)}, transparent ${pc(c + half + g)})`; };
  list = [ramp('to right', s.x, s.w / 2), ramp('to bottom', s.y, s.h / 2)];
  if (invert) return { maskImage: [full, ...list].join(', '), maskComposite: 'exclude, intersect', maskRepeat: 'no-repeat' };
  return { maskImage: list.join(', '), maskComposite: 'intersect', maskRepeat: 'no-repeat' };
}
/** The blur shape at a moment. Keyframes let it follow a subject. */
export const blurArea = (x: Pick<Clip | Overlay, 'blur' | 'keys'>, t: number): Blur => {
  if (!hasKeys(x.keys, 'areaX', 'areaY', 'areaSize')) return x.blur;
  const k = valueAt(x.keys.areaSize, t, 1); return { ...x.blur, x: valueAt(x.keys.areaX, t, x.blur.x), y: valueAt(x.keys.areaY, t, x.blur.y), w: x.blur.w * k, h: x.blur.h * k };
};
export const effectOrder = (t: Timeline) => (t.effects ?? []).filter((e) => !e.hidden);
/**
 * Where a point of the original picture lands in the frame, both 0 to 1. `fitted` stops before zooms, moves and turns,
 * which is where blur shapes live; `frame` is where text and layers go.
 */
export function pictureToFrame(c: Clip, a: { width: number; height: number }, t: Timeline, time: number, seconds: number, x: number, y: number) {
  const W = t.width, H = t.height, cover = c.fit === 'cover', s = (cover ? Math.max : Math.min)(W / a.width, H / a.height), w = a.width * s, h = a.height * s;
  const p = cover ? cropPosition(a.width, a.height, W, H, c.focusX, c.focusY) : { x: 0.5, y: 0.5 };
  const fx = x * w + (W - w) * p.x, fy = y * h + (H - h) * p.y, q = clipPose(c, time, seconds, W, H, t.fps), m = mul(q.matrix, q.motion);
  return { fitted: { x: fx / W, y: fy / H }, frame: { x: (m[0] * fx + m[2] * fy + m[4]) / W, y: (m[1] * fx + m[3] * fy + m[5]) / H }, zoom: Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])), scale: { x: w / W, y: h / H } };
}
/** The other way round: a point in the frame back to the original picture. */
export function frameToPicture(c: Clip, a: { width: number; height: number }, t: Timeline, time: number, seconds: number, x: number, y: number) {
  const o = pictureToFrame(c, a, t, time, seconds, 0, 0).frame, i = pictureToFrame(c, a, t, time, seconds, 1, 0).frame, j = pictureToFrame(c, a, t, time, seconds, 0, 1).frame;
  const A = i.x - o.x, B = i.y - o.y, C = j.x - o.x, D = j.y - o.y, det = A * D - B * C || 1e-9, dx = x - o.x, dy = y - o.y; return { x: (dx * D - dy * C) / det, y: (dy * A - dx * B) / det };
}
export const hexRgb = (h: string): [number, number, number] => { const v = parseInt(/^#?([0-9a-f]{6})$/i.exec(h)?.[1] ?? '00b140', 16); return [(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]; };
/**
 * Green screen as plain arithmetic, so that an SVG filter and OpenCV give the same answer.
 * p measures how much of the key colour a pixel holds: near 1 on the screen, near 0 on neutral colours.
 * alpha = 1 - ramp(p, lo, hi), and spill takes the key tint out of what is left.
 */
export function chromaKey(c: Chroma): { p: number[]; lo: number; hi: number; spill: number[] } {
  const L = [0.2126, 0.7152, 0.0722], key = hexRgb(c.color), y = key.reduce((s, v, i) => s + v * L[i], 0), u = key.map((v) => v - y), len = Math.max(0.02, u.reduce((s, v) => s + v * v, 0));
  const dot = u.reduce((s, v) => s + v, 0), p = u.map((v, i) => (v - dot * L[i]) / len);
  const hi = Math.max(0.06, 0.95 - c.tolerance * 0.75), lo = Math.max(0.02, hi - 0.05 - c.softness * 0.5);
  return { p, lo, hi, spill: u.map((v) => v * c.spill) };
}

// ---------- Transitions ----------
export interface Side { matrix: Matrix; opacity: number; blurX: number; blurY: number; split: number; reveal: { type: 'left' | 'circle' | 'clock'; p: number } | null }
export interface Blend { a: Side; b: Side; flash: { color: string; opacity: number; /** Centre of a moving glow, as a fraction of the width. null covers the frame. */ glow: number | null } | null }
type Kind = (typeof TRANSITIONS)[number];
/** Both pictures halfway through a transition. b is drawn over a. Blur is in pixels. */
export function transitionAt(type: Kind, p: number, W: number, H: number): Blend {
  const side = (o: Partial<Side> = {}): Side => ({ matrix: I, opacity: 1, blurX: 0, blurY: 0, split: 0, reveal: null, ...o }), hidden = side({ opacity: 0 }), S = Math.min(W, H);
  const about = (z: number, deg = 0) => mul(mul(mul(move(W / 2, H / 2), turn(deg)), size(z)), move(-W / 2, -H / 2)), swap = (a: Side, b: Side) => (p < 0.5 ? { a, b: hidden } : { a: hidden, b });
  /** Grow a blurred picture just enough to keep its soft edge outside the frame. */
  const grow = (px: number) => 1 + (px * 5) / S;
  const wide = (x: number, y: number) => mul(mul(move(W / 2, H / 2), size(1 + (x * 5) / W, 1 + (y * 5) / H)), move(-W / 2, -H / 2));
  const bump = Math.sin(Math.PI * p), e = p * p * (3 - 2 * p), out: Blend = { a: side(), b: side(), flash: null };
  switch (type) {
    case 'cut': return { ...out, ...swap(side(), side()) };
    case 'crossfade': return { ...out, b: side({ opacity: p }) };
    case 'dip_black': case 'dip_white': return { ...swap(side(), side()), flash: { color: type === 'dip_black' ? '#000000' : '#ffffff', opacity: 1 - Math.abs(p - 0.5) * 2, glow: null } };
    case 'slide_left': return { ...out, a: side({ matrix: move(-p * W, 0) }), b: side({ matrix: move((1 - p) * W, 0) }) };
    case 'slide_right': return { ...out, a: side({ matrix: move(p * W, 0) }), b: side({ matrix: move((p - 1) * W, 0) }) };
    case 'slide_up': return { ...out, a: side({ matrix: move(0, -p * H) }), b: side({ matrix: move(0, (1 - p) * H) }) };
    case 'wipe': return { ...out, b: side({ reveal: { type: 'left', p } }) };
    case 'circle': return { ...out, b: side({ reveal: { type: 'circle', p } }) };
    case 'clock': return { ...out, b: side({ reveal: { type: 'clock', p } }) };
    case 'zoom': return { ...out, a: side({ matrix: about(1 + p * 3) }), b: side({ opacity: Math.max(0, (p - 0.5) * 2) }) };
    case 'blur': { const x = p * S * 0.035, y = (1 - p) * S * 0.035; return { ...out, a: side({ matrix: about(grow(x)), blurX: x, blurY: x }), b: side({ opacity: p, matrix: about(grow(y)), blurX: y, blurY: y }) }; }
    case 'whip_left': case 'whip_right': { const d = type === 'whip_left' ? -1 : 1, bl = bump * W * 0.05; return { ...out, a: side({ matrix: mul(move(d * e * W, 0), wide(bl, 0)), blurX: bl }), b: side({ matrix: mul(move(d * (e - 1) * W, 0), wide(bl, 0)), blurX: bl }) }; }
    case 'whip_up': { const bl = bump * H * 0.05; return { ...out, a: side({ matrix: mul(move(0, -e * H), wide(0, bl)), blurY: bl }), b: side({ matrix: mul(move(0, (1 - e) * H), wide(0, bl)), blurY: bl }) }; }
    case 'spin': { const deg = p < 0.5 ? 60 * (p * 2) ** 2 : -60 * ((1 - p) * 2) ** 2, bl = bump * S * 0.012, x = side({ matrix: about(cover(deg, W, H) * grow(bl), deg), blurX: bl, blurY: bl }); return { ...out, ...swap(x, x) }; }
    case 'zoom_through': { const bl = bump * S * 0.018; return { ...out, ...swap(side({ matrix: about(grow(bl) + (p * 2) ** 2 * 1.5), blurX: bl, blurY: bl }), side({ matrix: about(grow(bl) + ((1 - p) * 2) ** 2 * 0.6), blurX: bl, blurY: bl })) }; }
    case 'glitch': { const n = Math.floor(p * 10), j = Math.sin(n * 12.9898) * 43758.5453, r = j - Math.floor(j) - 0.5, x = side({ matrix: mul(move(r * W * 0.05 * bump, 0), about(1 + 0.12 * bump)), split: (0.004 + Math.abs(r) * 0.03) * bump * W }); return { ...out, ...((n % 3 === 1 ? p > 0.25 : p > 0.62) ? { a: hidden, b: x } : { a: x, b: hidden }) }; }
    case 'flash': return { ...swap(side(), side()), flash: { color: '#ffffff', opacity: p < 0.5 ? (p * 2) ** 3 : (1 - (p - 0.5) * 2) ** 1.5, glow: null } };
    case 'light_leak': return { a: side(), b: side({ opacity: e }), flash: { color: '#ff7a2e', opacity: bump, glow: 1.2 * p - 0.1 } };
  }
}

// ---------- Sound ----------
/** Seconds when someone is speaking on the timeline: from transcripts, or from voice detection when there is none. */
export interface Range { start: number; end: number }
export const DUCK = { level: 0.28, attack: 0.25, release: 0.55 };
/** Music level under speech, as [time, gain] corners joined by straight lines. */
export function duckPoints(speech: Range[], from: number, to: number): [number, number][] {
  const joined: Range[] = [];
  for (const r of [...speech].sort((a, b) => a.start - b.start)) { const l = joined.at(-1); if (l && r.start - l.end < DUCK.attack + DUCK.release + 0.2) l.end = Math.max(l.end, r.end); else joined.push({ ...r }); }
  const pts: [number, number][] = [];
  for (const r of joined) if (r.end + DUCK.release > from && r.start - DUCK.attack < to) pts.push([r.start - DUCK.attack, 1], [r.start, DUCK.level], [r.end, DUCK.level], [r.end + DUCK.release, 1]);
  return pts.map(([t, v]) => [t - from, v]);
}
export function pointAt(pts: [number, number][], t: number): number {
  if (!pts.length) return 1; if (t <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (t < pts[i][0]) { const [a, p] = pts[i - 1], [b, q] = pts[i]; return p + (q - p) * ((t - a) / Math.max(1e-6, b - a)); }
  return pts[pts.length - 1][1];
}
/** Keyframed volume as straight lines close enough to the eased curve. */
export function volumePoints(keys: Keys | undefined): [number, number][] {
  const l = keys?.volume; if (!l?.length) return []; const out: [number, number][] = [];
  l.forEach((k, i) => { const nx = l[i + 1]; out.push([k.t, k.v]); if (!nx) return; if (k.ease === 'hold') out.push([nx.t - 0.001, k.v]); else if (k.ease !== 'linear') for (let j = 1; j < 6; j++) { const t = k.t + ((nx.t - k.t) * j) / 6; out.push([t, valueAt(l, t, 1)]); } });
  return out;
}
export const audioKeys = (a: AudioItem) => volumePoints(a.keys);

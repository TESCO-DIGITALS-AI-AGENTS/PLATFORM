import type { Asset } from './assets';
import { hasKeys, pointAt, valueAt, volumePoints, type Range, duckPoints } from './fx';
import { type Layout, layerSource, layout, sourceToClipTime } from './layout';
import type { AudioItem, Clip, Overlay, Timeline } from './timeline';

/**
 * Some edits cannot run live in a browser: playing backwards, steadying shaky footage, cutting out a person
 * and cleaning sound. A background job makes a small copy for the preview, named by what was done to it.
 * The export does the same work on the original file.
 */
export interface VideoPrep { type: 'video'; assetId: string; from: number; to: number; reverse: boolean; stabilize: number; cutout: boolean }
export interface AudioPrep { type: 'audio'; assetId: string; from: number; to: number; reverse: boolean; clean: 'none' | 'denoise' | 'enhance' }
export type Prep = VideoPrep | AudioPrep;
type Source = { id: string; kind: string; duration: number; hasAudio?: boolean };
const GRID = 10;
/** Work is done in blocks of ten seconds so that a small trim can reuse it. */
const block = (start: number, end: number, duration: number) => ({ from: Math.floor(start / GRID + 1e-6) * GRID, to: Math.min(duration, Math.ceil(end / GRID - 1e-6) * GRID) });
const isClip = (x: Clip | Overlay): x is Clip => 'background' in x;
export const sourceOf = (x: Clip | Overlay) => (isClip(x) ? { start: x.start, end: x.end } : layerSource(x));
export const needsCutout = (x: Clip | Overlay) => !x.chroma.enabled && (isClip(x) ? x.background.mode !== 'keep' : x.cutout);

export function videoPrep(x: Clip | Overlay, a: Source): VideoPrep | null {
  if (a.kind === 'audio' || (isClip(x) && x.kind === 'card')) return null;
  const video = a.kind === 'video', reverse = video && x.reverse, stabilize = video ? Math.round(x.stabilize * 20) / 20 : 0, cutout = needsCutout(x);
  if (!reverse && !stabilize && !cutout) return null;
  const s = sourceOf(x);
  return { type: 'video', assetId: a.id, ...(video ? block(s.start, s.end, a.duration) : { from: 0, to: 0 }), reverse, stabilize, cutout };
}
export function audioPrep(x: Pick<AudioItem, 'denoise' | 'enhance'> & { reverse?: boolean }, a: Source, range?: { start: number; end: number }): AudioPrep | null {
  if (a.hasAudio === false) return null;
  const clean = x.enhance ? 'enhance' : x.denoise ? 'denoise' : 'none', reverse = !!x.reverse;
  if (clean === 'none' && !reverse) return null;
  return { type: 'audio', assetId: a.id, ...(reverse && range ? block(range.start, range.end, a.duration) : { from: 0, to: a.duration }), reverse, clean };
}
export const prepKey = (p: Prep) => `${p.type === 'video' ? 'v' : 'a'}_${Math.round(p.from * 1000)}_${Math.round(p.to * 1000)}${p.reverse ? '_rev' : ''}${p.type === 'video' ? `${p.stabilize ? `_st${Math.round(p.stabilize * 100)}` : ''}${p.cutout ? '_cut' : ''}` : p.clean === 'none' ? '' : `_${p.clean}`}`;
/** Where playback starts inside the prepared copy. */
export const prepStart = (p: Prep, s: { start: number; end: number }) => Math.max(0, p.reverse ? p.to - s.end : s.start - p.from);

/** Everything the preview of this timeline needs prepared. */
export function prepsFor(t: Timeline, assets: Source[]): Prep[] {
  const get = new Map(assets.map((a) => [a.id, a])), out = new Map<string, Prep>();
  const add = (p: Prep | null) => { if (p) out.set(`${p.assetId}/${prepKey(p)}`, p); };
  for (const x of [...t.clips, ...t.overlays]) {
    const a = x.assetId ? get.get(x.assetId) : undefined; if (!a) continue;
    add(videoPrep(x, a)); if (x.volume > 0 && a.kind === 'video') add(audioPrep(x, a, sourceOf(x)));
  }
  for (const x of t.audio) { const a = get.get(x.assetId); if (a) add(audioPrep(x, a)); }
  return [...out.values()];
}

// ---------- Levels, shared by the preview and the export ----------
const fade = (s: number, all: number, a: number, b: number) => (a > 0 ? Math.min(1, Math.max(0, s / a)) : 1) * (b > 0 ? Math.min(1, Math.max(0, (all - s) / b)) : 1);
export const clipGain = (c: Clip, s: number, all: number, fadeIn: number, fadeOut: number) => (hasKeys(c.keys, 'volume') ? valueAt(c.keys.volume, s, 1) : c.volume) * fade(s, all, c.fadeIn, c.fadeOut) * fade(s, all, fadeIn, fadeOut);
export const layerGain = (o: Overlay, s: number) => (hasKeys(o.keys, 'volume') ? valueAt(o.keys.volume, s, 1) : o.volume) * fade(s, o.duration, 0.01, 0.01);
/** speech holds the seconds when someone is talking, on the timeline. */
export function audioGain(a: AudioItem, speech: Range[]): (s: number) => number {
  const duck = a.duck && a.kind === 'music' ? duckPoints(speech, a.start, a.start + a.duration) : [], keys = volumePoints(a.keys);
  return (s) => (keys.length ? pointAt(keys, s) : a.volume) * fade(s, a.duration, a.fadeIn, a.fadeOut) * pointAt(duck, s);
}
type Spoken = Pick<Asset, 'id' | 'hasAudio' | 'analysis' | 'transcript'>;
export const speechIn = (a: Spoken): [number, number][] => a.analysis?.speech ?? a.transcript?.segments.map((s) => [s.start, s.end] as [number, number]) ?? [];
/** Sentences in the source: from the written words, or stretches of voice when the speech has not been written down. */
export function sentencesIn(a: Spoken): [number, number][] {
  const out: [number, number][] = []; if (!a.transcript?.segments.length) return speechIn(a);
  for (const g of a.transcript.segments) {
    if (!g.words.length) { out.push([g.start, g.end]); continue; }
    let from = g.words[0].s; g.words.forEach((w, i) => { const next = g.words[i + 1]; if (!next || /[.!?…。？！]["'”’)]*$/.test(w.t.trim()) || next.s - w.e > 1) { out.push([from, w.e]); if (next) from = next.s; } });
  }
  return out;
}
export function speechRanges(t: Timeline, assets: Spoken[], lay: Layout = layout(t)): Range[] {
  const get = new Map(assets.map((a) => [a.id, a])), out: Range[] = [];
  const add = (id: string | null, from: number, to: number, map: (s: number) => number) => {
    const a = id ? get.get(id) : undefined; if (!a?.hasAudio) return;
    for (const [s, e] of speechIn(a)) if (Math.min(e, to) - Math.max(s, from) > 0.1) out.push({ start: map(Math.max(s, from)), end: map(Math.min(e, to)) });
  };
  for (const p of lay.clips) if (p.clip.kind === 'video' && p.clip.volume > 0 && !p.clip.reverse) add(p.clip.assetId, p.clip.start, p.clip.end, (s) => p.from / t.fps + sourceToClipTime(p.clip, s));
  for (const o of t.overlays) if (o.kind === 'video' && o.volume > 0 && !o.reverse && !o.hidden) { const r = layerSource(o); add(o.assetId, r.start, r.end, (s) => o.start + (s - o.offset) / o.speed); }
  for (const a of t.audio) if ((a.kind === 'voiceover' || a.kind === 'extracted') && a.volume > 0) add(a.assetId, a.offset, a.offset + a.duration, (s) => a.start + s - a.offset);
  return out.sort((a, b) => a.start - b.start);
}

// ---------- Repeated footage ----------
const bits = (a: string, b: string) => { let n = 0; for (let i = 0; i < a.length; i += 4) { let x = parseInt(a.slice(i, i + 4), 16) ^ parseInt(b.slice(i, i + 4), 16); while (x) { n += x & 1; x >>= 1; } } return n; };
export interface Repeat { assetId: string; scene: number; of: { assetId: string; scene: number } }
/** Shots that look almost the same as a better or earlier one, across every file. */
export function findRepeats(assets: Pick<Asset, 'id' | 'analysis' | 'kind'>[]): Repeat[] {
  const all = assets.flatMap((a) => (a.kind === 'video' ? a.analysis?.scenes ?? [] : []).filter((s) => s.sig?.length && !s.flags.includes('black')).map((s) => ({ assetId: a.id, s })));
  all.sort((a, b) => a.s.flags.length - b.s.flags.length || b.s.score - a.s.score);
  const kept: typeof all = [], out: Repeat[] = [];
  for (const x of all) {
    const twin = kept.find((k) => { const d = x.s.sig!.map((h) => Math.min(...k.s.sig!.map((g) => bits(h, g)))); return d.filter((v) => v <= 9).length >= Math.max(1, Math.ceil(d.length * 0.6)); });
    if (twin) out.push({ assetId: x.assetId, scene: x.s.index, of: { assetId: twin.assetId, scene: twin.s.index } }); else kept.push(x);
  }
  return out;
}

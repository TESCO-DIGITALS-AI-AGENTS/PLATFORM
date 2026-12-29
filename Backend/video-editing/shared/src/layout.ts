import type { AudioItem, Clip, Cue, Overlay, Timeline } from './timeline';

type Paced = Pick<Clip, 'speed' | 'ramp' | 'kind'> & { curve?: Clip['curve'] };
const between = (points: [number, number][], u: number) => {
  if (u <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) if (u <= points[i][0]) { const [a, p] = points[i - 1], [b, q] = points[i]; return b - a < 1e-6 ? q : p * (q / p) ** ((u - a) / (b - a)); }
  return points[points.length - 1][1];
};
/** Speed profile as [fraction of source, speed] steps, in playing order. Preview and renderer both use this. */
export function speedSteps(clip: Paced): [number, number][] {
  const s = clip.speed;
  if (clip.kind !== 'video') return [[1, 1]];
  if (clip.ramp === 'custom' && clip.curve && clip.curve.length > 1) {
    const pts = [...clip.curve].sort((a, b) => a[0] - b[0]), N = 12;
    return Array.from({ length: N }, (_, i) => [1 / N, between(pts, (i + 0.5) / N)] as [number, number]);
  }
  if (clip.ramp === 'none' || clip.ramp === 'custom' || Math.abs(s - 1) < 0.01) return [[1, s]];
  const N = 8;
  return Array.from({ length: N }, (_, i) => {
    const u = (i + 0.5) / N;
    // Rush in, slow for the moment, rush out.
    if (clip.ramp === 'hero') { const w = Math.sin(Math.PI * u) ** 2; return [1 / N, 2.2 ** (1 - w) * s ** w] as [number, number]; }
    // Normal, then a sudden slow moment, then a quick exit.
    if (clip.ramp === 'bullet') return [1 / N, i < 3 ? 1 : i < 5 ? s : 2] as [number, number];
    const ease = (1 - Math.cos(Math.PI * u)) / 2;
    const w = clip.ramp === 'dip' ? Math.sin(Math.PI * u) ** 2 : clip.ramp === 'ramp_up' ? ease : 1 - ease;
    return [1 / N, s ** w] as [number, number];
  });
}
/** Output seconds per source second. */
export const stretch = (clip: Paced) => speedSteps(clip).reduce((a, [f, v]) => a + f / v, 0);
export const clipDuration = (clip: Clip) => (clip.end - clip.start) * stretch(clip);

export interface PlacedClip {
  clip: Clip;
  index: number;
  /** Frame positions on the timeline. */
  from: number;
  frames: number;
  /** Overlap with the previous clip, in frames. */
  overlap: number;
}
export interface Layout { clips: PlacedClip[]; totalFrames: number; duration: number }

export function layout(t: Timeline): Layout {
  const lens = t.clips.map((c) => Math.max(1, Math.round(clipDuration(c) * t.fps)));
  const clips: PlacedClip[] = [];
  let cursor = 0;
  t.clips.forEach((clip, i) => {
    let overlap = 0;
    if (i > 0 && clip.transition.type !== 'cut') {
      overlap = Math.min(Math.round(clip.transition.duration * t.fps), Math.floor(lens[i - 1] / 2), Math.floor(lens[i] / 2));
    }
    const from = cursor - overlap;
    clips.push({ clip, index: i, from, frames: lens[i], overlap });
    cursor = from + lens[i];
  });
  return { clips, totalFrames: cursor, duration: cursor / t.fps };
}
export const timelineDuration = (t: Timeline) => layout(t).duration;

/** Seconds into the clip's output for a source time. */
export function sourceToClipTime(clip: Clip, src: number): number {
  const len = clip.end - clip.start;
  if (len <= 0) return 0;
  const p = Math.min(1, Math.max(0, (src - clip.start) / len));
  let u = clip.reverse ? 1 - p : p;
  let out = 0;
  for (const [f, v] of speedSteps(clip)) {
    const take = Math.min(f, u);
    out += (take * len) / v;
    u -= take;
    if (u <= 1e-9) break;
  }
  return out;
}
export function clipTimeToSource(clip: Clip, time: number): number {
  const len = clip.end - clip.start;
  const out = clip.reverse ? (v: number) => clip.start + clip.end - v : (v: number) => v;
  let left = Math.max(0, time);
  let src = clip.start;
  for (const [f, v] of speedSteps(clip)) {
    const lasts = (f * len) / v;
    if (left <= lasts) return out(src + left * v);
    left -= lasts;
    src += f * len;
  }
  return out(clip.end);
}
/** Source seconds a layer plays. */
export const layerSource = (o: Pick<Overlay, 'offset' | 'duration' | 'speed'>) => ({ start: o.offset, end: o.offset + o.duration * o.speed });

export interface PlacedCue { id: string; key: string; start: number; end: number; text: string; words: { t: string; s: number; e: number }[] }

/** Subtitle cues placed on the timeline, following clips and voiceovers wherever they were moved. */
export function placeCues(t: Timeline, lay: Layout = layout(t)): PlacedCue[] {
  let out: PlacedCue[] = []; const part = new Set<PlacedCue>(), manual = new Set<PlacedCue>();
  const push = (cue: Cue, key: string, map: (s: number) => number, lo: number, hi: number) => {
    const s = Math.max(cue.start, lo), e = Math.min(cue.end, hi);
    if (e - s < 0.12) return;
    let text = cue.text;
    let words = cue.words;
    if (words.length && (s > cue.start + 0.05 || e < cue.end - 0.05)) {
      words = words.filter((w) => (w.s + w.e) / 2 >= s && (w.s + w.e) / 2 <= e);
      if (!words.length) return;
      text = words.map((w) => w.t).join(' ');
    }
    const c: PlacedCue = { id: cue.id, key, start: map(s), end: map(e), text, words: words.map((w) => ({ t: w.t, s: map(Math.max(w.s, s)), e: map(Math.min(w.e, e)) })) };
    if (text !== cue.text) part.add(c); if (!cue.assetId) manual.add(c); out.push(c);
  };
  for (const cue of t.subtitles.cues) {
    if (!cue.assetId) { push(cue, cue.id, (s) => s, 0, lay.duration); continue; }
    const first = out.length; let last: { end: number; to: number } | null = null;
    for (const p of lay.clips) {
      if (p.clip.kind !== 'video' || p.clip.assetId !== cue.assetId || p.clip.volume === 0 || p.clip.reverse) continue;
      push(cue, `${cue.id}:${p.clip.id}`, (s) => p.from / t.fps + sourceToClipTime(p.clip, s), p.clip.start, p.clip.end);
      // One line spoken across a cut that leaves nothing out stays one line.
      const now = out.at(-1), before = out.at(-2);
      if (out.length > first + 1 && now!.key.endsWith(`:${p.clip.id}`) && last && Math.abs(last.end - p.clip.start) < 0.05 && last.to === p.from + p.overlap) {
        out.pop(); before!.start = Math.min(before!.start, now!.start); before!.end = Math.max(before!.end, now!.end); before!.words = [...before!.words, ...now!.words]; const all = before!.words.length === cue.words.length; before!.text = all ? cue.text : before!.words.map((w) => w.t).join(' '); if (all) part.delete(before!); part.delete(now!);
      }
      last = { end: p.clip.end, to: p.from + p.frames };
    }
    for (const a of t.audio) {
      if (a.assetId !== cue.assetId || a.kind === 'music') continue;
      push(cue, `${cue.id}:${a.id}`, (s) => a.start + s - a.offset, a.offset, a.offset + a.duration);
    }
  }
  out.sort((a, b) => a.start - b.start);
  // A cut can leave a scrap of a line, such as its last word, that would only flash by.
  out = out.filter((c, i) => { const seen = Math.min(c.end, out[i + 1]?.start ?? Infinity) - c.start; return manual.has(c) || seen >= 0.3 || !(part.has(c) || seen < (c.end - c.start) * 0.6); });
  for (let i = 0; i + 1 < out.length; i++) {
    if (out[i].end > out[i + 1].start) {
      out[i].end = Math.max(out[i].start + 0.05, out[i + 1].start);
      out[i].words = out[i].words.filter((w) => w.s < out[i].end).map((w) => ({ ...w, e: Math.min(w.e, out[i].end) }));
    }
  }
  return out;
}

export const audioEnd = (a: AudioItem) => a.start + a.duration;

/** Beat times of a music item placed on the timeline (handles looping). */
export function placedBeats(a: AudioItem, beats: number[], assetDuration: number, until: number): number[] {
  const out: number[] = [];
  const end = Math.min(until, audioEnd(a));
  // The first pass starts at the offset; every repeat plays the whole track.
  let from = a.offset;
  for (let base = a.start; base < end && assetDuration - from > 0.05; ) {
    for (const b of beats) if (b >= from && base + b - from < end) out.push(base + b - from);
    if (!a.loop) break;
    base += assetDuration - from; from = 0;
  }
  return out;
}

/** Zoom and pan at progress u (0..1) and time t seconds into the clip. px/py place the window, 0..1. */
export function motionAt(type: Clip['motion']['type'], amount: number, u: number, t: number): { zoom: number; px: number; py: number } {
  const z = 1 + amount * 0.6, p = 1 + amount * 0.5;
  switch (type) {
    case 'zoom_in': return { zoom: 1 + (z - 1) * u, px: 0.5, py: 0.5 };
    case 'zoom_out': return { zoom: z - (z - 1) * u, px: 0.5, py: 0.5 };
    case 'punch_in': return { zoom: 1 + (z - 1) * (1 - Math.exp(-t / 0.12)), px: 0.5, py: 0.5 };
    case 'pan_right': return { zoom: p, px: u, py: 0.5 };
    case 'pan_left': return { zoom: p, px: 1 - u, py: 0.5 };
    case 'pan_down': return { zoom: p, px: 0.5, py: u };
    case 'pan_up': return { zoom: p, px: 0.5, py: 1 - u };
    default: return { zoom: 1, px: 0.5, py: 0.5 };
  }
}
/** Where a "cover" crop sits so that the focus point stays as central as possible. 0..1 of the spare room. */
export function cropPosition(srcW: number, srcH: number, w: number, h: number, focusX: number, focusY: number): { x: number; y: number } {
  const k = Math.max(w / srcW, h / srcH), iw = srcW * k, ih = srcH * k;
  const pos = (size: number, view: number, f: number) => (size - view < 0.5 ? 0.5 : Math.min(1, Math.max(0, (size * f - view / 2) / (size - view))));
  return { x: pos(iw, w, focusX), y: pos(ih, h, focusY) };
}

/** Where subtitles sit: lifted just clear of the cinema bar, unless placed inside the bar on purpose. */
export function subtitleY(t: Timeline): number {
  const { y, size } = t.subtitles, edge = 1 - t.letterbox, half = (size * 1.7 * Math.min(t.width, t.height)) / t.height;
  return t.letterbox > 0 && y < edge && y + half > edge ? edge - half : y;
}

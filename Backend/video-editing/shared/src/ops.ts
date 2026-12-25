import { z } from 'zod';
import type { Asset, BrandKit } from './assets';
import { buildSequence, fitDuration, styleClips, syncToBeats } from './autoEdit';
import { scaleKeys, sliceKeys } from './fx';
import { clipDuration, clipTimeToSource, layout, placeCues, sourceToClipTime, speedSteps } from './layout';
import { findRepeats } from './prepared';
import { STYLE_IDS, styleById } from './styles';
import {
  type AudioItem, BLENDS, CARD_STYLES, type Clip, EASES, FONTS, FORMATS, GRADES, KEY_PROPS, KEY_RANGE, type Keys, MOTIONS, OVERLAY_ANIMATIONS, type Overlay, RAMPS, SHAPES, SUBTITLE_STYLES, TEXT_ANIMATIONS, type TextItem, TRANSITIONS,
  type Timeline, makeClip, uid, zAudio, zClip, zCue, zOverlay, zText, zTimeline,
} from './timeline';

/** Every edit, whether made by hand or by an agent, is one of these operations. */
export interface OpContext { assets: Asset[]; brand: BrandKit }
type Scope = 'scene' | 'audio' | 'text';
interface Op<S extends z.ZodType> { description: string; schema: S; scope: Scope; /** Only for the interface; agents never see it. */ ui?: boolean; apply: (t: Timeline, i: z.infer<S>, ctx: OpContext) => string }
const op = <S extends z.ZodType>(scope: Scope, description: string, schema: S, apply: Op<S>['apply']): Op<S> => ({ scope, description, schema, apply });

const zSel = z.union([z.literal('all'), z.array(z.string()).min(1)]).describe('"all" for every footage clip, or a list of clip ids');
const sec = (d: string) => z.number().min(0).describe(d);
const unit = (d: string) => z.number().min(0).max(1).describe(d);
/** Every field optional with defaults stripped: Zod would otherwise fill defaults in and overwrite values the caller never mentioned. */
type Bare<T> = T extends z.ZodDefault<infer I> ? I : T;
type Patch<S extends z.ZodRawShape> = z.ZodObject<{ [K in keyof S]: z.ZodOptional<Bare<S[K]> extends z.core.SomeType ? Bare<S[K]> : never> }>;
const patch = <S extends z.ZodRawShape>(o: z.ZodObject<S>): Patch<S> =>
  z.object(Object.fromEntries(Object.entries(o.shape).map(([k, v]) => [k, (v instanceof z.ZodDefault ? v.unwrap() as z.ZodType : v as unknown as z.ZodType).optional()]))) as unknown as Patch<S>;
const zItems = z.union([z.literal('all'), z.array(z.string()).min(1)]).describe('"all" for every footage clip on the main track, or a list of clip ids and layer ids');
const zArea = { shape: z.enum(SHAPES).optional(), x: z.number().min(-1).max(2).optional().describe('Centre of the shape across the picture, 0 to 1'), y: z.number().min(-1).max(2).optional().describe('Centre down the picture, 0 to 1'), w: z.number().min(0.01).max(3).optional().describe('Width as a fraction of the picture'), h: z.number().min(0.01).max(3).optional().describe('Height as a fraction of the picture'), feather: z.number().min(0).max(1).optional().describe('Softness of the edge') };
const signed = z.number().min(-1).max(1).optional();

export class OpError extends Error { constructor(m: string) { super(m); this.name = 'OpError'; } }
const fail = (m: string): never => { throw new OpError(m); };
const find = <T extends { id: string }>(list: T[], id: string, what: string): T => list.find((x) => x.id === id) ?? fail(`No ${what} with id "${id}".`);
/** Like find, but refuses items the person has locked. */
const open = <T extends { id: string; locked: boolean }>(list: T[], id: string, what: string, p: { locked?: boolean } = {}): T => { const x = find(list, id, what); return x.locked && p.locked !== false ? fail(`That ${what} is locked. Unlock it first.`) : x; };
type Item = { type: 'clip'; x: Clip } | { type: 'overlay'; x: Overlay } | { type: 'text'; x: TextItem } | { type: 'audio'; x: AudioItem };
export function itemById(t: Timeline, id: string): Item | null {
  const c = t.clips.find((x) => x.id === id); if (c) return { type: 'clip', x: c }; const o = t.overlays.find((x) => x.id === id); if (o) return { type: 'overlay', x: o };
  const w = t.texts.find((x) => x.id === id); if (w) return { type: 'text', x: w }; const a = t.audio.find((x) => x.id === id); return a ? { type: 'audio', x: a } : null;
}
const item = (t: Timeline, id: string): Item => { const i = itemById(t, id) ?? fail(`Nothing on the timeline has the id "${id}".`); if (i.type !== 'clip' && i.x.locked) fail('That item is locked. Unlock it first.'); return i; };
/** Clips and layers: everything with a picture that effects can be applied to. */
const pictures = (t: Timeline, sel: 'all' | string[]): (Clip | Overlay)[] => sel === 'all' ? t.clips.filter((c) => c.kind !== 'card') : sel.map((id) => { const i = item(t, id); return i.type === 'clip' || i.type === 'overlay' ? i.x : fail('This effect works on clips and layers, not on text or sound.'); });
const count = (n: number, what = 'item') => `${n} ${what}${n === 1 ? '' : 's'}`;
/** The lowest track with room for something at this time. */
const freeTrack = (list: { start: number; duration: number; track: number }[], start: number, duration: number, from = 0) => { for (let k = from; k < 9; k++) if (!list.some((x) => x.track === k && x.start < start + duration - 0.01 && x.start + x.duration > start + 0.01)) return k; return 9; };
const asset = (ctx: OpContext, id: string, ...kinds: Asset['kind'][]): Asset => {
  const a = ctx.assets.find((x) => x.id === id) ?? fail(`No media with id "${id}" in this project or library.`);
  if (kinds.length && !kinds.includes(a.kind)) fail(`"${a.name}" is ${a.kind}, but this needs ${kinds.join(' or ')}.`);
  if (a.status !== 'ready') fail(`"${a.name}" is still being processed.`);
  return a;
};
const pick = (t: Timeline, sel: 'all' | string[], cards = false): Clip[] =>
  sel === 'all' ? t.clips.filter((c) => cards || c.kind !== 'card') : sel.map((id) => find(t.clips, id, 'clip'));
const defined = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
const n1 = (v: number) => Math.round(v * 100) / 100;

function newClip(ctx: OpContext, c: { assetId: string; start?: number; end?: number }): Clip {
  const a = asset(ctx, c.assetId, 'video', 'image');
  if (a.kind === 'image') return makeClip({ kind: 'image', assetId: a.id, start: 0, end: Math.max(0.2, (c.end ?? 3) - (c.start ?? 0)), label: a.name });
  const start = Math.min(c.start ?? 0, Math.max(0, a.duration - 0.1)), end = Math.min(c.end ?? a.duration, a.duration);
  if (end - start < 0.05) fail(`That range of "${a.name}" is empty. It lasts ${n1(a.duration)}s.`);
  const mid = (start + end) / 2, scene = a.analysis?.scenes.find((s) => mid >= s.start && mid < s.end);
  return makeClip({ kind: 'video', assetId: a.id, start, end, focusX: scene?.focusX ?? 0.5, focusY: scene?.focusY ?? 0.5, label: a.name });
}

/** Speed curve of the part of a clip between two played fractions. */
function curvePart(c: Clip, from: number, to: number): Pick<Clip, 'ramp' | 'curve'> {
  if (c.ramp === 'none' || c.kind !== 'video') return { ramp: c.ramp, curve: c.curve };
  let at = 0; const mid = speedSteps(c).map(([f, v]) => { const p: [number, number] = [at + f / 2, v]; at += f; return p; });
  const value = (u: number) => { const i = mid.findIndex((p) => p[0] >= u); if (i <= 0) return i === 0 ? mid[0][1] : mid[mid.length - 1][1]; const [x, p] = mid[i - 1], [y, q] = mid[i]; return p + ((q - p) * (u - x)) / (y - x); };
  const inside = mid.filter(([u]) => u > from + 0.01 && u < to - 0.01), size = Math.max(1e-6, to - from);
  return { ramp: 'custom', curve: [[0, value(from)], ...inside.map(([u, v]) => [(u - from) / size, v] as [number, number]), [1, value(to)]] };
}
/** The two halves of a clip, cut at a time inside it. Keyframes, reversing and speed changes carry on across the cut. */
function cutClip(c: Clip, local: number): [Clip, Clip] {
  const whole = clipDuration(c), still = c.kind !== 'video', src = still ? local : clipTimeToSource(c, local), len = c.end - c.start, u = still ? local / whole : (c.reverse ? c.end - src : src - c.start) / len;
  const one = structuredClone(c), two: Clip = { ...structuredClone(c), id: uid('clip'), transition: { type: 'cut', duration: 0 }, fadeIn: 0 };
  if (still) { one.end = local; two.end = whole - local; }
  else if (c.reverse) { one.start = src; two.end = src; } else { one.end = src; two.start = src; }
  Object.assign(one, curvePart(c, 0, u), { fadeOut: 0, keys: sliceKeys(c.keys, 0, local) }); Object.assign(two, curvePart(c, u, 1), { keys: sliceKeys(c.keys, local, whole) });
  return [one, two];
}
/** Cut [from,to) out of the timeline and close the gap, moving everything after it. */
function removeRange(t: Timeline, from: number, to: number) {
  const before = layout(t);
  from = Math.max(0, from); to = Math.min(before.duration, to);
  if (to - from < 0.5 / t.fps) fail('That range is empty or outside the video.');
  if (from <= 0 && to >= before.duration - 1e-3) fail('That would remove the whole video.');
  const out: Clip[] = [];
  for (const p of before.clips) {
    const a = p.from / t.fps, b = (p.from + p.frames) / t.fps, c = p.clip;
    if (b <= from + 1e-6 || a >= to - 1e-6) { out.push(c); continue; }
    const head = a < from - 1e-6;
    if (head) out.push(cutClip(c, from - a)[0]);
    if (b > to + 1e-6) { const tail = cutClip(c, to - a)[1]; out.push(head ? tail : { ...tail, id: c.id }); }
  }
  t.clips = out.filter((c) => clipDuration(c) >= 1 / t.fps);
  if (t.clips[0]) t.clips[0].transition = { type: 'cut', duration: 0 };
  const cut = to - from;
  const shift = <T extends { start: number; duration: number; offset?: number; speed?: number; keys?: Keys }>(items: T[]): T[] => items.flatMap((i) => {
    const e = i.start + i.duration;
    const lost = Math.max(0, Math.min(e, to) - Math.max(i.start, from));
    const start = i.start <= from ? i.start : Math.max(from, i.start - cut);
    const duration = i.duration - lost;
    if (duration < 0.1) return [];
    const next = { ...i, start, duration };
    // An item that lost its beginning carries on from the right moment.
    if (lost > 0 && i.start >= from) { if (i.offset !== undefined) next.offset = i.offset + lost * (i.speed ?? 1); if (i.keys) next.keys = sliceKeys(i.keys, lost, i.duration); }
    return [next];
  });
  t.texts = shift(t.texts); t.overlays = shift(t.overlays);
  // Music keeps playing under the cut; everything else moves with the picture.
  t.audio = t.audio.flatMap((i) => (i.kind === 'music' && i.start <= from ? [i] : shift([i])));
  t.subtitles.cues = t.subtitles.cues.flatMap((c) => {
    if (c.assetId) return [c];
    const [s] = shift([{ start: c.start, duration: c.end - c.start }]);
    return s ? [{ ...c, start: s.start, end: s.start + s.duration }] : [];
  });
}

/** Keep music and overlays inside the picture after its length changes. */
export function tidy(t: Timeline, ctx: OpContext): void {
  const end = layout(t).duration;
  if (t.clips[0]) t.clips[0].transition = { type: 'cut', duration: 0 };
  for (const a of t.audio) {
    const src = ctx.assets.find((x) => x.id === a.assetId);
    if (a.kind === 'music') {
      const avail = a.loop || !src ? Infinity : src.duration - a.offset;
      a.duration = Math.max(0.1, Math.min(avail, end - a.start));
    } else if (src) a.duration = Math.min(a.duration, Math.max(0.05, src.duration - a.offset));
  }
  for (const o of t.overlays) { const src = o.kind === 'video' ? ctx.assets.find((x) => x.id === o.assetId) : null; if (src) o.duration = Math.max(0.1, Math.min(o.duration, (src.duration - o.offset) / o.speed)); }
  t.audio = t.audio.filter((a) => a.start < end - 0.05);
  t.texts = t.texts.filter((x) => x.start < end - 0.05).map((x) => ({ ...x, duration: Math.max(0.1, Math.min(x.duration, end - x.start)) }));
  t.overlays = t.overlays.filter((x) => x.start < end - 0.05).map((x) => ({ ...x, duration: Math.max(0.1, Math.min(x.duration, end - x.start)) }));
}

const addMusic = (t: Timeline, a: Asset, volume: number, extra: object = {}) => {
  t.audio.push(zAudio.parse({ id: uid('aud'), assetId: a.id, kind: 'music', start: 0, duration: Math.max(0.1, layout(t).duration), loop: true, volume, fadeIn: 0.3, fadeOut: 1.5, duck: true, label: a.name, ...extra }));
};
export function buildCues(t: Timeline, ctx: OpContext) {
  const ids = new Set([...t.clips.filter((c) => c.kind === 'video').map((c) => c.assetId), ...t.audio.filter((a) => a.kind !== 'music').map((a) => a.assetId)]);
  const cues = t.subtitles.cues.filter((c) => !c.assetId);
  for (const a of ctx.assets) {
    if (!ids.has(a.id) || !a.transcript) continue;
    for (const seg of a.transcript.segments) {
      // Short lines read better on screen: break long sentences at about seven words.
      const words = seg.words.length ? seg.words : [{ t: seg.text.trim(), s: seg.start, e: seg.end }];
      const size = Math.ceil(words.length / Math.ceil(words.length / 7));
      for (let i = 0; i < words.length; i += size) {
        const w = words.slice(i, i + size);
        cues.push(zCue.parse({ id: uid('cue'), assetId: a.id, start: w[0].s, end: Math.max(w[0].s + 0.2, w[w.length - 1].e), text: w.map((x) => x.t).join(' '), words: seg.words.length ? w : [] }));
      }
    }
  }
  t.subtitles.cues = cues;
  return cues.length;
}

const zGradePatch = z.object({
  preset: z.enum(GRADES).optional(), intensity: unit('Strength of the preset').optional(),
  brightness: signed.describe('-1 much darker, 1 much brighter. Subtle changes are 0.1 to 0.25'), contrast: signed, saturation: signed,
  temperature: signed.describe('-1 cool blue, 1 warm orange'), vignette: unit('Darkened edges').optional(), grain: unit('Film grain').optional(),
});
const zTextIn = zText.omit({ id: true, keys: true });
// Effects have operations of their own, which change one setting without resetting the others.
const zOverlayIn = zOverlay.omit({ id: true, kind: true, keys: true, shake: true, chroma: true, blur: true, mask: true, grade: true });

export const OPS = {
  add_clip: op('scene', 'Add footage or a photo to the main video track. start/end are source seconds.', z.object({ assetId: z.string(), start: sec('Source in point').optional(), end: sec('Source out point').optional(), index: z.number().int().min(0).optional().describe('Position in the sequence; omit to append') }), (t, i, ctx) => {
    const c = newClip(ctx, i);
    t.clips.splice(Math.min(i.index ?? t.clips.length, t.clips.length), 0, c);
    return `Added ${c.label} (${n1(clipDuration(c))}s) as clip ${c.id}`;
  }),
  set_sequence: op('scene', 'Replace all footage on the main track with a new ordered list of shots. Use this to select scenes and arrange them. Brand cards are kept. Per-shot effects are reset, so set speed, grading, motion and transitions afterwards.', z.object({ shots: z.array(z.object({ assetId: z.string(), start: sec('Source in point'), end: sec('Source out point') })).min(1).max(200) }), (t, i, ctx) => {
    const made = i.shots.map((s) => newClip(ctx, s));
    const cards = t.clips.filter((c) => c.kind === 'card'), intro = t.clips.length > 1 && t.clips[0].kind === 'card' ? [t.clips[0]] : [];
    t.clips = [...intro, ...made, ...cards.filter((c) => !intro.includes(c))];
    return `Arranged ${made.length} shots: ${made.map((c) => c.id).join(', ')}`;
  }),
  remove_clips: op('scene', 'Delete whole clips and close the gap.', z.object({ clipIds: z.array(z.string()).min(1) }), (t, i) => {
    i.clipIds.forEach((id) => find(t.clips, id, 'clip'));
    t.clips = t.clips.filter((c) => !i.clipIds.includes(c.id));
    return `Removed ${i.clipIds.length} clip${i.clipIds.length > 1 ? 's' : ''}`;
  }),
  remove_range: op('scene', 'Cut a stretch of the finished timeline, in timeline seconds. "Remove the first five seconds" is from 0 to 5.', z.object({ from: sec('Timeline start'), to: sec('Timeline end') }), (t, i) => { removeRange(t, i.from, i.to); return `Removed ${n1(i.from)}s to ${n1(i.to)}s`; }),
  trim_clip: op('scene', 'Change the source in/out points of one clip. For photos and cards, end is the on-screen length.', z.object({ clipId: z.string(), start: sec('New source in point').optional(), end: sec('New source out point').optional() }), (t, i, ctx) => {
    const c = find(t.clips, i.clipId, 'clip');
    const max = c.kind === 'video' ? asset(ctx, c.assetId!).duration : 600;
    const s = c.kind === 'video' ? Math.max(0, i.start ?? c.start) : 0, e = Math.min(max, c.kind === 'video' ? (i.end ?? c.end) : (i.end ?? c.end) - (i.start ?? 0));
    if (e - s < 0.05) fail('A clip must keep at least a few frames.');
    c.start = s; c.end = e;
    return `Trimmed clip to ${n1(clipDuration(c))}s`;
  }),
  split_clip: op('scene', 'Split the clip playing at a timeline time into two.', z.object({ at: sec('Timeline time') }), (t, i) => {
    const p = [...layout(t).clips].reverse().find((x) => i.at * t.fps > x.from + 1 && i.at * t.fps < x.from + x.frames - 1);
    if (!p) return fail('There is no clip to split there.');
    t.clips.splice(p.index, 1, ...cutClip(p.clip, i.at - p.from / t.fps));
    return `Split at ${n1(i.at)}s`;
  }),
  move_clip: op('scene', 'Move a clip to another position in the sequence.', z.object({ clipId: z.string(), toIndex: z.number().int().min(0) }), (t, i) => {
    const c = find(t.clips, i.clipId, 'clip');
    t.clips = t.clips.filter((x) => x !== c); t.clips.splice(Math.min(i.toIndex, t.clips.length), 0, c);
    return `Moved clip to position ${Math.min(i.toIndex, t.clips.length - 1) + 1}`;
  }),
  duplicate_clip: op('scene', 'Repeat a clip straight after itself.', z.object({ clipId: z.string() }), (t, i) => {
    const c = find(t.clips, i.clipId, 'clip');
    t.clips.splice(t.clips.indexOf(c) + 1, 0, { ...structuredClone(c), id: uid('clip') }); return 'Duplicated clip';
  }),
  set_speed: op('scene', 'Slow motion, fast motion or speed ramping. speed 0.5 is half speed, 2 is double. ramp "dip" goes normal, slow (or fast), normal; "ramp_up" eases from normal into speed; "ramp_down" eases from speed back to normal; "hero" rushes in, slows to the given speed for the key moment and rushes out; "bullet" is normal, then a sudden slow moment, then fast; "custom" follows curve, a list of [place in the clip 0 to 1, speed]. This changes the clip length.', z.object({ clips: zSel, speed: z.number().min(0.1).max(8), ramp: z.enum(RAMPS).optional(), curve: z.array(z.tuple([z.number().min(0).max(1), z.number().min(0.1).max(8)])).min(2).max(24).optional() }), (t, i) => {
    const cs = pick(t, i.clips).filter((c) => c.kind === 'video');
    if (!cs.length) fail('Speed can only be changed on video clips.');
    if (i.ramp === 'custom' && !i.curve) fail('A custom ramp needs a curve.');
    cs.forEach((c) => { const was = clipDuration(c); c.speed = i.speed; c.ramp = i.curve ? 'custom' : i.ramp ?? 'none'; c.curve = i.curve ?? []; c.keys = scaleKeys(c.keys, clipDuration(c) / Math.max(0.01, was)); });
    return `Set speed to ${i.speed}x${i.ramp && i.ramp !== 'none' ? ` with a ${i.ramp.replace('_', ' ')} ramp` : ''} on ${cs.length} clip${cs.length > 1 ? 's' : ''}`;
  }),
  set_transition: op('scene', 'Set the transition INTO each given clip from the clip before it. The first clip cannot have one. Typical duration 0.2 to 1. Energetic: whip_left, whip_right, whip_up, spin, zoom_through, glitch, flash. Soft: crossfade, blur, light_leak, dip_black. Graphic: wipe, circle, clock, slides.', z.object({ clips: zSel, type: z.enum(TRANSITIONS), duration: z.number().min(0).max(3).optional() }), (t, i) => {
    const cs = pick(t, i.clips, true).filter((c) => t.clips.indexOf(c) > 0);
    if (!cs.length) fail('A transition needs a clip before it.');
    cs.forEach((c) => { c.transition = { type: i.type, duration: i.type === 'cut' ? 0 : i.duration || 0.5 }; });
    return `Set ${i.type.replace('_', ' ')} on ${cs.length} cut${cs.length > 1 ? 's' : ''}`;
  }),
  set_motion: op('scene', 'Add a zoom or pan to clips. amount 0.15 is subtle, 0.5 is strong.', z.object({ clips: zSel, type: z.enum(MOTIONS), amount: unit('Strength').optional() }), (t, i) => {
    const cs = pick(t, i.clips); cs.forEach((c) => { c.motion = { type: i.type, amount: i.amount ?? 0.3 }; });
    return `Set ${i.type.replace('_', ' ')} on ${cs.length} clip${cs.length > 1 ? 's' : ''}`;
  }),
  set_layer_grade: op('scene', 'Colour grade a layer, with the same settings as set_grade.', zGradePatch.extend({ id: z.string() }), (t, { id, ...g }) => { Object.assign(open(t.overlays, id, 'layer').grade, defined(g)); return 'Graded the layer'; }),
  set_grade: op('scene', 'Colour grade clips. Only the fields given change, so you can nudge an existing look.', zGradePatch.extend({ clips: zSel }), (t, { clips, ...g }) => {
    const cs = pick(t, clips); cs.forEach((c) => { Object.assign(c.grade, defined(g)); });
    return `Graded ${cs.length} clip${cs.length > 1 ? 's' : ''}: ${Object.entries(defined(g)).map(([k, v]) => `${k} ${v}`).join(', ')}`;
  }),
  set_framing: op('scene', 'How clips fill the frame. cover crops, contain adds bars, blur fills the bars with a blurred copy. focusX/focusY choose what the crop keeps, 0 left/top to 1 right/bottom.', z.object({ clips: zSel, fit: z.enum(['cover', 'contain', 'blur']).optional(), focusX: unit('Horizontal focus').optional(), focusY: unit('Vertical focus').optional() }), (t, { clips, ...f }) => {
    const cs = pick(t, clips); cs.forEach((c) => Object.assign(c, defined(f))); return `Reframed ${cs.length} clip${cs.length > 1 ? 's' : ''}`;
  }),
  set_background: op('scene', 'Remove the background behind the main subject and replace it with a colour, a blur of the original, or an image. Works best with one clear subject and is slow to render, so use it only when asked. mode "keep" restores the original.', z.object({ clips: zSel, mode: z.enum(['keep', 'color', 'blur', 'image']), color: z.string().optional(), imageAssetId: z.string().optional() }), (t, i, ctx) => {
    if (i.mode === 'image') asset(ctx, i.imageAssetId ?? fail('Choose an image for the new background.'), 'image');
    const cs = pick(t, i.clips); cs.forEach((c) => { c.background = { mode: i.mode, color: i.color ?? c.background.color, imageAssetId: i.imageAssetId ?? null }; });
    return i.mode === 'keep' ? 'Restored the original background' : `Replaced the background on ${cs.length} clip${cs.length > 1 ? 's' : ''}`;
  }),
  set_chroma_key: op('scene', 'Green screen: make a colour in the footage transparent. On a layer, whatever is underneath shows through. On a main clip, pair it with set_background to choose what goes behind. Use only on footage shot in front of an even coloured screen.', z.object({ items: zItems, enabled: z.boolean().optional(), color: z.string().optional().describe('Screen colour, such as #00b140 for green or #0047bb for blue'), tolerance: unit('How much of the colour to remove, 0.5 is normal').optional(), softness: unit('Edge softness').optional(), spill: unit('How strongly to remove the coloured glow from the subject').optional() }), (t, { items, ...p }) => {
    const xs = pictures(t, items); xs.forEach((x) => Object.assign(x.chroma, { enabled: true }, defined(p))); return p.enabled === false ? 'Turned the green screen key off' : `Keyed out the screen colour on ${count(xs.length)}`;
  }),
  set_reverse: op('scene', 'Play footage backwards, or forwards again. The sound of the clip is reversed with it.', z.object({ items: zItems, reverse: z.boolean() }), (t, i) => {
    const xs = pictures(t, i.items).filter((x) => x.kind === 'video'); if (!xs.length) fail('Only video can be reversed.'); xs.forEach((x) => { x.reverse = i.reverse; }); return `${i.reverse ? 'Reversed' : 'Set to forwards'} ${count(xs.length)}`;
  }),
  set_stabilize: op('scene', 'Steady shaky handheld footage. amount 0 is off, 0.5 is natural, 1 is as steady as possible. It zooms in slightly to hide the moving edges.', z.object({ items: zItems, amount: unit('Strength') }), (t, i) => {
    const xs = pictures(t, i.items).filter((x) => x.kind === 'video'); if (!xs.length) fail('Only video can be stabilised.'); xs.forEach((x) => { x.stabilize = i.amount; }); return i.amount ? `Stabilised ${count(xs.length)}` : 'Turned stabilising off';
  }),
  set_shake: op('scene', 'Add camera shake. amount 0.15 feels handheld, 0.5 is an impact, 0 removes it. speed 1 is natural.', z.object({ items: zItems, amount: unit('Strength'), speed: z.number().min(0.1).max(4).optional() }), (t, i) => {
    const xs = pictures(t, i.items); xs.forEach((x) => { x.shake = { amount: i.amount, speed: i.speed ?? x.shake.speed }; }); return i.amount ? `Added camera shake to ${count(xs.length)}` : 'Removed the camera shake';
  }),
  set_motion_blur: op('scene', 'Blur movement the way a film camera does, in the footage and in zooms, shakes and keyframes. 0.5 looks like film. It slows rendering and shows in exports, not in the live preview.', z.object({ items: zItems, amount: unit('Strength, 0 removes it') }), (t, i) => {
    const xs = pictures(t, i.items); xs.forEach((x) => { x.motionBlur = i.amount; }); return i.amount ? `Added motion blur to ${count(xs.length)}` : 'Removed the motion blur';
  }),
  set_blur: op('scene', 'Blur the picture, or only inside or outside a shape. Use inside to hide a face, plate or logo, outside to draw attention to the subject. The shape stays where it is put; it does not follow a moving subject.', z.object({ items: zItems, amount: unit('Strength, 0 removes it'), where: z.enum(['all', 'inside', 'outside']).optional(), ...zArea }), (t, { items, ...p }) => {
    const xs = pictures(t, items); xs.forEach((x) => { Object.assign(x.blur, defined(p)); if (!p.amount) delete x.keys.blur; }); return p.amount ? `Blurred ${count(xs.length)}` : 'Removed the blur';
  }),
  set_mask: op('scene', 'Show the picture only inside a shape, or outside it with invert. On a layer this gives round or rectangular picture-in-picture.', z.object({ items: zItems, enabled: z.boolean().optional(), invert: z.boolean().optional(), ...zArea }), (t, { items, ...p }) => {
    const xs = pictures(t, items); xs.forEach((x) => Object.assign(x.mask, { enabled: true }, defined(p))); return p.enabled === false ? 'Removed the mask' : `Masked ${count(xs.length)}`;
  }),
  set_transform: op('scene', 'Move, size, rotate, flip or fade the picture of clips and layers. For main clips x and y are offsets from the centre (0.1 is a tenth of the frame) and scale 1 fills the frame. For layers x and y are the centre, 0 to 1, and scale changes the width.', z.object({ items: zItems, x: z.number().min(-2).max(3).optional(), y: z.number().min(-2).max(3).optional(), scale: z.number().min(0.02).max(10).optional(), rotation: z.number().min(-3600).max(3600).optional().describe('Degrees clockwise'), opacity: unit('0 invisible, 1 solid').optional(), flipX: z.boolean().optional().describe('Mirror left to right'), flipY: z.boolean().optional() }), (t, { items, scale, ...p }) => {
    const xs = pictures(t, items); xs.forEach((x) => { Object.assign(x, defined(p)); if (scale !== undefined) { if ('width' in x) { const w = Math.min(4, Math.max(0.02, x.width * scale)); if (x.height !== null) x.height = Math.min(4, Math.max(0.02, x.height * (w / x.width))); x.width = w; } else x.scale = scale; } });
    return `Repositioned ${count(xs.length)}`;
  }),
  set_keyframes: op('scene', 'Animate one property of one clip, layer, text or audio item over time. keys replace the existing ones for that property; an empty list removes them. t is seconds from the start of the item, v is the value: x and y as in set_transform (for text and layers the centre, 0 to 1), scale 1 is normal size, rotation in degrees, opacity, blur and volume. ease shapes the way to the next key; "hold" jumps.', z.object({ id: z.string(), property: z.enum(KEY_PROPS), keys: z.array(z.object({ t: z.number().min(0), v: z.number(), ease: z.enum(EASES).optional() })).max(200) }), (t, i) => {
    const it = item(t, i.id), video = (it.type === 'clip' || it.type === 'overlay') && it.x.kind === 'video';
    if (it.type === 'audio' ? i.property !== 'volume' : i.property === 'volume' && !video) fail(`"${i.property}" cannot be animated on that item.`);
    const len = it.type === 'clip' ? clipDuration(it.x) : it.x.duration, [lo, hi] = KEY_RANGE[i.property];
    if (i.keys.some((k) => k.v < lo || k.v > hi)) fail(`${i.property} must stay between ${lo} and ${hi}.`);
    if (i.keys.some((k) => k.t > len + 0.05)) fail(`That item lasts ${n1(len)}s, so a keyframe cannot be later than that.`);
    const keys = [...i.keys].sort((a, b) => a.t - b.t).filter((k, j, l) => j === l.length - 1 || l[j + 1].t - k.t > 1e-3).map((k) => ({ t: Math.min(k.t, len), v: k.v, ease: k.ease ?? ('ease' as const) }));
    if (keys.length) it.x.keys[i.property] = keys; else delete it.x.keys[i.property];
    return keys.length ? `Set ${count(keys.length, 'keyframe')} for ${i.property}` : `Removed the ${i.property} keyframes`;
  }),
  remove_unwanted: op('scene', 'Remove unnecessary footage from the current timeline without rebuilding it: black, blurry, shaky, too dark or overexposed shots, accidental footage, repeated shots and, if asked, long pauses in speech.', z.object({ weak: z.boolean().optional().describe('Remove weak and accidental shots. Default true'), repeats: z.boolean().optional().describe('Remove repeated shots. Default true'), pauses: z.boolean().optional().describe('Also cut silent pauses. Only for footage of someone speaking'), minPause: z.number().min(0.4).max(10).optional().describe('Shortest pause to cut, in seconds. Default 1') }), (t, i, ctx) => {
    const again = new Set(i.repeats === false ? [] : findRepeats(ctx.assets.filter((a) => t.clips.some((c) => c.assetId === a.id))).map((r) => `${r.assetId}/${r.scene}`)), min = i.minPause ?? 1, why: string[] = [];
    const next: Clip[] = [];
    for (const c of t.clips) {
      const a = ctx.assets.find((x) => x.id === c.assetId); if (c.kind !== 'video' || !a?.analysis) { next.push(c); continue; }
      const bad: [number, number, string][] = [];
      for (const s of a.analysis.scenes) { const f = i.weak === false ? '' : s.unwanted || s.flags.filter((x) => x !== 'static' && x !== 'too_short').join(' and '); if (f) bad.push([s.start, s.end, f]); else if (again.has(`${a.id}/${s.index}`)) bad.push([s.start, s.end, 'repeated']); }
      if (i.pauses) for (const [s, e] of a.analysis.silences) if (e - s >= min) bad.push([s + 0.15, e - 0.15, 'pause']);
      bad.sort((x, y) => x[0] - y[0]);
      const keep: [number, number][] = []; let at = c.start;
      for (const [s, e, f] of bad) { if (e <= at || s >= c.end) continue; if (s - at > 0.25) keep.push([at, s]); if (Math.min(e, c.end) - Math.max(s, at) > 0.05) why.push(`${n1(Math.min(e, c.end) - Math.max(s, at))}s ${f}`); at = Math.max(at, e); }
      if (c.end - at > 0.25) keep.push([at, c.end]);
      if (keep.length === 1 && keep[0][0] === c.start && keep[0][1] === c.end) { next.push(c); continue; }
      const parts = c.reverse ? keep.reverse() : keep;
      parts.forEach(([s, e], k) => next.push({ ...structuredClone(c), id: k ? uid('clip') : c.id, start: s, end: e, keys: sliceKeys(c.keys, sourceToClipTime(c, c.reverse ? e : s), sourceToClipTime(c, c.reverse ? s : e)), ...(k ? { transition: { type: 'cut' as const, duration: 0 }, fadeIn: 0 } : {}), ...(k < parts.length - 1 ? { fadeOut: 0 } : {}) }));
    }
    if (!why.length) return 'Found nothing to remove: no weak or repeated footage is in this edit';
    if (!next.some((c) => c.kind !== 'card')) fail('Every shot in this edit is weak or repeated, so removing them would leave nothing.');
    t.clips = next; return `Removed ${why.length > 6 ? `${why.slice(0, 6).join(', ')} and ${why.length - 6} more` : why.join(', ')}`;
  }),
  remove_items: op('scene', 'Delete any mix of clips, layers, texts and audio items.', z.object({ ids: z.array(z.string()).min(1) }), (t, i) => {
    i.ids.forEach((id) => item(t, id)); const gone = new Set(i.ids), rest = <T extends { id: string }>(l: T[]) => l.filter((x) => !gone.has(x.id));
    t.clips = rest(t.clips); t.overlays = rest(t.overlays); t.texts = rest(t.texts); t.audio = rest(t.audio); return `Removed ${count(i.ids.length)}`;
  }),
  duplicate_items: op('scene', 'Repeat clips, layers, texts or audio items straight after themselves.', z.object({ ids: z.array(z.string()).min(1) }), (t, i) => {
    for (const id of i.ids) { const it = item(t, id); if (it.type === 'clip') t.clips.splice(t.clips.indexOf(it.x) + 1, 0, { ...structuredClone(it.x), id: uid('clip') }); else if (it.type === 'overlay') t.overlays.push({ ...structuredClone(it.x), id: uid('ovl'), start: it.x.start + it.x.duration }); else if (it.type === 'text') t.texts.push({ ...structuredClone(it.x), id: uid('txt'), start: it.x.start + it.x.duration }); else t.audio.push({ ...structuredClone(it.x), id: uid('aud'), start: it.x.start + it.x.duration }); }
    return `Duplicated ${count(i.ids.length)}`;
  }),
  paste_items: { ...op('scene', 'Paste copied items at a timeline time.', z.object({ at: sec('Timeline time'), clips: z.array(zClip).max(200).optional(), overlays: z.array(zOverlay).max(200).optional(), texts: z.array(zText).max(200).optional(), audio: z.array(zAudio).max(200).optional() }), (t, i, ctx) => {
    const groups = [i.overlays ?? [], i.texts ?? [], i.audio ?? []], first = Math.min(...groups.flat().map((x) => x.start)); let n = 0;
    for (const c of i.clips ?? []) for (const id of [c.assetId, c.background.imageAssetId, c.card?.logoAssetId]) if (id) asset(ctx, id);
    for (const x of [...(i.overlays ?? []), ...(i.audio ?? [])]) asset(ctx, x.assetId);
    if (i.clips?.length) { const lay = layout(t), at = lay.clips.findIndex((p) => i.at < (p.from + p.frames / 2) / t.fps); t.clips.splice(at < 0 ? t.clips.length : at, 0, ...i.clips.map((c) => ({ ...c, id: uid('clip') }))); n += i.clips.length; }
    const place = <T extends { start: number; id: string; locked: boolean }>(l: T[], p: string) => l.map((x) => { n++; return { ...x, id: uid(p), start: i.at + x.start - first, locked: false }; });
    for (const o of place(i.overlays ?? [], 'ovl')) t.overlays.push({ ...o, track: freeTrack(t.overlays, o.start, o.duration, o.track) });
    for (const x of place(i.texts ?? [], 'txt')) t.texts.push({ ...x, track: freeTrack(t.texts, x.start, x.duration, x.track) });
    t.audio.push(...place(i.audio ?? [], 'aud'));
    if (!n) fail('There is nothing to paste.'); return `Pasted ${count(n)}`;
  }), ui: true },
  clip_to_layer: op('scene', 'Move a clip from the main track onto a layer above it, at the same time and full size. Resize it afterwards for picture-in-picture. The gap on the main track closes.', z.object({ clipId: z.string(), start: sec('Timeline start; default is where the clip is now').optional(), track: z.number().int().min(0).max(9).optional() }), (t, i) => {
    const p = layout(t).clips.find((x) => x.clip.id === i.clipId) ?? fail('No such clip.'), c = p.clip; if (c.kind === 'card' || !c.assetId) return fail('Cards stay on the main track.');
    if (t.clips.length < 2) fail('The main track needs at least one clip.');
    // The main track gets shorter, and a layer past its end would never be seen.
    const duration = c.kind === 'video' ? (c.end - c.start) / c.speed : c.end, left = layout({ ...t, clips: t.clips.filter((x) => x !== c) }).duration, start = Math.max(0, Math.min(i.start ?? p.from / t.fps, left - duration));
    const o = zOverlay.parse({ ...structuredClone(c), id: uid('ovl'), start, duration, offset: c.kind === 'video' ? c.start : 0, x: 0.5 + c.x, y: 0.5 + c.y, width: Math.min(4, Math.max(0.02, c.scale)), height: Math.min(4, Math.max(0.02, c.scale)), animation: 'none', cutout: c.background.mode !== 'keep' && !c.chroma.enabled, keys: Object.fromEntries(Object.entries(c.keys).map(([k, l]) => [k, k === 'x' || k === 'y' ? l!.map((q) => ({ ...q, v: q.v + 0.5 })) : l])), track: i.track ?? freeTrack(t.overlays, start, duration) });
    t.clips = t.clips.filter((x) => x !== c); t.overlays.push(o); return `Moved the clip to a layer as ${o.id}`;
  }),
  layer_to_clip: op('scene', 'Move a video or photo layer onto the main track.', z.object({ id: z.string(), index: z.number().int().min(0).optional() }), (t, i, ctx) => {
    const o = open(t.overlays, i.id, 'layer'), a = asset(ctx, o.assetId), video = o.kind === 'video';
    const c = makeClip({ ...structuredClone({ rotation: o.rotation, flipX: o.flipX, flipY: o.flipY, opacity: o.opacity, reverse: o.reverse, stabilize: o.stabilize, motionBlur: o.motionBlur, shake: o.shake, chroma: o.chroma, blur: o.blur, mask: o.mask, grade: o.grade, volume: o.volume, denoise: o.denoise, enhance: o.enhance, speed: o.speed, focusX: o.focusX, focusY: o.focusY }), kind: o.kind, assetId: o.assetId, start: video ? o.offset : 0, end: video ? o.offset + o.duration * o.speed : o.duration, label: a.name });
    t.overlays = t.overlays.filter((x) => x !== o); t.clips.splice(Math.min(i.index ?? t.clips.length, t.clips.length), 0, c); return `Moved the layer to the main track as ${c.id}`;
  }),
  arrange_layer: op('scene', 'Change which layer is on top.', z.object({ id: z.string(), to: z.enum(['front', 'forward', 'backward', 'back']) }), (t, i) => {
    const o = open(t.overlays, i.id, 'layer'), used = [...new Set(t.overlays.map((x) => x.track))].sort((a, b) => a - b), at = used.indexOf(o.track);
    if (i.to === 'front') { if (at < used.length - 1 || t.overlays.some((x) => x !== o && x.track === o.track)) o.track = Math.min(9, used[used.length - 1] + 1); }
    else if (i.to === 'back') { if (used[0] > 0) o.track = used[0] - 1; else if (at > 0 || t.overlays.some((x) => x !== o && x.track === o.track)) { for (const x of t.overlays) if (x !== o) x.track = Math.min(9, x.track + 1); o.track = 0; } }
    else { const other = used[at + (i.to === 'forward' ? 1 : -1)]; if (other === undefined) o.track = Math.min(9, Math.max(0, o.track + (i.to === 'forward' ? 1 : -1))); else { const was = o.track; for (const x of t.overlays) if (x.track === other) x.track = was; o.track = other; } }
    return `Moved the layer to track ${o.track + 1}`;
  }),
  set_format: op('scene', 'Change the frame shape. Footage is reframed around its subject.', z.object({ format: z.enum(Object.keys(FORMATS) as [keyof typeof FORMATS]).optional(), width: z.number().int().min(64).max(4096).optional(), height: z.number().int().min(64).max(4096).optional(), fps: z.number().min(10).max(60).optional() }), (t, i) => {
    const f = i.format ? FORMATS[i.format] : null;
    t.width = Math.round((i.width ?? f?.width ?? t.width) / 2) * 2; t.height = Math.round((i.height ?? f?.height ?? t.height) / 2) * 2; t.fps = i.fps ?? t.fps;
    return `Set format to ${t.width}×${t.height} at ${t.fps} fps`;
  }),
  apply_style: op('scene', 'Apply a predefined editing style (grade, motion, transitions, slow motion, letterbox, text look) to the current shots without changing which shots are used.', z.object({ styleId: z.enum(STYLE_IDS) }), (t, i) => {
    const s = styleById(i.styleId)!;
    styleClips(t, s); t.letterbox = s.letterbox; t.fadeIn = s.fade; t.fadeOut = s.fade; t.styleId = s.id; t.subtitles.style = s.subtitles;
    for (const x of t.texts) Object.assign(x, s.text);
    for (const c of t.clips) if (c.card) c.card.style = s.card;
    return `Applied the ${s.name} style`;
  }),
  auto_edit: op('scene', 'Build a full first cut automatically: picks the strongest scenes from the footage, drops weak ones, arranges, trims to the target length and applies a style. If the timeline has music and the style is beat-matched, cuts land on beats.', z.object({ styleId: z.enum(STYLE_IDS), seconds: z.number().min(2).max(1800).describe('Target length') }), (t, i, ctx) => {
    const s = styleById(i.styleId)!;
    const used = new Set(t.clips.map((c) => c.assetId));
    const all = ctx.assets.filter((a) => a.role === 'footage' && a.status === 'ready' && a.kind !== 'audio' && (a.projectId || used.has(a.id)));
    if (!all.length) fail('Upload some footage first.');
    buildSequence(t, all, i.seconds, s);
    t.letterbox = s.letterbox; t.fadeIn = s.fade; t.fadeOut = s.fade; t.styleId = s.id; t.subtitles.style = s.subtitles;
    if (s.beatSync && t.audio.some((a) => a.kind === 'music')) {
      try {
        syncToBeats(t, ctx.assets);
        // Moving cuts changes the length. The last shot ends on no cut, so it can absorb the difference.
        const last = t.clips.at(-1)!, left = i.seconds - layout(t).duration;
        if (last.kind === 'card' && last.end + left >= 1.5) last.end += left; else fitDuration(t, i.seconds, ctx.assets);
      } catch { /* unclear beat: keep the cut as is */ }
    }
    return `Built a ${n1(layout(t).duration)}s ${s.name} edit from ${t.clips.length} shots`;
  }),
  fit_duration: op('scene', 'Trim or extend the current shots so the whole video lasts this long.', z.object({ seconds: z.number().min(1).max(3600) }), (t, i, ctx) => { fitDuration(t, i.seconds, ctx.assets); return `Video is now ${n1(layout(t).duration)}s`; }),
  set_finish: op('scene', 'Cinema bars, overall fade in/out and master volume.', z.object({ letterbox: z.number().min(0).max(0.3).optional().describe('Bar height as a fraction of frame height; 0.11 looks cinematic, 0 removes them'), fadeIn: z.number().min(0).max(5).optional(), fadeOut: z.number().min(0).max(5).optional(), masterVolume: z.number().min(0).max(2).optional() }), (t, i) => { Object.assign(t, defined(i)); return 'Updated the finishing touches'; }),

  add_audio: op('audio', 'Put music, a voiceover, a sound effect or extracted sound on an audio track. Only library or uploaded audio can be used.', patch(zAudio.omit({ id: true, label: true, duration: true, keys: true })).extend({ assetId: z.string(), kind: z.enum(['music', 'voiceover', 'sfx', 'extracted']), duration: z.number().min(0.05).optional() }), (t, i, ctx) => {
    const a = asset(ctx, i.assetId, 'audio', 'video');
    if (!a.hasAudio) fail(`"${a.name}" has no sound.`);
    if (i.kind === 'music') addMusic(t, a, i.volume ?? 0.8, defined(i));
    else t.audio.push(zAudio.parse({ id: uid('aud'), start: 0, duration: Math.max(0.05, a.duration - (i.offset ?? 0)), label: a.name, ...defined(i) }));
    return `Added ${i.kind} "${a.name}" as ${t.audio[t.audio.length - 1].id}`;
  }),
  replace_music: op('audio', 'Swap the background music for another track, keeping its volume. Adds music if there is none.', z.object({ assetId: z.string() }), (t, i, ctx) => {
    const a = asset(ctx, i.assetId, 'audio'); const old = t.audio.find((x) => x.kind === 'music');
    t.audio = t.audio.filter((x) => x.kind !== 'music'); addMusic(t, a, old?.volume ?? 0.8, old ? { duck: old.duck, fadeIn: old.fadeIn, fadeOut: old.fadeOut } : {});
    return `Background music is now "${a.name}"`;
  }),
  update_audio: op('audio', 'Change volume, fades, timing, looping, ducking, noise reduction (denoise) or voice enhancement (enhance) of an item on the audio tracks.', patch(zAudio.omit({ assetId: true, kind: true, label: true, keys: true })).extend({ id: z.string() }), (t, { id, ...p }) => {
    const a = open(t.audio, id, 'audio item', p); Object.assign(a, defined(p)); return `Updated ${a.label || a.kind}`;
  }),
  remove_audio: op('audio', 'Remove an item from the audio tracks.', z.object({ id: z.string() }), (t, i) => { const a = open(t.audio, i.id, 'audio item'); t.audio = t.audio.filter((x) => x !== a); return `Removed ${a.label || a.kind}`; }),
  set_clip_audio: op('audio', 'Change the original sound of video clips: volume (0 mutes, 1 is unchanged), noise reduction, voice enhancement and fades. enhance makes speech clearer and more even, and includes noise reduction.', z.object({ clips: zSel, volume: z.number().min(0).max(3).optional(), denoise: z.boolean().optional(), enhance: z.boolean().optional(), fadeIn: z.number().min(0).max(10).optional(), fadeOut: z.number().min(0).max(10).optional() }), (t, { clips, ...p }) => {
    const cs = pick(t, clips); cs.forEach((c) => Object.assign(c, defined(p))); return `Changed the original sound on ${cs.length} clip${cs.length > 1 ? 's' : ''}`;
  }),
  extract_audio: op('audio', 'Lift the sound of a clip onto its own audio track and mute the clip.', z.object({ clipId: z.string() }), (t, i, ctx) => {
    const p = layout(t).clips.find((x) => x.clip.id === i.clipId) ?? fail('No such clip.'); const c = p.clip;
    if (c.kind !== 'video' || !asset(ctx, c.assetId!).hasAudio) fail('That clip has no sound.');
    if (c.reverse) fail('Set the clip to play forwards before extracting its sound.');
    if (c.speed !== 1) fail('Set the clip back to normal speed before extracting its sound.');
    t.audio.push(zAudio.parse({ id: uid('aud'), assetId: c.assetId, kind: 'extracted', start: p.from / t.fps, offset: c.start, duration: c.end - c.start, volume: c.volume || 1, denoise: c.denoise, enhance: c.enhance, label: `Sound of ${c.label}` }));
    c.volume = 0; return 'Moved the clip sound to its own track';
  }),
  auto_music: op('audio', 'Choose suitable background music from the library and the uploaded music, and set its level. It matches the mood, or the style of the edit when no mood is given.', z.object({ mood: z.enum(['cinematic', 'elegant', 'house', 'street', 'lofi', 'upbeat', 'corporate']).optional(), volume: z.number().min(0).max(3).optional() }), (t, i, ctx) => {
    const st = t.styleId ? styleById(t.styleId) : undefined, want = i.mood ? [i.mood] : st?.music ?? ['upbeat'], old = t.audio.find((x) => x.kind === 'music'), pace = t.clips.length ? layout(t).duration / t.clips.length : 3;
    const rank = (a: Asset) => { const k = want.findIndex((w) => a.tags.includes(w)); return (k < 0 ? -5 : 5 - k) + (a.builtin ? 0 : 1.5) + (a.id === old?.assetId ? -0.5 : 0) + ((a.analysis?.bpm ?? 100) > 110 === pace < 2 ? 0.8 : 0); };
    const best = ctx.assets.filter((a) => a.role === 'music' && a.status === 'ready' && a.kind === 'audio').sort((a, b) => rank(b) - rank(a))[0]; if (!best) return fail('There is no music in the library or your uploads.');
    t.audio = t.audio.filter((x) => x.kind !== 'music'); addMusic(t, best, i.volume ?? st?.musicVolume ?? 0.7); return `Chose "${best.name}"${best.tags.length ? ` (${best.tags.join(', ')})` : ''} as background music`;
  }),
  add_sound_effects: op('audio', 'Sound design: place cinematic effects where the picture calls for them, such as whooshes on moving transitions, a hit on the brand card and a riser leading into it. Running it again replaces what it placed before.', z.object({ amount: z.enum(['light', 'normal', 'heavy']).optional(), volume: z.number().min(0).max(2).optional() }), (t, i, ctx) => {
    const lib = (id: string) => ctx.assets.find((a) => a.role === 'sfx' && a.status === 'ready' && a.name === id), amount = i.amount ?? 'normal', lay = layout(t), v = i.volume ?? 0.6; let n = 0, last = -9;
    t.audio = t.audio.filter((a) => !a.label.startsWith('Auto: '));
    const put = (name: string, at: number, volume: number, lead = 0) => { const a = lib(name), start = Math.max(0, at - lead); if (!a || start >= lay.duration - 0.1) return; t.audio.push(zAudio.parse({ id: uid('aud'), assetId: a.id, kind: 'sfx', start, duration: Math.min(a.duration, lay.duration - start), volume: volume * v, label: `Auto: ${name}` })); n++; };
    const by: Record<string, [string, number]> = { whip_left: ['Whoosh', 1], whip_right: ['Whoosh', 1], whip_up: ['Whoosh', 1], slide_left: ['Whoosh', 0.8], slide_right: ['Whoosh', 0.8], slide_up: ['Whoosh', 0.8], spin: ['Whoosh', 1], zoom: ['Deep Whoosh', 0.9], zoom_through: ['Deep Whoosh', 1], blur: ['Deep Whoosh', 0.6], wipe: ['Whoosh', 0.6], circle: ['Deep Whoosh', 0.6], clock: ['Whoosh', 0.6], glitch: ['Glitch', 0.9], flash: ['Camera Shutter', 0.8], light_leak: ['Deep Whoosh', 0.5], dip_white: ['Camera Shutter', 0.5], crossfade: ['Deep Whoosh', 0.35], dip_black: ['Sub Drop', 0.5] };
    for (const p of lay.clips) {
      const at = (p.from + p.overlap / 2) / t.fps, c = p.clip;
      if (c.kind === 'card') { put(c.card?.style === 'luxury_gold' ? 'Logo Shimmer' : c.card?.style === 'glitch' ? 'Glitch' : 'Cinematic Impact', at + 0.25, 1, 0.05); const r = lib('Riser'); if (r && p.from / t.fps > 3 && amount !== 'light') put('Riser', at + 0.2, 0.6, r.duration); last = at; continue; }
      const e = p.overlap ? by[c.transition.type] : undefined, soft = c.transition.type === 'crossfade' || c.transition.type === 'dip_black';
      if (e && at - last > (amount === 'heavy' ? 0.3 : amount === 'light' ? 3 : 1) && (!soft || amount !== 'light')) { const a = lib(e[0]); put(e[0], at, e[1], a ? Math.min(0.35, a.duration * 0.4) : 0); last = at; }
      else if (amount === 'heavy' && !p.overlap && p.index && at - last > 1.5) { put('Cinematic Impact', at, 0.35, 0.02); last = at; }
      if (amount !== 'light' && c.kind === 'video' && c.speed < 0.7 && at - last > 2) { put('Sub Drop', at + 0.1, 0.5); last = at; }
    }
    if (amount !== 'light') for (const o of t.overlays) if (o.kind === 'image' && !o.hidden && o.animation !== 'none' && o.animation !== 'fade') put('Logo Shimmer', o.start, 0.5);
    if (!n) fail('There is no transition, card or slow-motion moment here for an effect to land on. Add transitions first, or place an effect by hand with add_audio.');
    return `Placed ${count(n, 'sound effect')} on the picture`;
  }),
  balance_levels: op('audio', 'Set sensible levels for everything from measured loudness: speech at a clear, even level and music well below it, or louder when nobody speaks.', z.object({}), (t, _i, ctx) => {
    const get = (id: string | null) => ctx.assets.find((a) => a.id === id), gain = (id: string | null, target: number) => { const l = get(id)?.analysis?.loudness; return !l || l.silent ? null : Math.round(Math.min(2.5, Math.max(0.05, 10 ** ((target - l.integrated) / 20))) * 100) / 100; };
    const talks = (id: string | null) => { const a = get(id); return !!a && (a.analysis?.speech ? a.analysis.speech.length > 0 : !!a.transcript?.segments.length); }; let n = 0;
    const voice = t.clips.some((c) => c.kind === 'video' && c.volume > 0 && talks(c.assetId)) || t.audio.some((a) => a.kind === 'voiceover' || (a.kind === 'extracted' && talks(a.assetId)));
    for (const c of t.clips) if (c.kind === 'video' && c.volume > 0) { const g = c.enhance ? 1 : gain(c.assetId, talks(c.assetId) ? -16 : -28); if (g !== null) { c.volume = g; n++; } }
    for (const a of t.audio) { if (a.locked) continue; const g = a.enhance ? 1 : gain(a.assetId, a.kind === 'music' ? (voice ? -21 : -15) : a.kind === 'sfx' ? -18 : -16); if (g !== null) { a.volume = g; n++; if (a.kind === 'music') a.duck = voice || a.duck; } }
    if (!n) fail('There is no sound to balance.'); return `Balanced ${count(n, 'level')}${voice ? ', with music under the speech' : ''}`;
  }),
  attach_recording: { ...op('audio', 'Replace the sound of a clip with a separate recording that has been lined up with it.', z.object({ clipId: z.string(), assetId: z.string(), offset: z.number().describe('Time in the recording that matches the start of the footage') }), (t, i, ctx) => {
    const p = layout(t).clips.find((x) => x.clip.id === i.clipId) ?? fail('No such clip.'), c = p.clip, a = asset(ctx, i.assetId, 'audio', 'video');
    if (c.kind !== 'video') fail('Only video clips can be synchronised.'); if (c.speed !== 1 || c.reverse) fail('Set the clip to normal speed and direction before synchronising sound to it.');
    const from = c.start + i.offset, late = Math.max(0, -from), start = Math.max(0, from), length = Math.min(c.end - c.start - late, a.duration - start);
    if (length < 0.1) fail('The recording does not cover this part of the footage.');
    t.audio.push(zAudio.parse({ id: uid('aud'), assetId: a.id, kind: 'voiceover', start: p.from / t.fps + late, offset: start, duration: length, volume: 1, label: a.name })); c.volume = 0;
    return `Synchronised "${a.name}" with the clip and muted the camera sound`;
  }), ui: true },
  sync_to_beats: op('audio', 'Move the cuts onto the beats of the music. every 1 allows any beat, 2 every second beat, 4 only bars.', z.object({ audioId: z.string().optional(), every: z.number().int().min(1).max(8).optional() }), (t, i, ctx) => { const n = syncToBeats(t, ctx.assets, i.audioId, i.every); return `Moved ${n} cut${n === 1 ? '' : 's'} onto the beat`; }),

  add_text: op('text', 'Add a title or text overlay. x and y are the centre of the text, 0 to 1 across the frame. size is a fraction of the shorter side: 0.05 caption, 0.09 title, 0.16 huge. Keep it at least 0.1 from the edges.', patch(zTextIn).extend({ text: z.string().min(1).max(400), start: sec('Timeline start'), duration: z.number().min(0.1).describe('Seconds on screen') }), (t, i) => {
    const s = t.styleId ? styleById(t.styleId)?.text : undefined;
    const x = zText.parse({ id: uid('txt'), ...s, track: freeTrack(t.texts, i.start, i.duration), ...defined(i) }); t.texts.push(x); return `Added text "${x.text}" as ${x.id}`;
  }),
  update_text: op('text', 'Change the wording, timing, position, font, size, colour or animation of a text.', patch(zTextIn).extend({ id: z.string() }), (t, { id, ...p }) => { const x = open(t.texts, id, 'text', p); Object.assign(x, defined(p)); return `Updated text "${x.text}"`; }),
  remove_text: op('text', 'Remove a text.', z.object({ id: z.string() }), (t, i) => { const x = open(t.texts, i.id, 'text'); t.texts = t.texts.filter((y) => y !== x); return `Removed text "${x.text}"`; }),
  add_brand_card: op('text', 'Add a full-screen animated brand or title card. Use it for a brand reveal at the end or an opening title. Fields left out come from the Brand Kit.', z.object({ position: z.enum(['start', 'end']), title: z.string().max(80).optional(), tagline: z.string().max(140).optional(), duration: z.number().min(1).max(12).optional(), style: z.enum(CARD_STYLES).optional(), background: z.string().optional(), color: z.string().optional(), accent: z.string().optional(), font: z.enum(FONTS).optional(), useLogo: z.boolean().optional() }), (t, i, { brand }) => {
    const title = i.title ?? brand.name;
    if (!title) fail('Give the brand name, or fill in the Brand Kit first.');
    const st = t.styleId ? styleById(t.styleId)?.card : undefined;
    const len = i.duration ?? 3;
    const c = makeClip({ kind: 'card', assetId: null, start: 0, end: len, label: title, card: {
      title, tagline: i.tagline ?? (i.title && i.title.toLowerCase() !== brand.name.toLowerCase() ? '' : brand.tagline), style: i.style ?? st ?? (brand.cardStyle as Clip['card'] extends infer C ? C extends { style: infer X } ? X : never : never),
      background: i.background ?? brand.background, color: i.color ?? brand.primary, accent: i.accent ?? brand.accent, font: i.font ?? (brand.font as (typeof FONTS)[number]), logoAssetId: i.useLogo === false ? null : brand.logoAssetId } });
    if (i.position === 'start') {
      t.clips.unshift(c); if (t.clips[1]) t.clips[1].transition = { type: 'crossfade', duration: 0.6 };
      const by = layout(t).clips[1] ? layout(t).clips[1].from / t.fps : len;
      for (const x of [...t.texts, ...t.overlays, ...t.audio.filter((a) => a.kind !== 'music'), ...t.subtitles.cues.filter((q) => !q.assetId)]) { x.start += by; if ('end' in x) x.end += by; }
    } else { if (t.clips.length) c.transition = { type: 'dip_black', duration: 0.6 }; t.clips.push(c); }
    return `Added a ${title.trim() ? `"${title}" ` : ''}card at the ${i.position} as ${c.id}`;
  }),
  update_brand_card: op('text', 'Change a brand or title card, including how many seconds it stays on screen.', z.object({ clipId: z.string(), duration: z.number().min(1).max(12).optional(), title: z.string().max(80).optional(), tagline: z.string().max(140).optional(), style: z.enum(CARD_STYLES).optional(), background: z.string().optional(), color: z.string().optional(), accent: z.string().optional(), font: z.enum(FONTS).optional(), logoAssetId: z.string().nullable().optional() }), (t, { clipId, duration, ...p }) => {
    const c = find(t.clips, clipId, 'clip'); if (!c.card) return fail('That clip is not a card.');
    if (duration) c.end = duration;
    Object.assign(c.card, defined(p)); c.label = c.card.title; return c.card.title.trim() ? `Updated the "${c.card.title}" card` : 'Updated the closing card';
  }),
  add_overlay: op('text', 'Place an image, logo or picture-in-picture video on a layer above the footage. x and y are its centre; width is a fraction of the frame width. height crops it to a box; leave it out to keep the shape. Higher tracks are on top. volume is 0 unless given. blend "screen" or "add" suits light leaks and particles on black. cutout removes the background behind the main subject.', patch(zOverlayIn).extend({ assetId: z.string(), start: sec('Timeline start'), duration: z.number().min(0.1) }), (t, i, ctx) => {
    const a = asset(ctx, i.assetId, 'image', 'video');
    const x = zOverlay.parse({ id: uid('ovl'), kind: a.kind, track: freeTrack(t.overlays, i.start, i.duration), ...defined(i) }); t.overlays.push(x); return `Placed "${a.name}" on top as ${x.id}`;
  }),
  update_overlay: op('text', 'Move, resize, retime, animate or change the track, speed, sound, blend mode, cut-out or visibility of a layer.', patch(zOverlayIn.omit({ assetId: true })).extend({ id: z.string() }), (t, { id, ...p }) => { Object.assign(open(t.overlays, id, 'layer', p), defined(p)); return 'Updated overlay'; }),
  remove_overlay: op('text', 'Remove an overlay.', z.object({ id: z.string() }), (t, i) => { open(t.overlays, i.id, 'layer'); t.overlays = t.overlays.filter((x) => x.id !== i.id); return 'Removed overlay'; }),
  set_subtitles: op('text', 'Turn subtitles on or off and set their look. Turning them on builds them from the speech transcript.', z.object({ enabled: z.boolean().optional(), style: z.enum(SUBTITLE_STYLES).optional(), font: z.enum(FONTS).optional(), size: z.number().min(0.01).max(0.2).optional(), color: z.string().optional(), accent: z.string().optional(), y: unit('Vertical position').optional(), uppercase: z.boolean().optional() }), (t, i, ctx) => {
    Object.assign(t.subtitles, defined(i));
    if (i.enabled) {
      if (!t.subtitles.cues.length && !buildCues(t, ctx)) fail('No speech has been transcribed in this footage, so there is nothing to subtitle. Transcribe the footage first, or it has no speech.');
      const shown = placeCues(t).length;
      return shown ? `Subtitles on, ${shown} lines in this edit` : 'Subtitles on, but no lines show: the shots with speech are muted or were cut. Raise the clip volume with set_clip_audio or bring those shots back';
    }
    return i.enabled === false ? 'Subtitles off' : 'Updated the subtitle look';
  }),
  rebuild_subtitles: op('text', 'Build the subtitle lines again from the transcript. Discards manual corrections.', z.object({}), (t, _i, ctx) => { const n = buildCues(t, ctx); if (!n) fail('No transcribed speech was found.'); t.subtitles.enabled = true; return `Built ${n} subtitle lines`; }),
  update_cue: op('text', 'Correct the wording or timing of one subtitle line. start and end are in the time base of the line itself.', z.object({ id: z.string(), text: z.string().max(300).optional(), start: sec('Start').optional(), end: sec('End').optional() }), (t, { id, ...p }) => {
    const c = find(t.subtitles.cues, id, 'subtitle line');
    if (p.text !== undefined && p.text !== c.text) {
      const w = p.text.trim().split(/\s+/);
      c.words = c.words.length === w.length ? c.words.map((x, k) => ({ ...x, t: w[k] })) : [];
    }
    if ((p.end ?? c.end) - (p.start ?? c.start) < 0.1) fail('A subtitle must end after it starts.');
    Object.assign(c, defined(p)); return `Updated subtitle "${c.text}"`;
  }),
  add_cue: op('text', 'Add a subtitle line at a timeline time.', z.object({ start: sec('Timeline start'), end: sec('Timeline end'), text: z.string().min(1).max(300) }), (t, i) => {
    if (i.end - i.start < 0.1) fail('A subtitle must end after it starts.');
    t.subtitles.cues.push(zCue.parse({ id: uid('cue'), assetId: null, ...i })); t.subtitles.enabled = true; return `Added subtitle "${i.text}"`;
  }),
  remove_cue: op('text', 'Remove a subtitle line.', z.object({ id: z.string() }), (t, i) => { find(t.subtitles.cues, i.id, 'subtitle line'); t.subtitles.cues = t.subtitles.cues.filter((c) => c.id !== i.id); return 'Removed subtitle line'; }),
} satisfies Record<string, Op<any>>;

export type OpName = keyof typeof OPS;
export type OpCall = { [K in OpName]: { op: K; input: z.input<(typeof OPS)[K]['schema']> } }[OpName];

/** Validate and apply one operation. Returns a new timeline; the input is never changed. */
export function applyOp(t: Timeline, name: string, input: unknown, ctx: OpContext): { timeline: Timeline; message: string } {
  const def = (OPS as Record<string, Op<any>>)[name];
  t = zTimeline.parse(t);
  if (!def) throw new OpError(`Unknown operation "${name}".`);
  const parsed = def.schema.safeParse(input);
  if (!parsed.success) throw new OpError(`Invalid ${name}: ${parsed.error.issues.map((i: z.core.$ZodIssue) => `${i.path.join('.') || 'input'} ${i.message}`).join('; ')}`);
  const next = structuredClone(t);
  let message: string;
  try { message = def.apply(next, parsed.data, ctx); } catch (e) { throw e instanceof OpError ? e : new OpError((e as Error).message); }
  tidy(next, ctx);
  const checked = zTimeline.safeParse(next);
  if (!checked.success) throw new OpError(`That change is out of range: ${checked.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
  return { timeline: checked.data, message };
}
export { zClip };

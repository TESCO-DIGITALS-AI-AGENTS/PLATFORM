import type { Asset, Scene } from './assets';
import { clipDuration, layout, placedBeats, stretch } from './layout';
import { findRepeats } from './prepared';
import type { EditStyle } from './styles';
import { type Clip, type Timeline, makeClip } from './timeline';

export interface Candidate { asset: Asset; start: number; end: number; score: number; scene: Scene | null }

const UNUSABLE = new Set(['black', 'too_short']);
const WEAK = new Set(['dark', 'overexposed', 'blurry', 'shaky']);

/** Pick the strongest windows of footage. `want` is output seconds; `pace` the average shot length. */
export function selectFootage(assets: Asset[], want: number, pace: number): Candidate[] {
  const pool: Candidate[] = [], again = new Set(findRepeats(assets).map((r) => `${r.assetId}/${r.scene}`));
  for (const asset of assets) {
    if (asset.kind === 'image') { pool.push({ asset, start: 0, end: pace, score: 0.55, scene: null }); continue; }
    if (asset.kind !== 'video') continue;
    const scenes = asset.analysis?.scenes.length ? asset.analysis.scenes : null;
    if (!scenes) { pool.push({ asset, start: 0, end: asset.duration, score: 0.4, scene: null }); continue; }
    const samples = asset.analysis!.samples;
    for (const scene of scenes) {
      if (scene.flags.some((f) => UNUSABLE.has(f)) || scene.unwanted || again.has(`${asset.id}/${scene.index}`)) continue;
      const len = scene.end - scene.start;
      const penalty = scene.flags.filter((f) => WEAK.has(f)).length * 0.25;
      const parts = Math.max(1, Math.floor(len / Math.max(0.6, pace)));
      const size = Math.min(len, Math.max(pace, 0.6));
      const gap = parts > 1 ? (len - size) / (parts - 1) : 0;
      for (let i = 0; i < parts; i++) {
        const a = scene.start + gap * i, b = a + size;
        const inside = samples.filter((x) => x.t >= a && x.t < b);
        const local = inside.length ? inside.reduce((n, x) => n + x.score, 0) / inside.length : scene.score;
        // Repeats from the same scene are worth a little less, so edits stay varied.
        pool.push({ asset, start: a, end: b, score: local * 0.6 + scene.score * 0.4 + (scene.highlight ? 0.12 : 0) - penalty - i * 0.02, scene });
      }
    }
  }
  if (!pool.length) {
    for (const asset of assets) if (asset.kind === 'video') pool.push({ asset, start: 0, end: Math.min(asset.duration, want), score: 0.1, scene: null });
  }
  const ranked = [...pool].sort((a, b) => b.score - a.score);
  const picked: Candidate[] = [];
  let total = 0;
  for (const c of ranked) {
    if (total >= want) break;
    if (picked.length && c.score < 0.05) break;
    picked.push(c); total += c.end - c.start;
  }
  const order = new Map(assets.map((a, i) => [a.id, i]));
  return picked.sort((a, b) => order.get(a.asset.id)! - order.get(b.asset.id)! || a.start - b.start);
}

/** Replace the footage on the timeline with an automatically chosen, styled sequence. Cards are kept. */
export function buildSequence(t: Timeline, assets: Asset[], seconds: number, style: EditStyle): void {
  const cards = t.clips.filter((c) => c.kind === 'card');
  const cardTime = cards.reduce((n, c) => n + clipDuration(c), 0);
  const cuts = seconds / style.pace;
  const overlap = (cuts / style.transitionEvery) * style.transitionDuration;
  const want = Math.max(1, seconds - cardTime + overlap);
  let picks = selectFootage(assets, want, style.pace);
  if (style.hookFirst && picks.length > 2) {
    const best = picks.reduce((a, b) => (b.score > a.score ? b : a));
    picks = [best, ...picks.filter((p) => p !== best)];
  }
  const clips = picks.map((p) => makeClip({
    kind: p.asset.kind === 'image' ? 'image' : 'video', assetId: p.asset.id, start: p.start, end: p.end,
    focusX: p.scene?.focusX ?? 0.5, focusY: p.scene?.focusY ?? 0.5, label: p.asset.name,
  }));
  const isIntro = (c: Clip) => t.clips.indexOf(c) === 0 && t.clips.length > 1;
  t.clips = [...cards.filter(isIntro), ...clips, ...cards.filter((c) => !isIntro(c))];
  styleClips(t, style);
  fitDuration(t, seconds, assets);
}

export function styleClips(t: Timeline, style: EditStyle, only?: Set<string>): void {
  const footage = t.clips.filter((c) => c.kind !== 'card');
  let n = 0;
  footage.forEach((c, i) => {
    if (only && !only.has(c.id)) return;
    c.grade = { ...c.grade, preset: style.grade, intensity: style.gradeIntensity, vignette: style.vignette, grain: style.grain, brightness: 0, contrast: 0, saturation: 0, temperature: 0 };
    c.motion = { type: style.motions[i % style.motions.length], amount: style.motionAmount };
    c.volume = c.volume === 0 ? 0 : style.footageVolume;
    if (style.slowMo && c.kind === 'video' && i % style.slowMo.every === style.slowMo.every - 1) { c.speed = style.slowMo.speed; c.ramp = style.slowMo.ramp; } else { c.speed = 1; c.ramp = 'none'; }
    const use = i > 0 && i % style.transitionEvery === 0;
    c.transition = use ? { type: style.transitions[n++ % style.transitions.length], duration: style.transitionDuration } : { type: 'cut', duration: 0 };
  });
  for (const c of t.clips) if (c.kind === 'card' && t.clips.indexOf(c) > 0) c.transition = { type: 'dip_black', duration: 0.5 };
}

/** Trim (or extend, where footage allows) footage so the edit lasts `seconds`. */
export function fitDuration(t: Timeline, seconds: number, assets: Asset[], held: ReadonlySet<string> = new Set()): void {
  const byId = new Map(assets.map((a) => [a.id, a]));
  for (let pass = 0; pass < 12; pass++) {
    const diff = layout(t).duration - seconds;
    if (Math.abs(diff) < 0.5 / t.fps) return;
    const flex = t.clips.filter((c) => c.kind !== 'card' && !held.has(c.id));
    if (!flex.length) return;
    // Spreading a few frames over many shots only bounces on frame rounding: take them from the longest shot.
    if (Math.abs(diff) < 0.5 && (diff > 0 || pass > 2)) {
      const c = flex.reduce((a, b) => (clipDuration(b) > clipDuration(a) ? b : a));
      const max = c.kind === 'image' ? Infinity : byId.get(c.assetId!)?.duration ?? c.end;
      if (clipDuration(c) > diff + 0.3 && c.end - diff / stretch(c) <= max) { c.end -= diff / stretch(c); continue; }
    }
    if (diff > 0) {
      const total = flex.reduce((n, c) => n + clipDuration(c), 0);
      const keep = Math.max(0, total - diff) / total;
      // Dropping the shortest shot reads better than shaving every shot to nothing.
      if (flex.length > 1 && (total - diff) / flex.length < 0.5) {
        const worst = flex.reduce((a, b) => (clipDuration(b) < clipDuration(a) ? b : a));
        t.clips = t.clips.filter((c) => c !== worst); continue;
      }
      for (const c of flex) c.end = c.start + (c.end - c.start) * keep;
    } else {
      let need = -diff;
      const room = flex.map((c) => {
        if (c.kind === 'image') return Infinity;
        const max = byId.get(c.assetId!)?.duration ?? c.end;
        // Stay inside the shot: running past its end would show a stray cut or footage that was rejected.
        const scene = byId.get(c.assetId!)?.analysis?.scenes.find((x) => c.start >= x.start - 0.01 && c.start < x.end - 0.01);
        const limit = scene && c.end <= scene.end + 0.01 ? scene.end : max;
        const next = t.clips.filter((o) => o !== c && o.assetId === c.assetId && o.start >= c.end - 0.01).reduce((m, o) => Math.min(m, o.start), limit);
        return Math.max(0, next - c.end) * stretch(c);
      });
      const open = room.filter((r) => r > 0.01).length;
      if (!open) return;
      const share = need / open;
      flex.forEach((c, i) => { const add = Math.min(room[i], share); if (add > 0) { c.end += add / stretch(c); need -= add; } });
    }
  }
}

/** Move every cut onto a beat of the music by trimming or extending the shot before it. Returns cuts moved. */
export function syncToBeats(t: Timeline, assets: Asset[], audioId?: string, every = 1, held: ReadonlySet<string> = new Set()): number {
  const music = audioId ? t.audio.find((a) => a.id === audioId) : t.audio.find((a) => a.kind === 'music');
  if (!music) throw new Error('There is no music on the timeline to sync to. Add music first.');
  const asset = assets.find((a) => a.id === music.assetId);
  const raw = asset?.analysis?.beats ?? [];
  if (raw.length < 4) throw new Error(`No clear beat was detected in "${asset?.name ?? 'the music'}".`);
  const beats = placedBeats(music, raw, asset!.duration, layout(t).duration + 30).filter((_, i) => i % every === 0);
  let moved = 0;
  for (let i = 0; i < t.clips.length - 1; i++) {
    const c = t.clips[i];
    if (c.kind === 'card' || held.has(c.id)) continue;
    const lay = layout(t);
    const start = lay.clips[i].from / t.fps, half = lay.clips[i + 1].overlap / t.fps / 2;
    const cut = start + lay.clips[i].frames / t.fps - half;
    const k = stretch(c);
    const source = assets.find((a) => a.id === c.assetId), scene = source?.analysis?.scenes.find((x) => c.start >= x.start - 0.01 && c.start < x.end - 0.01);
    // A shot may be lengthened to reach a beat, but not so far that it runs into the next scene.
    const max = c.kind === 'image' ? c.end + 5 : scene && c.end <= scene.end + 0.01 ? scene.end : source?.duration ?? c.end;
    const ok = beats.filter((b) => {
      const len = (b + half - start) / k;
      return b + half - start >= Math.max(0.35, half * 4) && c.start + len <= max + 1e-6;
    });
    if (!ok.length) continue;
    const beat = ok.reduce((a, b) => (Math.abs(b - cut) < Math.abs(a - cut) ? b : a));
    if (Math.abs(beat - cut) > 0.5 / t.fps) { c.end = c.start + (beat + half - start) / k; moved++; }
  }
  return moved;
}

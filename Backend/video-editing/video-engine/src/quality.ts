import type { Asset, QualityCheck, Timeline } from '@ave/shared';
import { type Finding, hasKeys, layout, reviewLayout } from '@ave/shared';
import { probe } from './probe';
import { ffmpeg } from './run';

export interface Expected { timeline: Timeline; width: number; height: number; fps: number; duration: number; hasSound: boolean; audioOnly?: boolean; assets?: Asset[]; logoId?: string | null }

/** Quality Check Agent: watches the finished file and compares it with what was asked for. */
export async function checkQuality(file: string, e: Expected, signal?: AbortSignal): Promise<{ passed: boolean; checks: QualityCheck[] }> {
  const checks: QualityCheck[] = [];
  const add = (name: string, status: QualityCheck['status'], detail: string) => checks.push({ name, status, detail });
  if (e.audioOnly) return checkSound(file, e, signal);
  const p = await probe(file, true);
  add('Resolution', p.width === e.width && p.height === e.height ? 'pass' : 'fail', `${p.width}×${p.height}, expected ${e.width}×${e.height}`);
  const shape = p.width / p.height, asked = e.timeline.width / e.timeline.height, bent = Math.abs(shape / asked - 1), named = ([[9 / 16, '9:16'], [16 / 9, '16:9'], [1, '1:1'], [4 / 5, '4:5'], [21 / 9, '21:9']] as [number, string][]).find(([r]) => Math.abs(r / shape - 1) < 0.01)?.[1] ?? `${shape.toFixed(2)} to 1`;
  add('Aspect ratio', bent < 0.01 ? 'pass' : 'warn', bent < 0.01 ? named : `${named}, while the project is ${e.timeline.width}×${e.timeline.height}. Bars or cropping were needed`);
  add('Frame rate', Math.abs(p.fps - e.fps) < 0.05 ? 'pass' : 'fail', `${p.fps.toFixed(2)} fps, expected ${e.fps}`);
  const off = Math.abs(p.duration - e.duration);
  add('Duration', off < 0.15 ? 'pass' : off < 0.5 ? 'warn' : 'fail', `${p.duration.toFixed(2)}s, expected ${e.duration.toFixed(2)}s`);
  const want = Math.round(e.duration * e.fps), missing = want - (p.frames ?? 0);
  add('Missing frames', Math.abs(missing) <= 1 ? 'pass' : Math.abs(missing) <= 3 ? 'warn' : 'fail', `${p.frames} frames, expected ${want}`);

  const log = await ffmpeg(['-xerror', '-i', file, '-filter_complex', `[0:v]split[v1][v2];[v1]blackdetect=d=0.4:pix_th=0.06,freezedetect=n=-60dB:d=2[v];[v2]fps=4,scale=160:-2,signalstats,metadata=print[s]${p.hasAudio ? ';[0:a]silencedetect=noise=-55dB:d=2,ebur128=framelog=quiet:peak=true[a]' : ''}`, '-map', '[v]', '-map', '[s]', ...(p.hasAudio ? ['-map', '[a]'] : []), '-f', 'null', '-'], { signal, label: 'quality check' })
    .catch((x) => { if (x.name === 'CancelledError') throw x; return null; });
  if (log === null) { add('Playback', 'fail', 'The file could not be decoded from start to end.'); return { passed: false, checks }; }
  add('Playback', 'pass', 'Every frame decodes cleanly');

  // Cards and fades are meant to be dark or still.
  const lay = layout(e.timeline), calm: [number, number][] = lay.clips.filter((c) => c.clip.kind !== 'video' || c.clip.background.mode === 'color' || c.clip.mask.enabled || c.clip.opacity < 0.2 || c.clip.scale < 0.3 || hasKeys(c.clip.keys)).map((c) => [c.from / e.timeline.fps - 0.6, (c.from + c.frames) / e.timeline.fps + 0.6]);
  for (const c of lay.clips) if (c.clip.transition.type === 'dip_black') calm.push([c.from / e.timeline.fps - 0.3, (c.from + c.overlap) / e.timeline.fps + 0.3]);
  calm.push([-1, e.timeline.fadeIn + 0.3], [e.duration - e.timeline.fadeOut - 0.3, e.duration + 1]);
  const surprise = (a: number, b: number) => b - a - calm.reduce((n, [s, t]) => n + Math.max(0, Math.min(b, t) - Math.max(a, s)), 0) > 0.35;
  const black = [...log.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map((m) => [+m[1], +m[2]]).filter(([a, b]) => surprise(a, b));
  add('Black frames', black.length ? 'warn' : 'pass', black.length ? `Unexpected black at ${black.map(([a, b]) => `${a.toFixed(1)}–${b.toFixed(1)}s`).join(', ')}` : 'None');
  const fs = [...log.matchAll(/freeze_start: ([\d.]+)/g)].map((m) => +m[1]), fe = [...log.matchAll(/freeze_end: ([\d.]+)/g)].map((m) => +m[1]);
  const frozen = fs.map((s, i) => [s, fe[i] ?? e.duration]).filter(([a, b]) => surprise(a, b));
  add('Frozen picture', frozen.length ? 'warn' : 'pass', frozen.length ? `Picture does not change at ${frozen.map(([a, b]) => `${a.toFixed(1)}–${b.toFixed(1)}s`).join(', ')}` : 'None');

  const T = e.timeline, cutOff = e.duration < lay.duration - 0.1, at = (s: number) => `${s.toFixed(1)}s`;
  // A transition longer than half of a shot it joins leaves nothing of that shot to see.
  const long = lay.clips.flatMap((c, i) => (c.overlap && (c.overlap > c.frames * 0.5 || c.overlap > lay.clips[i - 1].frames * 0.5) ? [c.from / T.fps] : [])).filter((s) => s < e.duration), joins = lay.clips.slice(1).map((c) => c.from / T.fps).filter((s) => s < e.duration), gaps = joins.filter((s) => black.some(([a, b]) => s > a - 0.2 && s < b + 0.2));
  add('Transitions', long.length || gaps.length ? 'warn' : 'pass', gaps.length ? `Black between shots at ${gaps.map(at).join(', ')}` : long.length ? `The transition at ${long.map(at).join(', ')} covers most of a short shot` : `${joins.length} ${joins.length === 1 ? 'change' : 'changes'} between shots, all clean`);
  const stats = [...log.matchAll(/pts_time:([\d.]+)[\s\S]*?signalstats\.YAVG=([\d.]+)[\s\S]*?signalstats\.UAVG=([\d.]+)[\s\S]*?signalstats\.VAVG=([\d.]+)/g)].map((m) => m.slice(1).map(Number));
  colour(T, lay, stats, e.duration, add);
  const found = reviewLayout(T, e.assets ?? [], e.logoId ?? null).filter((f) => f.at < e.duration), list = (k: Finding['kind'][]) => found.filter((f) => k.includes(f.kind)), say = (l: Finding[]) => `${l.slice(0, 3).map((f) => `${at(f.at)}: ${f.text}`).join('. ')}${l.length > 3 ? `. And ${l.length - 3} more` : ''}`;
  if (T.texts.some((x) => !x.hidden) || T.subtitles.enabled) { const l = list(['edge', 'overlap', 'short']); add('Text and captions', l.length ? 'warn' : 'pass', l.length ? say(l) : 'Inside the safe area, readable and not overlapping'); }
  if (T.overlays.some((o) => !o.hidden && (o.assetId === e.logoId || e.assets?.find((a) => a.id === o.assetId)?.role === 'logo'))) { const l = list(['logo']); add('Logo', l.length ? 'warn' : 'pass', l.length ? say(l) : 'Original shape and colours, fully in the picture'); }
  const tail = stats.filter(([s]) => s > e.duration - 0.6), dark = !cutOff && !T.fadeOut && tail.length > 0 && tail.every(([, y]) => y < 18) && black.length > 0, l = cutOff ? [] : list(['end']);
  add('Ending', dark || l.length ? 'warn' : 'pass', dark ? 'The video ends on black' : l.length ? say(l) : cutOff ? `Stops at ${at(e.duration)}, as chosen` : T.fadeOut ? 'Fades out' : 'Ends on a full shot');
  if (p.hasAudio) {
    const s = p.streams, start = Math.abs(s.audioStart - s.videoStart), end = s.audioLength && s.videoLength ? Math.abs(s.audioStart + s.audioLength - s.videoStart - s.videoLength) : 0;
    add('Sound in sync', start > 0.08 ? 'fail' : start > 0.045 || end > 0.25 ? 'warn' : 'pass', start > 0.045 ? `Sound starts ${Math.round(start * 1000)} ms ${s.audioStart > s.videoStart ? 'after' : 'before'} the picture` : end > 0.25 ? `Sound and picture end ${end.toFixed(2)}s apart` : 'Picture and sound start and end together');
  }
  if (!p.hasAudio) add('Audio', e.hasSound ? 'fail' : 'pass', e.hasSound ? 'The video has no sound track' : 'Silent by design');
  else {
    const I = Number(/Integrated loudness:\s+I:\s+(-?[\d.]+)/.exec(log)?.[1] ?? -70), peak = Number(/Peak:\s+(-?[\d.]+)/.exec(log)?.[1] ?? -70);
    if (!e.hasSound) add('Audio', 'pass', 'Silent by design');
    else if (I <= -60) {
      // Footage recorded in silence is fine to export; missing music or voice is not.
      const added = e.timeline.audio.some((a) => a.volume > 0) && e.timeline.masterVolume > 0;
      add('Audio', added ? 'fail' : 'warn', 'The sound track is silent');
    }
    else {
      add('Loudness', I < -30 ? 'warn' : 'pass', `${I.toFixed(1)} LUFS${I < -30 ? ', which is quiet' : ''}`);
      add('Clipping', peak > 0 ? 'warn' : 'pass', `Peak ${peak.toFixed(1)} dBFS`);
    }
  }
  return { passed: checks.every((c) => c.status !== 'fail'), checks };
}
/** Point out a shot whose brightness or tint is far from the rest, unless its own colour settings ask for that. */
function colour(t: Timeline, lay: ReturnType<typeof layout>, stats: number[][], end: number, add: (n: string, s: QualityCheck['status'], d: string) => void) {
  const shots = lay.clips.flatMap((c) => { const a = (c.from + c.overlap) / t.fps + 0.1, b = Math.min(end, (c.from + c.frames) / t.fps) - 0.1, l = stats.filter(([s]) => s >= a && s <= b); if (c.clip.kind === 'card' || !l.length) return []; const mean = (k: number) => l.reduce((n, x) => n + x[k], 0) / l.length; return [{ at: c.from / t.fps, look: `${c.clip.grade.preset}/${c.clip.grade.intensity}`, y: mean(1), u: mean(2), v: mean(3) }]; });
  if (shots.length < 3) return; const mid = (k: 'y' | 'u' | 'v') => { const s = shots.map((x) => x[k]).sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; }, y = mid('y'), u = mid('u'), v = mid('v');
  const looks = new Set(shots.map((s) => s.look)), odd = shots.filter((s) => Math.abs(s.y - y) > 75 || Math.hypot(s.u - u, s.v - v) > 34);
  add('Colour between shots', odd.length && odd.length <= shots.length / 3 ? 'warn' : 'pass', odd.length && odd.length <= shots.length / 3 ? `Much ${odd[0].y < y - 75 ? 'darker' : odd[0].y > y + 75 ? 'brighter' : 'different in tint'} than the rest at ${odd.slice(0, 4).map((s) => `${s.at.toFixed(1)}s`).join(', ')}` : looks.size === 1 ? 'One look for the whole video, brightness and tint match' : 'Brightness and tint match');
}
async function checkSound(file: string, e: Expected, signal?: AbortSignal): Promise<{ passed: boolean; checks: QualityCheck[] }> {
  const p = await probe(file), off = Math.abs(p.duration - e.duration), log = await ffmpeg(['-xerror', '-i', file, '-af', 'ebur128=framelog=quiet:peak=true', '-f', 'null', '-'], { signal, label: 'quality check' }).catch((x) => { if (x.name === 'CancelledError') throw x; return null; });
  const I = Number(/Integrated loudness:\s+I:\s+(-?[\d.]+)/.exec(log ?? '')?.[1] ?? -70), peak = Number(/Peak:\s+(-?[\d.]+)/.exec(log ?? '')?.[1] ?? -70);
  const checks: QualityCheck[] = [{ name: 'Playback', status: log === null ? 'fail' : 'pass', detail: log === null ? 'The file could not be decoded from start to end.' : 'The whole file decodes cleanly' },
    { name: 'Duration', status: off < 0.15 ? 'pass' : off < 0.5 ? 'warn' : 'fail', detail: `${p.duration.toFixed(2)}s, expected ${e.duration.toFixed(2)}s` }, { name: 'Loudness', status: I <= -60 ? 'fail' : I < -30 ? 'warn' : 'pass', detail: `${I.toFixed(1)} LUFS` }, { name: 'Clipping', status: peak > 0 ? 'warn' : 'pass', detail: `Peak ${peak.toFixed(1)} dBFS` }];
  return { passed: checks.every((c) => c.status !== 'fail'), checks };
}

import type { QualityCheck, Timeline } from '@ave/shared';
import { hasKeys, layout } from '@ave/shared';
import { probe } from './probe';
import { ffmpeg } from './run';

export interface Expected { timeline: Timeline; width: number; height: number; fps: number; duration: number; hasSound: boolean; audioOnly?: boolean }

/** Quality Check Agent: watches the finished file and compares it with what was asked for. */
export async function checkQuality(file: string, e: Expected, signal?: AbortSignal): Promise<{ passed: boolean; checks: QualityCheck[] }> {
  const checks: QualityCheck[] = [];
  const add = (name: string, status: QualityCheck['status'], detail: string) => checks.push({ name, status, detail });
  if (e.audioOnly) return checkSound(file, e, signal);
  const p = await probe(file, true);
  add('Resolution', p.width === e.width && p.height === e.height ? 'pass' : 'fail', `${p.width}×${p.height}, expected ${e.width}×${e.height}`);
  add('Frame rate', Math.abs(p.fps - e.fps) < 0.05 ? 'pass' : 'fail', `${p.fps.toFixed(2)} fps, expected ${e.fps}`);
  const off = Math.abs(p.duration - e.duration);
  add('Duration', off < 0.15 ? 'pass' : off < 0.5 ? 'warn' : 'fail', `${p.duration.toFixed(2)}s, expected ${e.duration.toFixed(2)}s`);
  const want = Math.round(e.duration * e.fps), missing = want - (p.frames ?? 0);
  add('Missing frames', Math.abs(missing) <= 1 ? 'pass' : Math.abs(missing) <= 3 ? 'warn' : 'fail', `${p.frames} frames, expected ${want}`);

  const log = await ffmpeg(['-xerror', '-i', file, '-filter_complex', `[0:v]blackdetect=d=0.4:pix_th=0.06,freezedetect=n=-60dB:d=2[v]${p.hasAudio ? ';[0:a]silencedetect=noise=-55dB:d=2,ebur128=framelog=quiet:peak=true[a]' : ''}`, '-map', '[v]', ...(p.hasAudio ? ['-map', '[a]'] : []), '-f', 'null', '-'], { signal, label: 'quality check' })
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
async function checkSound(file: string, e: Expected, signal?: AbortSignal): Promise<{ passed: boolean; checks: QualityCheck[] }> {
  const p = await probe(file), off = Math.abs(p.duration - e.duration), log = await ffmpeg(['-xerror', '-i', file, '-af', 'ebur128=framelog=quiet:peak=true', '-f', 'null', '-'], { signal, label: 'quality check' }).catch((x) => { if (x.name === 'CancelledError') throw x; return null; });
  const I = Number(/Integrated loudness:\s+I:\s+(-?[\d.]+)/.exec(log ?? '')?.[1] ?? -70), peak = Number(/Peak:\s+(-?[\d.]+)/.exec(log ?? '')?.[1] ?? -70);
  const checks: QualityCheck[] = [{ name: 'Playback', status: log === null ? 'fail' : 'pass', detail: log === null ? 'The file could not be decoded from start to end.' : 'The whole file decodes cleanly' },
    { name: 'Duration', status: off < 0.15 ? 'pass' : off < 0.5 ? 'warn' : 'fail', detail: `${p.duration.toFixed(2)}s, expected ${e.duration.toFixed(2)}s` }, { name: 'Loudness', status: I <= -60 ? 'fail' : I < -30 ? 'warn' : 'pass', detail: `${I.toFixed(1)} LUFS` }, { name: 'Clipping', status: peak > 0 ? 'warn' : 'pass', detail: `Peak ${peak.toFixed(1)} dBFS` }];
  return { passed: checks.every((c) => c.status !== 'fail'), checks };
}

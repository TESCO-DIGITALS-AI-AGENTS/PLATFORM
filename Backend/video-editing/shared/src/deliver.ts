import type { Asset } from './assets';
import { layout, placeCues } from './layout';
import type { Clip, Timeline } from './timeline';

/** One line of a timecoded plan or cut list. */
export interface TableRow { start: number; end: number; source: string; visual: string; text: string; audio: string }
const pad = (n: number, w = 2) => String(Math.floor(n)).padStart(w, '0');
export const stamp = (s: number) => { const d = Math.round(s * 10) / 10; return `${Math.floor(d / 60)}:${(d % 60).toFixed(1).padStart(4, '0')}`; };
/** Hours, minutes, seconds and frames, as editing programs write them. */
export function smpte(s: number, fps: number) { const r = Math.round(fps), f = Math.max(0, Math.round(s * r)); return `${pad(f / r / 3600)}:${pad((f / r / 60) % 60)}:${pad((f / r) % 60)}:${pad(f % r)}`; }
const nice = (s: string) => s.replace(/_/g, ' ');

/** What a clip does, in words an editor can repeat in another program. */
export function describeClip(c: Clip): string {
  const out: string[] = [], g = c.grade;
  if (c.kind === 'card') out.push(`${nice(c.card?.style ?? 'title')} card${c.card?.title ? ` "${c.card.title}"` : ''}${c.card?.tagline ? `, "${c.card.tagline}"` : ''}`);
  if (c.kind === 'video' && (c.speed !== 1 || c.ramp !== 'none')) out.push(`speed ${Math.round(c.speed * 100)}%${c.ramp !== 'none' ? ` with a ${nice(c.ramp)} ramp` : ''}`);
  if (c.reverse) out.push('played backwards');
  if (c.motion.type !== 'none') out.push(`${nice(c.motion.type)} (${Math.round(c.motion.amount * 100)}%)`);
  if (c.scale !== 1) out.push(`scale ${Math.round(c.scale * 100)}%`);
  if (g.preset !== 'none') out.push(`${nice(g.preset)} colour at ${Math.round(g.intensity * 100)}%`);
  for (const k of ['brightness', 'contrast', 'saturation', 'temperature'] as const) if (Math.abs(g[k]) > 0.01) out.push(`${k} ${g[k] > 0 ? '+' : ''}${Math.round(g[k] * 100)}`);
  if (c.stabilize) out.push('steadied'); if (c.shake.amount) out.push('camera shake'); if (c.motionBlur) out.push('motion blur');
  if (c.blur.amount) out.push(c.blur.where === 'all' ? 'blurred' : `blur ${c.blur.where} a shape${c.keys.areaX ? ' that follows the subject' : ''}`);
  if (c.mask.enabled) out.push(`${c.mask.shape} mask`); if (c.chroma.enabled) out.push('green screen removed'); if (c.background.mode !== 'keep') out.push(`background replaced (${c.background.mode})`);
  const keys = Object.keys(c.keys).filter((k) => !k.startsWith('area') && k !== 'volume'); if (keys.length) out.push(`changes over time: ${keys.map((k) => ({ x: 'position across', y: 'position down', scale: 'size' })[k] ?? k).join(' and ')}`);
  return out.join(', ');
}
/** The edit as a table: time, source, picture, text and sound. */
export function timelineTable(t: Timeline, assets: Asset[]): TableRow[] {
  const lay = layout(t), byId = new Map(assets.map((a) => [a.id, a])), cues = t.subtitles.enabled ? placeCues(t, lay) : [];
  return lay.clips.map((p) => {
    const c = p.clip, start = p.from / t.fps, end = (p.from + p.frames) / t.fps, during = (x: { start: number; duration: number }) => x.start < end - 0.05 && x.start + x.duration > start + 0.05, begins = (x: { start: number }) => x.start >= start - 0.01 && x.start < end - 0.01;
    const into = p.index && c.transition.type !== 'cut' ? `${nice(c.transition.type)} in (${c.transition.duration.toFixed(1)}s)` : p.index ? 'cut' : t.fadeIn ? 'fade in' : '';
    const layers = t.overlays.filter((o) => !o.hidden && during(o)).map((o) => `${byId.get(o.assetId)?.name ?? 'layer'} on top`), fx = (t.effects ?? []).filter((e) => !e.hidden && during(e)).map((e) => nice(e.type));
    const lines = cues.filter((q) => (q.start + q.end) / 2 >= start && (q.start + q.end) / 2 < end).map((q) => q.text).join(' ');
    return { start, end, source: c.kind === 'card' ? 'Card' : `${byId.get(c.assetId ?? '')?.name ?? c.label}${c.kind === 'video' ? ` ${stamp(c.start)} to ${stamp(c.end)}` : ''}`,
      visual: [into, describeClip(c), ...layers, ...fx].filter(Boolean).join('; '), text: [...t.texts.filter((x) => !x.hidden && during(x)).map((x) => `"${x.text}"`), lines && `Captions: ${lines}`].filter(Boolean).join('; '),
      audio: [c.kind === 'video' ? (c.volume > 0 ? `original sound ${Math.round(c.volume * 100)}%` : '') : '', ...t.audio.filter((a) => (p.index === 0 && a.kind === 'music' ? during(a) : begins(a))).map((a) => `${a.kind === 'sfx' ? 'effect' : a.kind} "${(a.label || 'sound').replace(/^Auto: /, '')}" ${Math.round(a.volume * 100)}%`)].filter(Boolean).join('; ') };
  });
}
const cell = (s: string) => `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
export function cutListCsv(t: Timeline, assets: Asset[]): string {
  const rows = timelineTable(t, assets), lay = layout(t);
  return `\ufeff${[['Shot', 'Timeline in', 'Timeline out', 'Source', 'Source in', 'Source out', 'Picture', 'Text', 'Sound'], ...rows.map((r, i) => { const c = lay.clips[i].clip, v = c.kind === 'video'; return [String(i + 1), smpte(r.start, t.fps), smpte(r.end, t.fps), c.kind === 'card' ? 'Card' : assets.find((a) => a.id === c.assetId)?.name ?? c.label, v ? smpte(c.start, t.fps) : '', v ? smpte(c.end, t.fps) : '', r.visual, r.text, r.audio]; })].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}
/** A CMX 3600 edit decision list, which Premiere Pro, DaVinci Resolve and Avid can open. Cuts and dissolves carry over; other effects are listed as notes. */
export function edl(t: Timeline, assets: Asset[], title: string): string {
  const lay = layout(t), out = [`TITLE: ${title.replace(/[^\x20-\x7e]/g, ' ').slice(0, 70) || 'EDIT'}`, 'FCM: NON-DROP FRAME', '']; let n = 0;
  for (const p of lay.clips) {
    const c = p.clip, start = p.from / t.fps, end = (p.from + p.frames) / t.fps, a = assets.find((x) => x.id === c.assetId), still = c.kind !== 'video', dissolve = p.overlap && c.transition.type !== 'cut';
    const next = lay.clips[p.index + 1], stop = next ? next.from / t.fps : end, s0 = still ? 0 : c.start, s1 = still ? stop - start : c.start + (stop - start) * ((c.end - c.start) / Math.max(0.01, end - start));
    n++; const id = pad(n, 3), rec = `${smpte(3600 + start, t.fps)} ${smpte(3600 + stop, t.fps)}`, src = `${smpte(s0, t.fps)} ${smpte(s1, t.fps)}`;
    if (dissolve) { const q = lay.clips[p.index - 1], qe = q.clip.kind === 'video' ? q.clip.end - (p.overlap / t.fps) * ((q.clip.end - q.clip.start) / Math.max(0.01, q.frames / t.fps)) : 0; out.push(`${id}  AX       V     C        ${smpte(qe, t.fps)} ${smpte(qe, t.fps)} ${smpte(3600 + start, t.fps)} ${smpte(3600 + start, t.fps)}`, `${id}  AX       V     D    ${pad(p.overlap, 3)} ${src} ${rec}`); }
    else out.push(`${id}  AX       V     C        ${src} ${rec}`);
    out.push(`* FROM CLIP NAME: ${(a?.name ?? c.label ?? 'CARD').replace(/[^\x20-\x7e]/g, '_')}`); const d = describeClip(c); if (!still && Math.abs(c.speed - 1) > 0.01 && c.ramp === 'none') out.push(`M2   AX       ${(c.speed * Math.round(t.fps) * (c.reverse ? -1 : 1)).toFixed(1).padStart(5, '0')}                ${smpte(c.start, t.fps)}`);
    if (d || (dissolve && c.transition.type !== 'crossfade')) out.push(`* COMMENT: ${[dissolve && c.transition.type !== 'crossfade' ? `transition ${nice(c.transition.type)}` : '', d].filter(Boolean).join(', ')}`.replace(/[^\x20-\x7e]/g, '_')); out.push('');
  }
  return out.join('\r\n');
}
export function srt(t: Timeline): string {
  const time = (s: number) => { const ms = Math.max(0, Math.round(s * 1000)); return `${pad(ms / 3600000)}:${pad((ms / 60000) % 60)}:${pad((ms / 1000) % 60)},${pad(ms % 1000, 3)}`; };
  return placeCues(t).map((c, i) => `${i + 1}\r\n${time(c.start)} --> ${time(c.end)}\r\n${c.text}\r\n`).join('\r\n');
}
/** Step by step instructions for repeating this edit in another program. */
export function editGuide(t: Timeline, assets: Asset[], title: string): string {
  const rows = timelineTable(t, assets), lay = layout(t), md = (s: string) => s.replace(/\|/g, '/').replace(/\n/g, ' ') || ' ', clean = (s: string) => s.replace(/_/g, ' ');
  const texts = t.texts.filter((x) => !x.hidden).sort((a, b) => a.start - b.start), sounds = [...t.audio].sort((a, b) => a.start - b.start);
  return `# ${title}: how to repeat this edit

${stamp(lay.duration)} long, ${t.width}×${t.height}, ${t.fps} frames per second, ${lay.clips.length} shots.

## Shots

| # | Time | Source | Picture | Text | Sound |
| --- | --- | --- | --- | --- | --- |
${rows.map((r, i) => `| ${i + 1} | ${stamp(r.start)} to ${stamp(r.end)} | ${md(r.source)} | ${md(r.visual)} | ${md(r.text)} | ${md(r.audio)} |`).join('\n')}

## Text

${texts.length ? texts.map((x) => `- ${stamp(x.start)} to ${stamp(x.start + x.duration)}: "${md(x.text)}", ${x.font} ${x.weight}, size ${Math.round(x.size * Math.min(t.width, t.height))} px, ${x.color}, centre at ${Math.round(x.x * t.width)}, ${Math.round(x.y * t.height)}, animation ${clean(x.animation)}`).join('\n') : 'None.'}

## Sound

${sounds.length ? sounds.map((a) => `- ${stamp(a.start)} to ${stamp(a.start + a.duration)}: ${a.kind} "${md(a.label)}", starting ${stamp(a.offset)} into the file, volume ${Math.round(a.volume * 100)}%${a.fadeIn ? `, fade in ${a.fadeIn}s` : ''}${a.fadeOut ? `, fade out ${a.fadeOut}s` : ''}${a.duck ? ', quieter under speech' : ''}`).join('\n') : 'Only the sound of the footage.'}

## In CapCut

1. Make a new project and set its ratio to match ${t.width}×${t.height}.
2. Import the footage. For every row above, place the clip and trim it to the source times shown.
3. Set speed, colour and zoom for each shot as listed under Picture, then add the transitions between shots.
4. Add the text at the times above. If you have captions, import the SRT file from this app under Captions.
5. Add music and effects at the times and volumes above. Export at ${t.width}×${t.height}, ${t.fps} frames per second.

## In Premiere Pro or DaVinci Resolve

1. Import the EDL file from this app (Premiere Pro: File, Import. Resolve: File, Import, Timeline) and link it to the original footage. It brings over the cuts, dissolves and constant speeds.
2. Import the SRT file as captions.
3. Add the remaining effects from the notes in the EDL or from the table above. Those do not travel between programs.
4. Export H.264 at ${t.width}×${t.height}, ${t.fps} frames per second, high bitrate.
`;
}

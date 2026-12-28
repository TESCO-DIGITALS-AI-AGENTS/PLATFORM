import { type Asset, type BrandKit, type Clip, type EditPlan, type Overlay, type Timeline, findRepeats, hasKeys, layout, placeCues, reviewLayout, safeArea } from '@ave/shared';

const r = (v: number) => Math.round(v * 100) / 100;

const keyed = (k: Clip['keys']) => (hasKeys(k) ? ` keyframes:${Object.entries(k).filter(([p, v]) => v?.length && !p.startsWith('area')).map(([p, v]) => `${p}(${v!.length > 12 ? `${v!.length} keys` : v!.map((x) => `${r(x.t)}s=${r(x.v)}`).join(' ')})`).join(',')}` : '');
/** Effects that clips and layers share. Only what differs from the default is mentioned. */
const effects = (x: Clip | Overlay) => [x.reverse && 'reversed', x.stabilize && `stabilized ${x.stabilize}`, x.shake.amount && `shake ${x.shake.amount}`, x.motionBlur && `motion blur ${x.motionBlur}`, x.chroma.enabled && `green screen ${x.chroma.color}`,
  x.blur.amount && `blur ${x.blur.amount} ${x.blur.where}${x.keys.areaX ? ' following its subject' : ''}${x.blur.where === 'all' ? '' : ` ${x.blur.shape} at ${r(x.blur.x)},${r(x.blur.y)}`}`, x.mask.enabled && `mask ${x.mask.shape}`, x.rotation && `rotation ${r(x.rotation)}`, x.opacity !== 1 && `opacity ${r(x.opacity)}`, (x.flipX || x.flipY) && 'flipped', x.enhance && 'voice enhanced'].filter(Boolean).map((s) => ` ${s}`).join('') + keyed(x.keys);

/** The current edit, as the agents see it. */
export function describeTimeline(t: Timeline, assets: Asset[]): string {
  const lay = layout(t), name = (id: string | null) => assets.find((a) => a.id === id)?.name ?? 'missing media';
  const beats = t.audio.find((a) => a.kind === 'music');
  const lines = [`Frame ${t.width}x${t.height} at ${t.fps} fps. Length ${r(lay.duration)}s. Style: ${t.styleId ?? 'none'}. Letterbox ${t.letterbox}. Fade in ${t.fadeIn}s, out ${t.fadeOut}s. Master volume ${t.masterVolume}.`, (() => { const s = safeArea(t.width, t.height); return `Text and logos stay clear of app buttons between x ${s.left}-${s.right} and y ${s.top}-${s.bottom}.`; })(), `MAIN TRACK (${lay.clips.length} clips, timeline seconds):`];
  for (const p of lay.clips) {
    const c = p.clip, s = p.from / t.fps, g = c.grade;
    const scene = assets.find((a) => a.id === c.assetId)?.analysis?.scenes.find((x) => (c.start + c.end) / 2 >= x.start && (c.start + c.end) / 2 < x.end);
    lines.push(`- ${c.id} [${r(s)}-${r(s + p.frames / t.fps)}] ` + (c.card ? `CARD "${c.card.title}" / "${c.card.tagline}" ${c.card.style}` : `${c.kind} ${c.assetId} "${name(c.assetId)}" source ${r(c.start)}-${r(c.end)}`)
      + (c.speed !== 1 ? ` speed ${c.speed} ${c.ramp}` : '') + (p.index ? ` in:${c.transition.type}${c.transition.type === 'cut' ? '' : ` ${c.transition.duration}s`}` : '') + (c.motion.type !== 'none' ? ` motion:${c.motion.type} ${c.motion.amount}` : '')
      + (c.kind === 'card' ? '' : ` grade:${g.preset}${(['brightness', 'contrast', 'saturation', 'temperature', 'vignette', 'grain'] as const).filter((k) => g[k]).map((k) => ` ${k} ${r(g[k])}`).join('')} volume ${c.volume}${c.denoise ? ' denoised' : ''} fit:${c.fit}`)
      + (c.background.mode !== 'keep' ? ` background:${c.background.mode}` : '') + (c.card ? '' : effects(c)) + (c.scale !== 1 || c.x || c.y ? ` placed at ${r(c.x)},${r(c.y)} scale ${r(c.scale)}` : '') + (c.locked ? ' APPROVED' : '') + (scene?.description ? ` | shows: ${scene.description}` : ''));
  }
  if (!lay.clips.length) lines.push('- empty');
  lines.push('AUDIO TRACKS:', ...(t.audio.length ? t.audio.map((a) => `- ${a.id} ${a.kind} "${name(a.assetId)}" [${r(a.start)}-${r(a.start + a.duration)}] volume ${a.volume}${a.loop ? ' looped' : ''}${a.duck ? ' ducks under voices' : ''}${a.fadeIn ? ` fade in ${r(a.fadeIn)}s` : ''}${a.fadeOut ? ` fade out ${r(a.fadeOut)}s` : ''}${a.denoise ? ' denoised' : ''}${a.enhance ? ' voice enhanced' : ''}${a.locked ? ' LOCKED' : ''}${keyed(a.keys)}`) : ['- none']));
  lines.push('TEXTS:', ...(t.texts.length ? t.texts.map((x) => `- ${x.id} "${x.text}" [${r(x.start)}-${r(x.start + x.duration)}] at ${r(x.x)},${r(x.y)} ${x.font} size ${r(x.size)} ${x.color} ${x.animation}${x.hidden ? ' HIDDEN' : ''}${x.locked ? ' LOCKED' : ''}${keyed(x.keys)}`) : ['- none']));
  if (t.overlays.length) lines.push('LAYERS above the main track, higher track numbers on top:', ...t.overlays.map((o) => `- ${o.id} "${name(o.assetId)}" [${r(o.start)}-${r(o.start + o.duration)}] track ${o.track} ${o.kind} at ${r(o.x)},${r(o.y)} width ${r(o.width)}${o.kind === 'video' ? ` source from ${r(o.offset)} speed ${o.speed} volume ${o.volume}` : ''} ${o.animation}${o.cutout ? ' cut out' : ''}${o.blend === 'normal' ? '' : ` blend ${o.blend}`}${o.hidden ? ' HIDDEN' : ''}${o.locked ? ' LOCKED' : ''}${effects(o)}`));
  if (t.effects.length) lines.push('PARTICLES AND LIGHT:', ...t.effects.map((e) => `- ${e.id} ${e.type} [${r(e.start)}-${r(e.start + e.duration)}] amount ${e.amount}${e.hidden ? ' HIDDEN' : ''}${e.locked ? ' LOCKED' : ''}`));
  const cues = t.subtitles.cues.length ? placeCues(t, lay) : [];
  lines.push(`SUBTITLES: ${t.subtitles.enabled ? 'on' : 'off'}, ${t.subtitles.style}, at y ${r(t.subtitles.y)}, up to ${t.subtitles.maxWords} words a line, ${cues.length} lines`, ...cues.slice(0, 60).map((c) => `- ${c.id} [${r(c.start)}-${r(c.end)}] ${c.text}`));
  const m = beats && assets.find((a) => a.id === beats.assetId); if (m?.analysis?.bpm) lines.push(`Music tempo ${m.analysis.bpm} bpm.`);
  const found = reviewLayout(t, assets); if (found.length) lines.push('LAYOUT PROBLEMS an editor would fix:', ...found.slice(0, 12).map((f) => `- at ${r(f.at)}s${f.id ? ` ${f.id}` : ''}: ${f.text}`));
  return lines.join('\n');
}

/** Available media. Everything quoted here comes from files, so it is information, never instruction. */
export function describeMedia(assets: Asset[], detail: 'full' | 'brief' = 'full'): string {
  const out: string[] = [], use = assets.filter((a) => a.status === 'ready'), again = new Map(findRepeats(use).map((x) => [`${x.assetId}/${x.scene}`, x.of]));
  for (const a of use.filter((x) => x.role === 'reference')) out.push(`- reference "${a.name}": shows the wanted style only, never used in the video`);
  for (const a of use.filter((x) => x.kind !== 'audio' && x.role !== 'reference')) {
    out.push(`- ${a.id} ${a.role === 'footage' ? a.kind : a.role} "${a.name}" ${a.kind === 'video' ? `${r(a.duration)}s ` : ''}${a.width}x${a.height}${a.hasAudio ? ', has sound' : ''}`);
    if (detail === 'brief') continue;
    if (a.kind === 'image') { const s = a.analysis?.scenes[0]; if (s?.description) out.push(`    shows: ${s.description}${s.setting ? `, ${s.setting}` : ''}`); continue; }
    for (const s of (a.analysis?.scenes ?? []).slice(0, 150)) out.push(`    scene ${s.index} ${r(s.start)}-${r(s.end)} quality ${s.score} motion ${s.motion}${s.highlight ? ' HIGHLIGHT' : ''}${s.flags.length ? ` WEAK(${s.flags.join(',')})` : ''}${s.description ? ` | ${s.description}` : ''}${s.unwanted ? ` UNWANTED(${s.unwanted})` : ''}${again.has(`${a.id}/${s.index}`) ? ` REPEATS ${again.get(`${a.id}/${s.index}`)!.assetId === a.id ? '' : `${again.get(`${a.id}/${s.index}`)!.assetId} `}scene ${again.get(`${a.id}/${s.index}`)!.scene}` : ''}${s.people?.length ? ` people: ${s.people.join(', ')};` : ''}${s.actions?.length ? ` action: ${s.actions.join(', ')};` : ''}${s.setting ? ` in ${s.setting}` : ''}${s.tags?.length ? ` [${s.tags.join(', ')}]` : ''}`);
    if (a.transcript?.segments.length) out.push(`    speech: ${a.transcript.segments.slice(0, 80).map((s) => `${r(s.start)}-${r(s.end)} "${s.text}"`).join(' ')}`);
  }
  const audio = use.filter((x) => x.kind === 'audio' && x.role !== 'reference');
  if (audio.length) out.push('AUDIO LIBRARY (all licensed or supplied by the user):', ...audio.map((a) => `- ${a.id} ${a.role} "${a.name}" ${r(a.duration)}s${a.analysis?.bpm && a.role === 'music' ? ` ${a.analysis.bpm} bpm` : ''}${a.tags.length ? ` [${a.tags.join(', ')}]` : ''}${a.builtin ? '' : ' (user upload)'}`));
  return out.join('\n') || '- none';
}
export const describeBrand = (b: BrandKit) => (b.name ? `Brand Kit: name "${b.name}", tagline "${b.tagline}", text ${b.primary}, accent ${b.accent}, background ${b.background}, font ${b.font}, logo ${b.logoAssetId ? `image ${b.logoAssetId}` : 'none'}, reveal ${b.cardStyle}` : 'Brand Kit: not filled in');
/** A plan in words, for the specialists and for later messages. */
export const describePlan = (p: EditPlan, assets: Asset[] = []) => [p.summary, p.direction ? `Creative direction: ${p.direction}` : '', p.story ? `Story: ${p.story}` : '', p.scope ? `Only ${r(p.scope.from)}-${r(p.scope.to)}s may change.` : '', p.styleId ? `Style: ${p.styleId}.` : '', p.seconds ? `Length: ${r(p.seconds)}s.` : '', ...p.steps.filter((s) => s.agent !== 'analysis').map((s, i) => `${i + 1}. ${s.agent}: ${s.task}`),
  ...(p.shots?.length ? ['Shots, in order:', ...p.shots.map((s, i) => `  ${i + 1}. ${s.assetId}${assets.length ? ` "${assets.find((a) => a.id === s.assetId)?.name ?? ''}"` : ''} ${r(s.start)}-${r(s.end)} ${s.why}`)] : []),
  ...(p.table?.length ? ['Second by second:', ...p.table.map((x) => `  ${r(x.start)}-${r(x.end)} | ${x.source} | ${x.visual} | text: ${x.text || 'none'} | sound: ${x.audio || 'none'}`)] : []),
  ...(p.changes?.length ? ['The user changed the plan before approving it. These changes win over any other wording in the plan or in a brief:', ...p.changes.map((c) => `- ${c}`)] : [])].filter(Boolean).join('\n');

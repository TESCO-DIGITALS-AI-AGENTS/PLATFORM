import {
  type Asset, type AudioItem, type Blur, type Clip, type Overlay, type Prep, type Side, type Timeline, audioGain, audioPrep, blurSigma, clipGain, clipPose, cropPosition, css, isIdentity, layerGain, layerOrder, blurArea, effectOrder, layerPose, layout,
  needsCutout, placeCues, prepKey, prepStart, resolveGrade, shapeCss, sourceOf, speechRanges, speedSteps, subtitleY, textOrder, transitionAt, videoPrep,
} from '@ave/shared';
import React, { useMemo } from 'react';
import { AbsoluteFill, Html5Audio, Html5Video, Img, Sequence, useCurrentFrame } from 'remotion';
import { CardView } from './CardView';
import { EffectView } from './EffectView';
import { ChromaFilter, GradeFilter, SideFilter } from './Filters';
import { SubtitleView, activeWord } from './SubtitleView';
import { TextView } from './TextView';

export type Media = Record<string, Asset>;
/** Addresses of prepared copies, by "assetId/key". */
export type Prepared = Record<string, string>;
const origin: React.CSSProperties = { transformOrigin: '0 0' };
const ready = (p: Prep | null, all: Prepared) => (p ? all[`${p.assetId}/${prepKey(p)}`] : undefined);

/** Plays footage step by step through its speed profile. Used for the picture, the sound, or both. */
const Steps: React.FC<{ sound?: boolean; src: string; start: number; len: number; steps: [number, number][]; frames: number; fps: number; volume?: (frame: number) => number; style?: React.CSSProperties }> = ({ sound, src, start, len, steps, frames, fps, volume, style }) => {
  let at = 0, s = start;
  const parts = steps.map(([f, v]) => { const a = Math.round(at * fps), from = s; at += (f * len) / v; s += f * len; return { from: a, frames: Math.max(1, Math.round(at * fps) - a), start: from, speed: v }; });
  return <>{parts.map((p, i) => <Sequence key={i} layout={sound ? 'none' : 'absolute-fill'} from={p.from} durationInFrames={i === parts.length - 1 ? Math.max(1, frames - p.from) : p.frames} premountFor={Math.round(fps * 0.8)}>
    {sound ? <Html5Audio src={src} trimBefore={Math.round(p.start * fps)} playbackRate={p.speed} volume={(f) => Math.max(0, Math.min(1, volume!(f + p.from)))} pauseWhenBuffering acceptableTimeShiftInSeconds={0.25} />
      : <Html5Video src={src} trimBefore={Math.round(p.start * fps)} playbackRate={p.speed} muted={!volume} volume={volume ? (f) => Math.max(0, Math.min(1, volume(f + p.from))) : undefined} style={style} pauseWhenBuffering acceptableTimeShiftInSeconds={0.25} />}
  </Sequence>)}</>;
};
/** The sound of a clip or layer, from its cleaned or reversed copy when there is one. */
const Sound: React.FC<{ item: Clip | Overlay; a: Asset; frames: number; t: Timeline; prepared: Prepared; volume: (f: number) => number }> = ({ item, a, frames, t, prepared, volume }) => {
  const s = sourceOf(item), p = audioPrep(item, a, s), copy = ready(p, prepared);
  if (item.reverse && !copy) return null;
  return <Steps sound src={copy ?? a.proxyUrl} start={copy && p ? prepStart(p, s) : s.start} len={s.end - s.start} steps={'fit' in item ? speedSteps(item) : [[1, item.speed]]} frames={frames} fps={t.fps} volume={volume} />;
};
const BlurArea: React.FC<{ blur: Blur; sigma: number }> = ({ blur, sigma }) => sigma > 0.3 ? <AbsoluteFill style={{ backdropFilter: `blur(${sigma}px)`, ...(blur.where === 'all' ? {} : shapeCss(blur, blur.where === 'outside')) }} /> : null;
const Vignette: React.FC<{ v: number }> = ({ v }) => (v > 0.01 ? <AbsoluteFill style={{ background: `radial-gradient(ellipse at center, transparent 45%, rgba(0,0,0,${v * 0.75}) 115%)` }} /> : null);

const sideStyle = (s: Side, id: string, W: number, H: number): React.CSSProperties => ({
  ...origin, opacity: s.opacity, transform: isIdentity(s.matrix) ? undefined : css(s.matrix), filter: s.blurX > 0.3 || s.blurY > 0.3 || s.split >= 0.5 ? `url(#${id})` : undefined,
  ...(s.reveal?.type === 'left' ? { clipPath: `inset(0 0 0 ${(1 - s.reveal.p) * 100}%)` } : s.reveal?.type === 'circle' ? { clipPath: `circle(${0.75 * s.reveal.p * Math.sqrt((W * W + H * H) / 2)}px at 50% 50%)` } : s.reveal?.type === 'clock' ? { maskImage: `conic-gradient(#000 ${s.reveal.p * 360}deg, transparent ${s.reveal.p * 360 + 0.2}deg)` } : {}),
});

const ClipView: React.FC<{ clip: Clip; frames: number; overlapIn: number; overlapOut: number; next: Clip['transition']['type']; t: Timeline; media: Media; prepared: Prepared }> = ({ clip, frames, overlapIn, overlapOut, next, t, media, prepared }) => {
  const frame = useCurrentFrame(), { width: W, height: H, fps } = t, time = frame / fps, secs = frames / fps;
  const a = clip.assetId ? media[clip.assetId] : undefined, g = useMemo(() => resolveGrade(clip.grade), [clip.grade]);
  const prep = a ? videoPrep(clip, a) : null, copy = ready(prep, prepared), s = sourceOf(clip), keyed = clip.chroma.enabled || (needsCutout(clip) && !!copy);
  const pose = clipPose(clip, time, secs, W, H, fps), sigma = blurSigma(pose.blur, W, H), id = `c-${clip.id}`;
  const inn = overlapIn && frame < overlapIn ? transitionAt(clip.transition.type, (frame + 0.5) / overlapIn, W, H) : null;
  const outK = frame - (frames - overlapOut), out = overlapOut && outK >= 0 ? transitionAt(next, (outK + 0.5) / overlapOut, W, H) : null, side = inn?.b ?? out?.a ?? null;
  const pos = a?.width ? cropPosition(a.width, a.height, W, H, clip.focusX, clip.focusY) : { x: 0.5, y: 0.5 }, cover = clip.fit === 'cover';
  const fitted: React.CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: cover ? 'cover' : 'contain', objectPosition: cover ? `${pos.x * 100}% ${pos.y * 100}%` : 'center' };
  const volume = (f: number) => clipGain(clip, f / fps, secs, overlapIn / fps, overlapOut / fps) * t.masterVolume;
  const speaks = !!a?.hasAudio && clip.kind === 'video' && (clip.volume > 0 || !!clip.keys.volume?.length), apart = speaks && !!(prep || audioPrep(clip, a!, s));
  const picture = (style: React.CSSProperties, sound: boolean, plain = false) => clip.kind === 'card' && clip.card
    ? <CardView card={clip.card} logo={clip.card.logoAssetId ? media[clip.card.logoAssetId]?.proxyUrl : undefined} width={W} height={H} t={time} duration={secs} />
    : !a ? null : clip.kind === 'image' ? <Img src={(!plain && copy) || a.proxyUrl} style={style} />
    : <Steps src={(!plain && copy) || a.proxyUrl} start={!plain && copy && prep ? prepStart(prep, s) : s.start} len={s.end - s.start} steps={speedSteps(clip)} frames={frames} fps={fps} volume={sound && speaks && !apart ? volume : undefined} style={style} />;
  const bg = clip.background, back = bg.mode === 'image' && bg.imageAssetId ? media[bg.imageAssetId] : undefined, soft = Math.min(W, H) * 0.02;
  const flash = inn?.flash;
  return <AbsoluteFill>
    {side && (side.blurX > 0.3 || side.blurY > 0.3 || side.split >= 0.5) && <SideFilter id={`${id}-s`} x={side.blurX} y={side.blurY} split={side.split} />}
    <GradeFilter id={`${id}-g`} grade={clip.grade} />{clip.chroma.enabled && <ChromaFilter id={`${id}-k`} chroma={clip.chroma} />}
    <AbsoluteFill style={side ? sideStyle(side, `${id}-s`, W, H) : undefined}>
      <AbsoluteFill style={{ background: '#000', overflow: 'hidden' }}>
        <AbsoluteFill style={{ ...origin, transform: isIdentity(pose.matrix) ? undefined : css(pose.matrix), opacity: pose.opacity }}>
          <AbsoluteFill style={{ ...origin, transform: isIdentity(pose.motion) ? undefined : css(pose.motion), willChange: sigma > 0.3 ? 'opacity' : undefined, ...(clip.mask.enabled ? shapeCss(clip.mask, clip.mask.invert) : {}) }}>
            <AbsoluteFill style={{ background: '#000', filter: g.identity ? undefined : `url(#${id}-g)`, overflow: 'hidden' }}>
              {keyed && bg.mode === 'color' && <AbsoluteFill style={{ background: bg.color }} />}
              {keyed && bg.mode === 'image' && back && <Img src={back.proxyUrl} style={{ ...fitted, objectFit: 'cover', objectPosition: 'center' }} />}
              {((keyed && bg.mode === 'blur') || (!keyed && clip.fit === 'blur' && clip.kind !== 'card')) && <AbsoluteFill style={{ filter: `blur(${soft}px)`, transform: 'scale(1.1)' }}>{picture({ ...fitted, objectFit: 'cover' }, false, true)}</AbsoluteFill>}
              {clip.chroma.enabled ? <AbsoluteFill style={{ filter: `url(#${id}-k)` }}>{picture(fitted, true)}</AbsoluteFill> : picture(fitted, true)}
            </AbsoluteFill>
            <BlurArea blur={blurArea(clip, time)} sigma={sigma} />
          </AbsoluteFill>
          <Vignette v={g.vignette} />
        </AbsoluteFill>
      </AbsoluteFill>
    </AbsoluteFill>
    {flash && flash.opacity > 0 && (flash.glow === null ? <AbsoluteFill style={{ background: flash.color, opacity: flash.opacity }} />
      : <AbsoluteFill style={{ background: `radial-gradient(circle ${0.75 * W}px at ${flash.glow * 100}% 35%, ${flash.color}, #000)`, opacity: flash.opacity, mixBlendMode: 'screen' }} />)}
    {apart && <Sound item={clip} a={a!} frames={frames} t={t} prepared={prepared} volume={volume} />}
  </AbsoluteFill>;
};

const LayerView: React.FC<{ o: Overlay; a: Asset; frames: number; t: Timeline; prepared: Prepared }> = ({ o, a, frames, t, prepared }) => {
  const frame = useCurrentFrame(), { width: W, height: H, fps } = t, g = useMemo(() => resolveGrade(o.grade), [o.grade]);
  const pose = layerPose(o, frame / fps, a, W, H), prep = videoPrep(o, a), copy = ready(prep, prepared), s = sourceOf(o), id = `o-${o.id}`, still = o.kind === 'image', clear = still || o.chroma.enabled || o.cutout;
  const pos = cropPosition(a.width || 1, a.height || 1, pose.w, pose.h, o.focusX, o.focusY), sigma = blurSigma(pose.blur, pose.w, pose.h), whole = o.blur.where === 'all' && clear;
  const style: React.CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: o.height === null ? 'fill' : 'cover', objectPosition: `${pos.x * 100}% ${pos.y * 100}%` };
  const volume = (f: number) => layerGain(o, f / fps) * t.masterVolume, speaks = !still && a.hasAudio && (o.volume > 0 || !!o.keys.volume?.length), apart = speaks && !!(prep || audioPrep(o, a, s));
  const media = still ? <Img src={copy ?? a.proxyUrl} style={style} /> : <Steps src={copy ?? a.proxyUrl} start={copy && prep ? prepStart(prep, s) : s.start} len={s.end - s.start} steps={[[1, o.speed]]} frames={frames} fps={fps} volume={speaks && !apart ? volume : undefined} style={style} />;
  const filters = [g.identity ? '' : `url(#${id}-g)`, whole && sigma > 0.3 ? `blur(${sigma}px)` : ''].filter(Boolean).join(' ');
  return <>
    <GradeFilter id={`${id}-g`} grade={o.grade} />{o.chroma.enabled && <ChromaFilter id={`${id}-k`} chroma={o.chroma} />}
    <div data-item={o.id} style={{ position: 'absolute', left: 0, top: 0, width: pose.w, height: pose.h, ...origin, transform: css(pose.matrix), opacity: pose.opacity, mixBlendMode: o.blend === 'add' ? 'plus-lighter' : o.blend, clipPath: pose.reveal < 1 ? `inset(0 ${(1 - pose.reveal) * 100}% 0 0)` : undefined }}>
      <div style={{ position: 'absolute', inset: 0, willChange: sigma > 0.3 && !whole ? 'opacity' : undefined, ...(o.mask.enabled ? shapeCss(o.mask, o.mask.invert) : {}) }}>
        <div style={{ position: 'absolute', inset: 0, filter: filters || undefined }}>{o.chroma.enabled ? <div style={{ position: 'absolute', inset: 0, filter: `url(#${id}-k)` }}>{media}</div> : media}</div>
        {!whole && <BlurArea blur={blurArea(o, frame / fps)} sigma={sigma} />}{!clear && <Vignette v={g.vignette} />}
      </div>
    </div>
    {apart && <Sound item={o} a={a} frames={frames} t={t} prepared={prepared} volume={volume} />}
  </>;
};

const AudioView: React.FC<{ item: AudioItem; a: Asset; t: Timeline; frames: number; speech: ReturnType<typeof speechRanges>; prepared: Prepared }> = ({ item, a, t, frames, speech, prepared }) => {
  const gain = useMemo(() => audioGain(item, speech), [item, speech]), src = ready(audioPrep(item, a), prepared) ?? a.proxyUrl;
  const parts: { from: number; frames: number; start: number }[] = [];
  let at = 0, start = item.offset;
  while (at < frames) {
    const n = Math.min(frames - at, Math.max(1, Math.floor((a.duration - start) * t.fps)));
    parts.push({ from: at, frames: n, start }); at += n; start = 0;
    if (!item.loop) break;
  }
  return <>{parts.map((p, i) => <Sequence key={i} from={p.from} durationInFrames={p.frames} layout="none">
    <Html5Audio src={src} trimBefore={Math.round(p.start * t.fps)} volume={(f) => Math.max(0, Math.min(1, gain((f + p.from) / t.fps) * t.masterVolume))} />
  </Sequence>)}</>;
};

/** Live preview of a timeline, played by @remotion/player in the editor. */
export const Preview: React.FC<{ timeline: Timeline; media: Media; prepared?: Prepared }> = ({ timeline: t, media, prepared = {} }) => {
  const frame = useCurrentFrame(), now = frame / t.fps, { width: W, height: H } = t;
  const lay = useMemo(() => layout(t), [t]);
  const cues = useMemo(() => (t.subtitles.enabled ? placeCues(t, lay) : []), [t, lay]);
  const speech = useMemo(() => (t.audio.some((a) => a.duck) ? speechRanges(t, Object.values(media), lay) : []), [t, media, lay]);
  const cue = cues.find((c) => now >= c.start && now < c.end);
  const f = (s: number) => Math.round(s * t.fps);
  const black = Math.max(t.fadeIn ? 1 - now / t.fadeIn : 0, t.fadeOut ? 1 - (lay.duration - now) / t.fadeOut : 0);
  return <AbsoluteFill style={{ background: '#000', overflow: 'hidden' }}>
    {lay.clips.map((p, i) => <Sequence key={p.clip.id} from={p.from} durationInFrames={p.frames} premountFor={Math.round(t.fps)} name={p.clip.label}>
      <ClipView clip={p.clip} frames={p.frames} overlapIn={p.overlap} overlapOut={lay.clips[i + 1]?.overlap ?? 0} next={lay.clips[i + 1]?.clip.transition.type ?? 'cut'} t={t} media={media} prepared={prepared} />
    </Sequence>)}
    {t.letterbox > 0 && <><div style={{ position: 'absolute', top: 0, width: '100%', height: `${t.letterbox * 100}%`, background: '#000' }} /><div style={{ position: 'absolute', bottom: 0, width: '100%', height: `${t.letterbox * 100}%`, background: '#000' }} /></>}
    {layerOrder(t).map((o) => { const a = media[o.assetId], n = Math.max(1, f(o.duration)); return a ? <Sequence key={o.id} layout="none" from={f(o.start)} durationInFrames={n}><LayerView o={o} a={a} frames={n} t={t} prepared={prepared} /></Sequence> : null; })}
    {effectOrder(t).map((e) => now >= e.start - 1e-6 && now < e.start + e.duration ? <EffectView key={e.id} item={e} width={W} height={H} t={now - e.start} /> : null)}
    {textOrder(t).map((x) => now >= x.start - 1e-6 && now < x.start + x.duration ? <TextView key={x.id} item={x} width={W} height={H} t={now - x.start} /> : null)}
    {cue && <SubtitleView sub={{ ...t.subtitles, y: subtitleY(t) }} cue={cue} active={activeWord(cue, now)} width={W} height={H} />}
    {black > 0 && <AbsoluteFill style={{ background: '#000', opacity: Math.min(1, black) }} />}
    {t.audio.map((a) => { const m = media[a.assetId], n = Math.max(1, f(a.duration)); return m && (a.volume > 0 || a.keys.volume?.length) ? <Sequence key={a.id} layout="none" from={f(a.start)} durationInFrames={n}><AudioView item={a} a={m} t={t} frames={n} speech={speech} prepared={prepared} /></Sequence> : null; })}
  </AbsoluteFill>;
};

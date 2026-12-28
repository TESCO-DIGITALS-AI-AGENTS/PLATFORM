import type { Card, EffectItem, PlacedCue, Subtitles, TextItem, Timeline } from '@ave/shared';
import React, { useEffect, useState } from 'react';
import { AbsoluteFill, Composition, continueRender, delayRender, registerRoot, useCurrentFrame } from 'remotion';
import { CardView } from './CardView';
import { EffectView } from './EffectView';
import { loadFonts } from './fonts';
import { type Media, type Prepared, Preview } from './Preview';
import { SubtitleView } from './SubtitleView';
import { TextView } from './TextView';

type Base = { width: number; height: number; fps: number; frames: number };
export type GraphicsProps = Base & { from: number; texts: TextItem[]; effects?: EffectItem[] };
export type CardProps = Base & { card: Card; logo?: string };
export type SubtitleProps = Base & { sub: Omit<Subtitles, 'cues'>; states: { cue: PlacedCue | null; active: number }[] };

const WithFonts: React.FC<{ fonts: { font: string; weight: number }[]; children: React.ReactNode }> = ({ fonts, children }) => {
  const [handle] = useState(() => delayRender('fonts'));
  useEffect(() => { loadFonts(fonts).finally(() => continueRender(handle)); }, []);
  return <>{children}</>;
};
const Graphics: React.FC<GraphicsProps> = (p) => {
  const now = (useCurrentFrame() + p.from) / p.fps;
  return <WithFonts fonts={p.texts.map((x) => ({ font: x.font, weight: x.weight }))}><AbsoluteFill>
    {p.effects?.map((e) => (now >= e.start - 1e-6 && now < e.start + e.duration ? <EffectView key={e.id} item={e} width={p.width} height={p.height} t={now - e.start} /> : null))}
    {p.texts.map((x) => (now >= x.start - 1e-6 && now < x.start + x.duration ? <TextView key={x.id} item={x} width={p.width} height={p.height} t={now - x.start} /> : null))}
  </AbsoluteFill></WithFonts>;
};
const CardComp: React.FC<CardProps> = (p) => <WithFonts fonts={[400, 600, 700, 800].map((weight) => ({ font: p.card.font, weight }))}>
  <CardView card={p.card} logo={p.logo} width={p.width} height={p.height} t={useCurrentFrame() / p.fps} duration={p.frames / p.fps} /></WithFonts>;
const SubtitleStates: React.FC<SubtitleProps> = (p) => {
  const s = p.states[useCurrentFrame()];
  return <WithFonts fonts={[{ font: p.sub.font, weight: 600 }, { font: p.sub.font, weight: 800 }]}><AbsoluteFill>{s?.cue ? <SubtitleView sub={p.sub} cue={s.cue} active={s.active} width={p.width} height={p.height} /> : null}</AbsoluteFill></WithFonts>;
};
/** The editor's live preview as a composition, so that tests can compare it with exports frame by frame. */
const PreviewComp: React.FC<Base & { timeline: Timeline; media: Media; prepared: Prepared }> = (p) => <WithFonts fonts={p.timeline.texts.map((x) => ({ font: x.font, weight: x.weight }))}><Preview timeline={p.timeline} media={p.media} prepared={p.prepared} /></WithFonts>;
const meta = ({ props }: { props: any }) => ({ width: props.width, height: props.height, fps: props.fps, durationInFrames: Math.max(1, props.frames) });
const blank = { width: 640, height: 360, fps: 30, frames: 1 };
const Root: React.FC = () => <>
  <Composition id="graphics" component={Graphics as any} {...{ width: 640, height: 360, fps: 30, durationInFrames: 1 }} defaultProps={{ ...blank, from: 0, texts: [] }} calculateMetadata={meta as any} />
  <Composition id="card" component={CardComp as any} {...{ width: 640, height: 360, fps: 30, durationInFrames: 1 }} defaultProps={{ ...blank, card: { title: '', tagline: '', style: 'minimal', background: '#000000', color: '#ffffff', accent: '#ffffff', font: 'Inter', logoAssetId: null } }} calculateMetadata={meta as any} />
  <Composition id="subtitles" component={SubtitleStates as any} {...{ width: 640, height: 360, fps: 30, durationInFrames: 1 }} defaultProps={{ ...blank, sub: {}, states: [] }} calculateMetadata={meta as any} />
  <Composition id="preview" component={PreviewComp as any} {...{ width: 640, height: 360, fps: 30, durationInFrames: 1 }} defaultProps={{ ...blank }} calculateMetadata={meta as any} />
</>;
registerRoot(Root);

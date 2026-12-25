import type { Card } from '@ave/shared';
import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, random } from 'remotion';
import { family, weightFor } from './fonts';

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const out = Easing.bezier(0.16, 1, 0.3, 1);
const tween = (t: number, a: number, b: number, from: number, to: number, easing = out) => interpolate(t, [a, b], [from, to], { ...clamp, easing });

/** Full-screen brand reveal. */
export const CardView: React.FC<{ card: Card; logo?: string; width: number; height: number; t: number; duration: number }> = ({ card, logo, width, height, t, duration }) => {
  const short = Math.min(width, height);
  const fit = Math.min(short * 0.15, (width * 0.82) / Math.max(4, card.title.length * 0.72));
  const base: React.CSSProperties = { fontFamily: family(card.font), color: card.color, textAlign: 'center' };
  const heavy = weightFor(card.font, 700), light = weightFor(card.font, 400);
  const tag = (delay: number, extra: React.CSSProperties = {}) => card.tagline ? <div style={{ ...base, fontWeight: light, fontSize: Math.min(short * 0.036, (width * 0.85) / Math.max(10, card.tagline.length * 0.62)), marginTop: short * 0.035, letterSpacing: '0.12em', opacity: tween(t, delay, delay + 0.7, 0, 0.85), transform: `translateY(${tween(t, delay, delay + 0.7, short * 0.02, 0)}px)`, ...extra }}>{card.tagline}</div> : null;
  const mark = (style: React.CSSProperties) => logo ? <Img src={logo} style={{ maxWidth: short * 0.42, maxHeight: short * 0.3, objectFit: 'contain', marginBottom: short * 0.04, ...style }} /> : null;
  const centre: React.CSSProperties = { alignItems: 'center', justifyContent: 'center', display: 'flex', flexDirection: 'column' };
  let inner: React.ReactNode;

  if (card.style === 'luxury_gold') {
    const shine = tween(t, 0.6, 2.2, -60, 160, Easing.inOut(Easing.ease));
    inner = <AbsoluteFill style={{ ...centre, background: `radial-gradient(circle at 50% 45%, ${card.accent}22, transparent 60%)` }}>
      {mark({ opacity: tween(t, 0, 0.8, 0, 1) })}
      <div style={{ width: tween(t, 0.1, 1.2, 0, short * 0.5), height: Math.max(1, short * 0.002), background: card.accent, marginBottom: short * 0.035 }} />
      <div style={{ ...base, fontWeight: heavy, fontSize: fit, letterSpacing: '0.1em', opacity: tween(t, 0.3, 1.2, 0, 1), backgroundImage: `linear-gradient(100deg, ${card.accent} ${shine - 30}%, #fff8e0 ${shine}%, ${card.accent} ${shine + 30}%)`, WebkitBackgroundClip: 'text', color: 'transparent' }}>{card.title}</div>
      <div style={{ width: tween(t, 0.1, 1.2, 0, short * 0.5), height: Math.max(1, short * 0.002), background: card.accent, marginTop: short * 0.035 }} />{tag(1.1)}
    </AbsoluteFill>;
  } else if (card.style === 'glitch') {
    const f = Math.floor(t * 18), wild = t < 0.7 || (t > 1.5 && t < 1.65);
    const j = (s: string, k: number) => (wild ? (random(`${s}${f}`) - 0.5) * short * k : 0);
    const layer = (c: string, k: string, blend = true): React.CSSProperties => ({ ...base, position: 'absolute', inset: 0, fontWeight: heavy, fontSize: fit, letterSpacing: '0.02em', color: c, whiteSpace: 'nowrap', transform: `translate(${j(k, 0.05)}px, ${j(`${k}y`, 0.015)}px)`, mixBlendMode: blend ? 'screen' : undefined, clipPath: wild ? `inset(${random(`${k}a${f}`) * 45}% 0 ${random(`${k}b${f}`) * 45}% 0)` : undefined });
    inner = <AbsoluteFill style={{ ...centre, opacity: t < 0.08 ? 0 : 1 }}>
      {mark({ transform: `translateX(${j('m', 0.04)}px)` })}
      <div style={{ position: 'relative' }}>
        <div style={{ ...base, fontWeight: heavy, fontSize: fit, letterSpacing: '0.02em', whiteSpace: 'nowrap' }}>{card.title}</div>
        {wild && <><div style={layer('#ff0044', 'r')}>{card.title}</div><div style={layer('#00e5ff', 'c')}>{card.title}</div></>}
      </div>
      <div style={{ height: short * 0.008, width: tween(t, 0.6, 1, 0, short * 0.3), background: card.accent, marginTop: short * 0.03 }} />{tag(0.8)}
    </AbsoluteFill>;
  } else if (card.style === 'minimal') {
    inner = <AbsoluteFill style={centre}>{mark({ opacity: tween(t, 0, 0.7, 0, 1) })}
      <div style={{ overflow: 'hidden', padding: '0 0.1em' }}><div style={{ ...base, fontWeight: weightFor(card.font, 600), fontSize: fit * 0.8, letterSpacing: '0.04em', transform: `translateY(${tween(t, 0.15, 1, 110, 0)}%)` }}>{card.title}</div></div>{tag(0.7)}</AbsoluteFill>;
  } else if (card.style === 'bold_slam') {
    const hit = 0.28, shake = t > hit && t < hit + 0.3 ? Math.sin(t * 90) * short * 0.008 * (1 - (t - hit) / 0.3) : 0;
    inner = <AbsoluteFill style={{ ...centre, transform: `translateY(${shake}px)` }}>
      <div style={{ position: 'absolute', width: '100%', height: `${tween(t, hit, hit + 0.35, 0, 34)}%`, background: card.accent, opacity: 0.95 }} />
      <div style={{ position: 'relative', ...centre }}>{mark({ transform: `scale(${tween(t, 0, hit, 2, 1, Easing.in(Easing.cubic))})`, opacity: tween(t, 0, hit, 0, 1) })}
        <div style={{ ...base, fontWeight: weightFor(card.font, 800), fontSize: fit, textTransform: 'uppercase', transform: `scale(${tween(t, 0, hit, 3, 1, Easing.in(Easing.cubic))})`, opacity: tween(t, 0, hit * 0.7, 0, 1) }}>{card.title}</div>{tag(0.6, { opacity: tween(t, 0.6, 1, 0, 1), marginTop: short * 0.01 })}</div>
    </AbsoluteFill>;
  } else {
    const flare = tween(t, 0.4, 2, -20, 120, Easing.inOut(Easing.ease));
    inner = <AbsoluteFill style={{ ...centre, transform: `scale(${1 + (t / duration) * 0.05})` }}>
      {mark({ opacity: tween(t, 0.1, 1.1, 0, 1), filter: `blur(${tween(t, 0.1, 1.1, short * 0.02, 0)}px)` })}
      <div style={{ ...base, fontWeight: weightFor(card.font, 600), fontSize: fit * 0.92, letterSpacing: `${tween(t, 0.1, duration, 0.02, 0.16)}em`, opacity: tween(t, 0.2, 1.3, 0, 1), filter: `blur(${tween(t, 0.2, 1.3, short * 0.018, 0)}px)`, whiteSpace: 'nowrap' }}>{card.title}</div>{tag(1.2)}
      <div style={{ position: 'absolute', top: '50%', left: `${flare}%`, width: '45%', height: short * 0.004, transform: 'translate(-50%,-50%)', background: `radial-gradient(ellipse, ${card.accent}, transparent 70%)`, filter: `blur(${short * 0.004}px)`, opacity: tween(t, 0.4, 0.8, 0, 0.9) * tween(t, 1.6, 2, 1, 0) }} />
    </AbsoluteFill>;
  }
  return <AbsoluteFill style={{ background: card.background, overflow: 'hidden' }}>{inner}</AbsoluteFill>;
};

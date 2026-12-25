import { type TextItem, textPose } from '@ave/shared';
import React from 'react';
import { Easing, interpolate, random } from 'remotion';
import { family, weightFor } from './fonts';

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const out = Easing.bezier(0.16, 1, 0.3, 1);
const spring = (u: number) => (u >= 1 ? 1 : 1 - Math.exp(-5 * u) * Math.cos(u * 10));
const back = Easing.bezier(0.34, 1.56, 0.64, 1);

/** One animated title. `t` is seconds since it appeared. */
export const TextView: React.FC<{ item: TextItem; width: number; height: number; t: number }> = ({ item, width, height, t }) => {
  const short = Math.min(width, height), size = item.size * short;
  const inn = Math.min(0.7, item.duration * 0.4), exit = Math.min(0.35, item.duration * 0.25);
  const p = interpolate(t, [0, inn], [0, 1], { ...clamp, easing: out });
  const gone = item.animation === 'none' ? 1 : interpolate(t, [item.duration - exit, item.duration], [1, 0], clamp);
  const text = item.uppercase ? item.text.toUpperCase() : item.text;
  let wrap: React.CSSProperties = {}, body: React.ReactNode = text, spacing = item.letterSpacing;
  const lines = text.split('\n');

  switch (item.animation) {
    case 'fade': wrap = { opacity: p }; break;
    case 'slide_up': wrap = { opacity: p, transform: `translateY(${(1 - p) * size * 0.9}px)` }; break;
    case 'slide_left': wrap = { opacity: p, transform: `translateX(${(1 - p) * size * 1.6}px)` }; break;
    case 'scale_in': wrap = { opacity: Math.min(1, p * 1.5), transform: `scale(${interpolate(t, [0, inn], [0.6, 1], { ...clamp, easing: back })})` }; break;
    case 'blur_in': wrap = { opacity: p, filter: `blur(${(1 - p) * size * 0.25}px)` }; break;
    case 'letter_spread': wrap = { opacity: p }; spacing = item.letterSpacing * interpolate(t, [0, Math.max(inn, item.duration)], [0.4, 1.1], { ...clamp, easing: out }); break;
    case 'typewriter': {
      const n = Math.round(interpolate(t, [0, Math.min(item.duration * 0.6, text.length * 0.06)], [0, text.length], clamp));
      body = <>{text.slice(0, n)}<span style={{ opacity: 0 }}>{text.slice(n)}</span></>; break;
    }
    case 'word_pop': {
      let k = 0;
      body = lines.map((l, i) => <div key={i}>{l.split(' ').map((w, j) => {
        const d = k++ * Math.min(0.12, (item.duration * 0.4) / Math.max(1, text.split(/\s+/).length));
        return <span key={j} style={{ display: 'inline-block', whiteSpace: 'pre', opacity: interpolate(t, [d, d + 0.08], [0, 1], clamp), transform: `scale(${interpolate(t, [d, d + 0.25], [0.4, 1], { ...clamp, easing: back })})` }}>{w}{j < l.split(' ').length - 1 ? ' ' : ''}</span>;
      })}</div>); break;
    }
    case 'bounce': wrap = { opacity: Math.min(1, t / 0.1), transform: `translateY(${-(1 - spring(t / Math.min(0.9, item.duration * 0.5))) * size * 1.6}px)` }; break;
    case 'zoom_out': wrap = { opacity: p, transform: `scale(${1 + (1 - p) * 1.8})`, filter: p < 1 ? `blur(${(1 - p) * size * 0.12}px)` : undefined }; break;
    case 'neon': { const f = Math.floor(t * 16), on = t > 0.75 || (t > 0.06 && random(`${item.id}${f}`) > 0.42); wrap = { opacity: on ? 1 : 0.18, textShadow: on ? `0 0 ${size * 0.06}px #fff, 0 0 ${size * 0.2}px ${item.color}, 0 0 ${size * 0.5}px ${item.color}` : 'none' }; break; }
    case 'glitch': {
      const f = Math.floor(t * 18), wild = t < 0.5 || (t % 1.7 > 1.55), j = (k: string, m: number) => (wild ? (random(`${item.id}${k}${f}`) - 0.5) * size * m : 0);
      const ghost = (c: string, k: string): React.CSSProperties => ({ position: 'absolute', inset: 0, color: c, mixBlendMode: 'screen', transform: `translate(${j(k, 0.5)}px, ${j(`${k}y`, 0.12)}px)`, clipPath: `inset(${random(`${k}a${f}`) * 50}% 0 ${random(`${k}b${f}`) * 45}% 0)` });
      wrap = { position: 'relative', opacity: Math.min(1, t / 0.05), transform: `translateX(${j('m', 0.12)}px)` };
      body = <>{text}{wild && <><span style={ghost('#ff0044', 'r')}>{text}</span><span style={ghost('#00e5ff', 'c')}>{text}</span></>}</>; break;
    }
    case 'wave': {
      let k = 0;
      body = lines.map((l, i) => <div key={i}>{[...l].map((ch, j) => { const d = k++ * 0.03; return <span key={j} style={{ display: 'inline-block', whiteSpace: 'pre', opacity: interpolate(t, [d, d + 0.2], [0, 1], clamp), transform: `translateY(${Math.sin(t * 5 - k * 0.45) * size * 0.09}px)` }}>{ch}</span>; })}</div>); break;
    }
    case 'mask_reveal':
      body = lines.map((l, i) => <div key={i} style={{ overflow: 'hidden', paddingBottom: '0.12em', marginBottom: '-0.12em' }}>
        <div style={{ transform: `translateY(${interpolate(t, [i * 0.1, i * 0.1 + inn], [115, 0], { ...clamp, easing: out })}%)` }}>{l}</div></div>); break;
  }
  const pose = textPose(item, t);
  const shiftX = item.align === 'left' ? '0%' : item.align === 'right' ? '-100%' : '-50%';
  return (
    <div data-item={item.id} style={{ position: 'absolute', left: pose.x * width, top: pose.y * height, transform: `translate(${shiftX}, -50%) rotate(${pose.rotation}deg) scale(${pose.scale})`, transformOrigin: `${item.align === 'left' ? '0%' : item.align === 'right' ? '100%' : '50%'} 50%`, opacity: gone * pose.opacity, filter: pose.blur > 0 ? `blur(${pose.blur * short * 0.05}px)` : undefined, width: 'max-content', maxWidth: width * 0.9 }}>
      <div style={{ fontFamily: family(item.font), fontWeight: weightFor(item.font, item.weight), fontSize: size, lineHeight: 1.15, color: item.color, textAlign: item.align, whiteSpace: 'pre-wrap', letterSpacing: `${spacing}em`,
        textShadow: item.shadow ? `0 ${size * 0.03}px ${size * 0.18}px rgba(0,0,0,0.55)` : undefined, ...(item.background ? { background: item.background, padding: '0.22em 0.5em', borderRadius: '0.16em' } : {}), ...(item.outline ? { WebkitTextStroke: `${size * 0.07}px ${item.outline}`, paintOrder: 'stroke fill' } : {}), ...wrap }}>{body}</div>
    </div>
  );
};

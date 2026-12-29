/** Big moving type for hooks and promos: lines slam, slide or rise in one after another, on top of footage or full screen.
 * props: lines (list of strings; *stars* around a word colour it), color, accent, background, font, move ("rise" | "slam" | "slide"), every (seconds between lines), y (0 to 1), size. */
import React from 'react';
import { AbsoluteFill } from 'remotion';
import { type Base, back, family, inOut, useMotion } from '@kit';
type P = Base & { lines: string[]; color?: string; accent?: string; background?: string; font?: string; move?: 'rise' | 'slam' | 'slide'; every?: number; y?: number; size?: number };
export default function KineticTitle({ lines, color = '#ffffff', accent = '#ffd60a', background = '#0a0a0c', font = 'Anton', move = 'rise', every = 0.35, y = 0.5, size = 1, clear }: P) {
  const { go, end, width: W, height: H, u, tall } = useMotion(), leave = end - 0.4, narrow = ['Anton', 'Bebas Neue', 'Oswald'].includes(font) ? 0.5 : 0.68, longest = Math.max(1, ...lines.map((l) => l.replace(/\*/g, '').length)), px = Math.min(u * (tall ? 25 : 17), (W * 0.8) / (longest * narrow)) * size;
  return <AbsoluteFill style={{ background: clear ? 'transparent' : background }}><div style={{ position: 'absolute', left: 0, right: 0, top: H * y, transform: 'translateY(-50%)', textAlign: 'center', fontFamily: family(font), fontWeight: 700, fontSize: px, lineHeight: 1.16, color, textTransform: 'uppercase' }}>
    {lines.map((l, i) => { const a = i * every, s = i % 2 ? 1 : -1, off = go(leave + i * 0.04, end - 0.04, 0, 1, inOut);
      const style: React.CSSProperties = move === 'slam' ? { transform: `scale(${go(a, a + 0.28, 2.4, 1, back) * (1 - off * 0.15)})`, opacity: go(a, a + 0.08, 0, 1) * (1 - off) } : move === 'slide' ? { transform: `translateX(${go(a, a + 0.5, s * W, 0) - off * s * W}px)` } : { transform: `translateY(${go(a, a + 0.5, 115, 0) - off * 115}%)` };
      return <div key={i} style={{ overflow: move === 'rise' ? 'hidden' : 'visible', padding: '0 .1em' }}><div style={{ ...style, textShadow: clear && move !== 'rise' ? `0 ${u * 0.4}px ${u * 2.5}px rgba(0,0,0,.45)` : undefined }}>{l.split(/(\*[^*]+\*)/).map((w, k) => w.startsWith('*') && w.length > 2 ? <span key={k} style={{ color: accent }}>{w.slice(1, -1)}</span> : w)}</div></div>; })}
  </div></AbsoluteFill>;
}

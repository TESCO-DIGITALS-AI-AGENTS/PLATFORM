/** Name tag in the lower third, 3 to 6 s, on top of footage.
 * props: name, role, accent, color, background, font, side ("left" | "right"), style ("bar" | "line"). */
import React from 'react';
import { AbsoluteFill } from 'remotion';
import { type Base, family, inOut, useMotion } from '@kit';
type P = Base & { name: string; role?: string; accent?: string; color?: string; background?: string; font?: string; side?: 'left' | 'right'; style?: 'bar' | 'line' };
export default function LowerThird({ name, role = '', accent = '#d4af37', color = '#ffffff', background = '#101014', font = 'Montserrat', side = 'left', style = 'bar' }: P) {
  const { go, end, width: W, height: H, u: unit, tall } = useMotion(), u = unit * (tall ? 1.3 : 1), leave = end - 0.6, k = go(0, 0.55, 0, 1, inOut) * go(leave, end - 0.05, 1, 0, inOut), up = (a: number) => `translateY(${go(a, a + 0.5, 110, 0) + go(leave - 0.1, leave + 0.3, 0, 110, inOut)}%)`, right = side === 'right';
  return <AbsoluteFill><div style={{ position: 'absolute', bottom: H * (tall ? 0.27 : 0.1), [side]: W * 0.06, display: 'flex', flexDirection: right ? 'row-reverse' : 'row', maxWidth: W * 0.8 }}>
    <div style={{ width: u * 0.8, background: accent, transform: `scaleY(${k})`, transformOrigin: 'bottom' }} />
    <div style={{ padding: `${u * 1.8}px ${u * 3}px`, textAlign: side, position: 'relative' }}>
      {style === 'bar' && <div style={{ position: 'absolute', inset: 0, background, opacity: 0.86, transform: `scaleX(${k})`, transformOrigin: side }} />}
      <div style={{ position: 'relative', overflow: 'hidden' }}><div style={{ transform: up(0.25), fontFamily: family(font), fontWeight: 700, fontSize: u * 5, lineHeight: 1.25, color, textShadow: style === 'line' ? '0 2px 12px rgba(0,0,0,.6)' : undefined }}>{name}</div></div>
      {role && <div style={{ position: 'relative', overflow: 'hidden' }}><div style={{ transform: up(0.38), fontFamily: family('Inter'), fontWeight: 400, fontSize: u * 3, lineHeight: 1.35, color, opacity: 0.85, textShadow: style === 'line' ? '0 2px 10px rgba(0,0,0,.6)' : undefined }}>{role}</div></div>}
    </div>
  </div></AbsoluteFill>;
}

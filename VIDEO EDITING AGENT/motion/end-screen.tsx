/** Closing screen with a call to action, 3 to 6 s, full screen: headline, button that pulses once, contact line, logo.
 * props: headline, action, contact, logo ("asset:<id>"), color, accent, background, font. */
import React from 'react';
import { AbsoluteFill, Img } from 'remotion';
import { type Base, back, family, inOut, useMotion } from '@kit';
type P = Base & { headline: string; action?: string; contact?: string; logo?: string; color?: string; accent?: string; background?: string; font?: string };
const dark = (c: string) => { const n = parseInt(c.replace('#', '').slice(0, 6), 16); return ((n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11) > 140 ? '#0a0a0c' : '#ffffff'; };
export default function EndScreen({ headline, action = '', contact = '', logo, color = '#ffffff', accent = '#d4af37', background = '#0a0a0c', font = 'Montserrat', clear }: P) {
  const { go, width: W, height: H, u } = useMotion(), words = headline.split(/\s+/), pulse = 1 + 0.06 * Math.sin(Math.PI * go(1.7, 2.2, 0, 1, inOut));
  return <AbsoluteFill style={{ background: clear ? 'transparent' : background, overflow: 'hidden' }}>
    {!clear && <div style={{ position: 'absolute', width: W * 1.5, height: W * 1.5, borderRadius: '50%', background: accent, opacity: 0.12, left: -W * 0.25, top: H * go(0, 1.6, 1.1, 0.62) }} />}
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', gap: u * 5, padding: `0 ${W * 0.08}px`, textAlign: 'center' }}>
      {logo && <Img src={logo} style={{ height: u * 18, objectFit: 'contain', opacity: go(0, 0.4, 0, 1), transform: `translateY(${go(0, 0.6, u * 4, 0)}px)` }} />}
      <div style={{ fontFamily: family(font), fontWeight: 700, fontSize: Math.min(u * 9, (W * 0.84) / (Math.max(...words.map((w) => w.length)) * 0.72)), lineHeight: 1.18, color }}>
        {words.map((w, i) => <React.Fragment key={i}><span style={{ display: 'inline-block', opacity: go(0.2 + i * 0.07, 0.5 + i * 0.07, 0, 1), transform: `translateY(${go(0.2 + i * 0.07, 0.8 + i * 0.07, u * 5, 0)}px)` }}>{w}</span>{' '}</React.Fragment>)}
      </div>
      {action && <div style={{ background: accent, color: dark(accent), fontFamily: family(font), fontWeight: 700, fontSize: u * 4.6, padding: `${u * 2.4}px ${u * 6}px`, borderRadius: u * 8, transform: `scale(${go(0.8, 1.3, 0, 1, back) * pulse})` }}>{action}</div>}
      {contact && <div style={{ fontFamily: family('Inter'), fontSize: u * 3.6, color, opacity: go(1.2, 1.6, 0, 0.85) }}>{contact}</div>}
    </AbsoluteFill>
  </AbsoluteFill>;
}

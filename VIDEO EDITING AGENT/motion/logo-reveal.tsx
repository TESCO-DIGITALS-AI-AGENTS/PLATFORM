/** Logo reveal, 3 to 5 s. Light gathers, the logo comes into focus behind a wipe, a glint crosses it, name and tagline follow, then it holds still.
 * props: logo ("asset:<id>") or name or both, tagline, color, accent, background, font, style ("light" | "lines" | "impact"). */
import React from 'react';
import { AbsoluteFill, Img } from 'remotion';
import { type Base, back, family, inOut, useMotion } from '@kit';
type P = Base & { logo?: string; name?: string; tagline?: string; color?: string; accent?: string; background?: string; font?: string; style?: 'light' | 'lines' | 'impact' };
export default function LogoReveal({ logo, name = '', tagline = '', color = '#ffffff', accent = '#d4af37', background = '#0a0a0c', font = 'Montserrat', style = 'light', clear }: P) {
  const { t, go, width: W, height: H, u, end } = useMotion(), at = Math.min(1, end * 0.25), hit = style === 'impact', size = u * (name ? 30 : 42), chars = [...name], fit = Math.min(u * 10, (W * 0.84) / Math.max(1, chars.length * 0.78));
  const seen = hit ? go(at - 0.02, at + 0.05, 0, 1) : go(at - 0.35, at + 0.3, 0, 1), scale = (hit ? go(at, at + 0.35, 1.9, 1) : go(at - 0.35, at + 0.8, 0.86, 1)) * go(at + 0.8, end, 1, 1.03, (x) => x), shake = hit ? Math.sin(t * 90) * u * 0.7 * go(at + 0.08, at + 0.45, 1, 0) * (t > at + 0.08 ? 1 : 0) : 0;
  const glint = go(at + 0.35, at + 1.15, -60, 160, inOut), wide = go(0.1, at + 0.2, 0, 1, inOut);
  const mask = { WebkitMaskImage: `url(${logo})`, WebkitMaskSize: 'contain', WebkitMaskRepeat: 'no-repeat', WebkitMaskPosition: 'center' } as React.CSSProperties;
  return <AbsoluteFill style={{ background: clear ? 'transparent' : background, overflow: 'hidden' }}>
    {!clear && <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 46%, ${accent}, transparent 62%)`, opacity: go(0, at, 0, 0.34) * go(at + 0.4, at + 1.6, 1, 0.42) }} />}
    {style === 'light' && Array.from({ length: 36 }, (_, i) => { const a = (i * 137.5 * Math.PI) / 180, far = (0.3 + ((i * 0.618) % 1) * 0.6) * Math.max(W, H), k = go((i % 9) * 0.03, at + 0.15, 1, 0, inOut); return <div key={i} style={{ position: 'absolute', left: W / 2 + Math.cos(a) * far * k, top: H * 0.46 + Math.sin(a) * far * k, width: u * (0.35 + (i % 3) * 0.2), height: u * (0.35 + (i % 3) * 0.2), borderRadius: '50%', background: accent, opacity: go(0, 0.25, 0, 0.9) * go(at - 0.05, at + 0.2, 1, 0), boxShadow: `0 0 ${u}px ${accent}` }} />; })}
    {style === 'lines' && [-1, 1].map((s) => <div key={s} style={{ position: 'absolute', top: H * 0.46 + s * (size / 2 + u * 4), left: W / 2 - (wide * W * 0.32), width: wide * W * 0.64, height: Math.max(1, u * 0.25), background: accent, opacity: go(at + 1, at + 1.5, 1, 0.5) }} />)}
    {hit && <AbsoluteFill style={{ background: '#fff', opacity: t < at ? 0 : go(at, at + 0.3, 0.85, 0) }} />}
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', transform: `translate(${shake}px, ${-H * 0.03}px)` }}>
      {logo && <div style={{ position: 'relative', width: size, height: size, opacity: seen, transform: `scale(${scale})`, filter: hit ? undefined : `blur(${go(at - 0.35, at + 0.35, u * 2.2, 0)}px)` }}>
        <Img src={logo} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
        <div style={{ position: 'absolute', inset: 0, ...mask, background: `linear-gradient(105deg, transparent ${glint - 16}%, rgba(255,255,255,.75) ${glint}%, transparent ${glint + 16}%)` }} />
      </div>}
      {name && <div style={{ display: 'flex', marginTop: logo ? u * 5 : 0, fontFamily: family(font), fontWeight: 700, fontSize: fit, color, whiteSpace: 'pre', lineHeight: 1.15 }}>
        {chars.map((c, i) => { const s = at + 0.15 + (Math.abs(i - (chars.length - 1) / 2) * 0.35) / Math.max(4, chars.length); return <span key={i} style={{ display: 'inline-block', padding: '0 .05em', opacity: go(s, s + 0.4, 0, 1), transform: `translateY(${go(s, s + 0.6, u * 4, 0, hit ? back : undefined)}px)` }}>{c}</span>; })}
      </div>}
      {tagline && <div style={{ marginTop: u * 2.4, fontFamily: family('Inter'), fontWeight: 400, fontSize: Math.min(u * 3.6, (W * 0.84) / (tagline.length * 0.68)), letterSpacing: '.12em', color, opacity: go(at + 0.75, at + 1.25, 0, 0.82) }}>{tagline}</div>}
    </AbsoluteFill>
  </AbsoluteFill>;
}

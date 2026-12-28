import type { EffectItem } from '@ave/shared';
import React from 'react';
import { random } from 'remotion';

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (u: number) => { const v = clamp(u); return v * v * (3 - 2 * v); };
const mod = (v: number, n: number) => ((v % n) + n) % n;
const full: React.CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%' };
const rgba = (hex: string, a: number) => { const v = parseInt(/^#?([0-9a-f]{6})$/i.exec(hex)?.[1] ?? 'ffffff', 16); return `rgba(${v >> 16},${(v >> 8) & 255},${v & 255},${+clamp(a).toFixed(4)})`; };
const PAPER = ['#ff4d6d', '#ffd166', '#06d6a0', '#4cc9f0', '#f72585', '#ffffff'];
const COUNT: Partial<Record<EffectItem['type'], number>> = { dust: 90, snow: 170, rain: 240, embers: 110, sparks: 120, confetti: 150, bokeh: 34 };
const COLOR: Record<EffectItem['type'], string> = { dust: '#fff1d6', snow: '#ffffff', rain: '#cfe0f0', embers: '#ff8a3c', sparks: '#ffc35a', confetti: '', bokeh: '#ffd9a0', light_leak: '#ff7a2e', lens_flare: '#ffe9c4', light_sweep: '#ffffff', glow: '#ffdca8', flash: '#ffffff', progress_bar: '#ffffff' };

/**
 * One particle or light effect. `t` is seconds since it began. Everything is worked out from the item and the time,
 * with ordinary transparency, so the preview and the export draw exactly the same picture.
 */
export const EffectView: React.FC<{ item: EffectItem; width: number; height: number; t: number }> = ({ item: e, width: W, height: H, t }) => {
  const S = Math.min(W, H), time = t * e.speed, colour = e.color ?? COLOR[e.type], edge = Math.min(0.5, e.duration * 0.2), show = e.type === 'sparks' || e.type === 'flash' || e.type === 'light_sweep' ? 1 : smooth(t / edge) * smooth((e.duration - t) / edge);
  const r = (i: number, k: string) => random(`${e.id}${k}${i}`), id = `fx-${e.id}`;
  if (e.type === 'progress_bar') { const h = Math.max(2, S * 0.012 * e.size), y = clamp(e.y, 0, 1) * H - h / 2; return <div style={full} data-item={e.id}><div style={{ position: 'absolute', left: 0, top: y, width: W, height: h, background: rgba(colour, 0.25) }} /><div style={{ position: 'absolute', left: 0, top: y, width: W * clamp(t / e.duration), height: h, background: colour }} /></div>; }
  if (e.type === 'flash') { const u = clamp(t / Math.min(e.duration, 0.6 / e.speed)); return <div style={{ ...full, background: colour, opacity: (u < 0.12 ? u / 0.12 : (1 - (u - 0.12) / 0.88) ** 2) * (0.35 + e.amount * 0.65) }} />; }
  if (e.type === 'glow') { const p = 0.92 + 0.08 * Math.sin(time * 1.6); return <div style={{ ...full, background: `radial-gradient(circle ${S * 0.75 * e.size}px at ${e.x * 100}% ${e.y * 100}%, ${rgba(colour, 0.75 * e.amount * show * p)}, ${rgba(colour, 0.22 * e.amount * show * p)} 45%, ${rgba(colour, 0)} 100%)` }} />; }
  if (e.type === 'light_sweep') {
    const dur = Math.min(e.duration, 1.2 / e.speed), u = smooth(t / dur), x = -0.35 + 1.7 * u, w = 0.16 * e.size; if (t > dur) return null;
    const at = (k: number) => `${((x + k * w) * 100).toFixed(3)}%`;
    return <div style={{ ...full, background: `linear-gradient(110deg, ${rgba(colour, 0)} ${at(-1)}, ${rgba(colour, 0.3 * e.amount)} ${at(-0.35)}, ${rgba(colour, 0.95 * e.amount)} ${at(0)}, ${rgba(colour, 0.3 * e.amount)} ${at(0.35)}, ${rgba(colour, 0)} ${at(1)})` }} />;
  }
  if (e.type === 'light_leak') {
    const blob = (k: number, c: string, a: number) => { const x = 0.5 + 0.62 * Math.sin(time * 0.35 + r(k, 'a') * 6.3), y = 0.5 + 0.6 * Math.cos(time * 0.27 + r(k, 'b') * 6.3); return `radial-gradient(ellipse ${W * 0.62 * e.size}px ${H * 0.55 * e.size}px at ${(x * 100).toFixed(3)}% ${(y * 100).toFixed(3)}%, ${rgba(c, a * e.amount * show)}, ${rgba(c, 0)} 100%)`; };
    return <div style={{ ...full, backgroundImage: [blob(0, colour, 0.7), blob(1, e.color ?? '#ffb347', 0.5), blob(2, e.color ?? '#ff4d5e', 0.4)].join(',') }} />;
  }
  if (e.type === 'lens_flare') {
    const x = (e.x + Math.sin(time * 0.3) * 0.03) * W, y = (e.y + Math.cos(time * 0.24) * 0.015) * H, cx = W / 2, cy = H / 2, a = e.amount * show, k = e.size;
    const ghost = (f: number, rad: number, c: string, o: number) => <circle key={f} cx={x + (cx - x) * f} cy={y + (cy - y) * f} r={rad * S * k} fill={c} opacity={o * a} />;
    return <svg style={full} viewBox={`0 0 ${W} ${H}`}><defs><radialGradient id={id}><stop offset="0" stopColor="#fff" stopOpacity={1} /><stop offset="0.12" stopColor={colour} stopOpacity={0.85} /><stop offset="0.45" stopColor={colour} stopOpacity={0.18} /><stop offset="1" stopColor={colour} stopOpacity={0} /></radialGradient></defs>
      <circle cx={x} cy={y} r={S * 0.42 * k} fill={`url(#${id})`} opacity={a} /><ellipse cx={x} cy={y} rx={W * 0.6 * k} ry={S * 0.006 * k} fill={`url(#${id})`} opacity={a * 0.9} />
      {ghost(0.6, 0.03, '#9fd8ff', 0.18)}{ghost(1.15, 0.055, '#ffb37a', 0.14)}{ghost(1.5, 0.022, '#c7ffd8', 0.2)}{ghost(1.9, 0.085, '#a9b8ff', 0.1)}</svg>;
  }
  const n = Math.round((COUNT[e.type] ?? 80) * (0.12 + e.amount * 1.3)), parts: React.ReactNode[] = [];
  for (let i = 0; i < n; i++) {
    const a = r(i, 'x'), b = r(i, 'y'), c = r(i, 's'), d = r(i, 'v'), ph = r(i, 'p') * 6.283;
    if (e.type === 'dust') {
      const x = mod(a + Math.sin(time * (0.15 + d * 0.2) + ph) * 0.04 + time * 0.008 * (c - 0.3), 1), y = mod(b - time * (0.006 + d * 0.014), 1), o = (0.25 + 0.55 * c) * (0.6 + 0.4 * Math.sin(time * (0.8 + d) + ph)) * show;
      parts.push(<circle key={i} cx={x * W} cy={y * H} r={S * (0.003 + c * c * 0.009) * e.size} fill={`url(#${id})`} opacity={o} />);
    } else if (e.type === 'snow') {
      const x = mod(a + Math.sin(time * (0.4 + d * 0.5) + ph) * 0.03, 1.1) - 0.05, y = mod(b + time * (0.05 + c * 0.1), 1.1) - 0.05;
      parts.push(<circle key={i} cx={x * W} cy={y * H} r={S * (0.002 + c * c * 0.0075) * e.size} fill={`url(#${id})`} opacity={(0.45 + 0.5 * c) * show} />);
    } else if (e.type === 'rain') {
      const l = H * (0.04 + c * 0.05) * e.size, y = (mod(b + time * (0.9 + d * 0.7), 1.2) - 0.1) * H, x = mod(a - y / H * 0.05, 1) * W;
      parts.push(<line key={i} x1={x} y1={y} x2={x - l * 0.09} y2={y + l} stroke={colour} strokeWidth={Math.max(0.6, S * 0.0011 * (0.6 + c) * e.size)} strokeLinecap="round" opacity={(0.12 + 0.33 * c) * show} />);
    } else if (e.type === 'embers') {
      const life = 2.5 + d * 3, k = mod(time / life + b, 1), x = a + Math.sin(time * (0.8 + d) + ph) * 0.03 + (c - 0.5) * 0.1 * k, y = 1.03 - k * (0.5 + c * 0.6), glow = (0.6 + 0.4 * Math.sin(time * 9 * (0.5 + d) + ph));
      parts.push(<circle key={i} cx={x * W} cy={y * H} r={S * (0.0026 + c * 0.007) * e.size * (1 - k * 0.5)} fill={`url(#${id})`} opacity={smooth(k * 8) * (1 - k) * glow * show} />);
    } else if (e.type === 'sparks') {
      const life = 0.5 + d * 0.9, k = time / life; if (k >= 1) continue;
      const ang = a * 6.283, v = (0.25 + c * 0.75) * S * 0.75 * e.size, at = (u: number) => { const s = u * life, f = (1 - Math.exp(-2.6 * s)) / 2.6; return [e.x * W + Math.cos(ang) * v * f * 2, e.y * H + Math.sin(ang) * v * f * 2 + 0.55 * S * s * s]; }, [x1, y1] = at(Math.max(0, k - 0.09)), [x2, y2] = at(k);
      parts.push(<line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={k < 0.25 ? '#fff6df' : colour} strokeWidth={S * 0.0035 * (0.5 + b) * e.size * (1 - k * 0.6)} strokeLinecap="round" opacity={(1 - k) ** 0.7} />);
    } else if (e.type === 'confetti') {
      const y = mod(b + time * (0.12 + d * 0.13), 1.15) - 0.08, x = mod(a + Math.sin(time * (0.9 + d) + ph) * 0.035, 1), w = S * (0.008 + c * 0.009) * e.size, flip = Math.cos(time * (3 + d * 4) + ph);
      parts.push(<rect key={i} x={-w / 2} y={-w * 0.32} width={w} height={w * 0.64} fill={e.color ?? PAPER[i % PAPER.length]} opacity={show} transform={`translate(${x * W} ${y * H}) rotate(${(time * 90 * (d - 0.5) * 2 + ph * 57.3).toFixed(2)}) scale(1 ${(Math.abs(flip) < 0.08 ? 0.08 : flip).toFixed(3)})`} />);
    } else {
      const x = mod(a + time * 0.012 * (d - 0.5) * 2, 1.2) - 0.1, y = mod(b - time * 0.01 * (0.4 + c), 1.2) - 0.1, o = (0.1 + 0.22 * c) * (0.65 + 0.35 * Math.sin(time * (0.5 + d * 0.7) + ph)) * show;
      parts.push(<circle key={i} cx={x * W} cy={y * H} r={S * (0.025 + c * 0.06) * e.size} fill={colour} stroke={colour} strokeWidth={S * 0.002} strokeOpacity={0.8} opacity={o} />);
    }
  }
  return <svg style={full} viewBox={`0 0 ${W} ${H}`}><defs><radialGradient id={id}><stop offset="0" stopColor={colour} stopOpacity={1} /><stop offset="0.45" stopColor={colour} stopOpacity={0.7} /><stop offset="1" stopColor={colour} stopOpacity={0} /></radialGradient></defs>{parts}</svg>;
};

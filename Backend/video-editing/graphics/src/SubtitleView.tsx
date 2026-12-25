import type { PlacedCue, Subtitles } from '@ave/shared';
import React from 'react';
import { family, weightFor } from './fonts';

/** A subtitle line with word `active` spoken (-1 for none). Has no motion of its own, so the renderer draws each state once. */
export const SubtitleView: React.FC<{ sub: Omit<Subtitles, 'cues'>; cue: PlacedCue; active: number; width: number; height: number }> = ({ sub, cue, active, width, height }) => {
  const size = sub.size * Math.min(width, height);
  const up = (s: string) => (sub.uppercase || sub.style === 'bold_pop' ? s.toUpperCase() : s);
  const word = cue.words.length > 0 && (sub.style === 'karaoke' || sub.style === 'bold_pop');
  const outline = `${size * 0.045}px`;
  const stroke = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]].map(([x, y]) => `calc(${outline} * ${x}) calc(${outline} * ${y}) 0 #000`).join(',');
  return (
    <div style={{ position: 'absolute', left: '50%', top: sub.y * height, transform: 'translate(-50%,-50%)', width: 'max-content', maxWidth: width * 0.86, textAlign: 'center', fontFamily: family(sub.font), fontWeight: weightFor(sub.font, sub.style === 'bold_pop' ? 800 : 600), fontSize: sub.style === 'bold_pop' ? size * 1.25 : size, lineHeight: 1.3, color: sub.color,
      textShadow: sub.style === 'boxed' ? undefined : sub.style === 'bold_pop' ? `${stroke}, 0 ${size * 0.08}px ${size * 0.2}px rgba(0,0,0,.6)` : `0 0 ${size * 0.12}px rgba(0,0,0,.9), 0 ${size * 0.04}px ${size * 0.1}px rgba(0,0,0,.9)`,
      ...(sub.style === 'boxed' ? { background: 'rgba(0,0,0,0.78)', padding: '0.18em 0.55em', borderRadius: '0.2em' } : {}) }}>
      {word ? cue.words.map((w, i) => <span key={i} style={{ color: sub.style === 'karaoke' ? (i <= active ? sub.accent : sub.color) : i === active ? sub.accent : sub.color, display: 'inline-block', whiteSpace: 'pre', transform: sub.style === 'bold_pop' && i === active ? 'scale(1.12)' : undefined }}>{up(w.t)}{i < cue.words.length - 1 ? ' ' : ''}</span>) : up(cue.text)}
    </div>
  );
};
export const activeWord = (cue: PlacedCue, t: number) => { let k = -1; cue.words.forEach((w, i) => { if (t >= w.s - 0.001) k = i; }); return k; };

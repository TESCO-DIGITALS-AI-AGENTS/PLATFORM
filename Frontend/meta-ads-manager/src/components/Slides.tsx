import { Download } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../lib/app';
import { Button, Card, Select } from './ui';

type Slide = { role: string; headline: string; body: string };
const W = 1080, H = 1350, EDGE = 120, FONT = '"Hanken Grotesk Variable", "Segoe UI", "Nirmala UI", system-ui, sans-serif';
const LOOKS = { dark: ['Dark', '#111827', '#ffffff', '#fbbf24'], light: ['Light', '#faf7f2', '#1c1917', '#c2410c'], blue: ['Blue', '#1e3a8a', '#ffffff', '#93c5fd'], green: ['Green', '#064e3b', '#ffffff', '#6ee7b7'], sand: ['Yellow', '#fde68a', '#1c1917', '#9f1239'] } as const;
type Look = keyof typeof LOOKS;
function wrap(c: CanvasRenderingContext2D, text: string, width: number) {
  return text.split('\n').flatMap((p) => { const out: string[] = []; let line = ''; for (const w of p.split(/\s+/).filter(Boolean)) { const t = line ? `${line} ${w}` : w; if (line && c.measureText(t).width > width) { out.push(line); line = w; } else line = t; } return [...out, line]; });
}
/** Makes the type smaller until the text fits, but never below what can be read on a phone. */
function fit(c: CanvasRenderingContext2D, text: string, weight: number, size: number, least: number, height: number) {
  for (let s = size; ; s -= 4) { c.font = `${weight} ${s}px ${FONT}`; const l = wrap(c, text, W - EDGE * 2), high = l.length * s * 1.2; if (s <= least || (high <= height && l.every((x) => c.measureText(x).width <= W - EDGE * 2))) return { l, s, high }; }
}
function draw(el: HTMLCanvasElement, x: Slide, n: number, all: number, handle: string, look: Look) {
  const c = el.getContext('2d')!, [, back, ink, mark] = LOOKS[look], cover = x.role === 'cover'; c.fillStyle = back; c.fillRect(0, 0, W, H); c.textBaseline = 'top'; c.fillStyle = mark; c.fillRect(EDGE, EDGE, 96, 12);
  c.font = `600 34px ${FONT}`; c.textAlign = 'right'; c.fillText(`${n}/${all}`, W - EDGE, EDGE - 10); c.textAlign = 'left';
  const head = fit(c, x.headline, 800, cover ? 132 : 88, 48, cover ? 640 : 380), body = x.body ? fit(c, x.body, 500, cover ? 52 : 50, 34, H - EDGE * 2 - 160 - head.high) : null, gap = body ? 44 : 0;
  let y = Math.max(EDGE + 60, (H - head.high - gap - (body?.high ?? 0)) / 2);
  c.fillStyle = ink; c.font = `800 ${head.s}px ${FONT}`; for (const l of head.l) { c.fillText(l, EDGE, y); y += head.s * 1.2; } y += gap;
  if (body) { c.globalAlpha = 0.88; c.font = `500 ${body.s}px ${FONT}`; for (const l of body.l) { c.fillText(l, EDGE, y); y += body.s * 1.2; } c.globalAlpha = 1; }
  if (handle) { c.fillStyle = mark; c.font = `600 32px ${FONT}`; c.fillText(handle.startsWith('@') ? handle : `@${handle}`, EDGE, H - EDGE); }
}
/** The slides as 1080 by 1350 pictures, drawn in the browser. */
export function Slides({ slides, handle }: { slides: Slide[]; handle: string }) {
  const [look, set] = useState<Look>('dark'), [busy, setBusy] = useState(false), at = useRef<(HTMLCanvasElement | null)[]>([]), { fail, say } = useApp();
  useEffect(() => { let on = true; const paint = () => { if (on) slides.forEach((x, i) => { const el = at.current[i]; if (el) draw(el, x, i + 1, slides.length, handle, look); }); }; paint(); void Promise.all([document.fonts.load(`800 88px ${FONT}`), document.fonts.load(`500 50px ${FONT}`)]).then(paint, () => {}); return () => { on = false; }; }, [slides, handle, look]);
  const save = async (i: number) => { const blob = await new Promise<Blob | null>((ok) => at.current[i]!.toBlob(ok, 'image/png')); if (!blob) throw new Error('The picture could not be made. Try again.'); const a = document.createElement('a'), u = URL.createObjectURL(blob); a.href = u; a.download = `slide-${String(i + 1).padStart(2, '0')}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); };
  const all = async () => { setBusy(true); try { for (let i = 0; i < slides.length; i++) { await save(i); await new Promise((ok) => setTimeout(ok, 350)); } say('Slides downloaded. Your browser may ask once to allow several files.'); } catch (e) { fail(e); } finally { setBusy(false); } };
  return <Card title="Slides as pictures" note="1080 by 1350, ready to upload. They show the words as first written, so edits below do not change them." actions={<div className="flex flex-wrap gap-2"><Select aria-label="Colours" className="!w-auto" value={look} onChange={(e) => set(e.target.value as Look)}>{Object.entries(LOOKS).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</Select><Button kind="primary" busy={busy} onClick={all}><Download size={15} />Download all</Button></div>}>
    <ol className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">{slides.map((x, i) => <li key={i}><canvas ref={(el) => { at.current[i] = el; }} width={W} height={H} role="img" aria-label={`Slide ${i + 1}: ${x.headline}. ${x.body}`} className="w-full h-auto rounded-lg border border-line" /><Button small kind="quiet" onClick={() => save(i).catch(fail)}><Download size={14} />Slide {i + 1}</Button></li>)}</ol></Card>;
}

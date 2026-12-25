import { FORMATS, STYLES, TEMPLATES, resolveGrade, zGrade } from '@ave/shared';
import { useNavigate } from 'react-router-dom';
import { clock } from '../lib/api';
import { Button, Page } from '../lib/ui';
/** A swatch of the look: a neutral grey-to-skin ramp put through the real colour grade. */
export function Swatch({ grade, intensity }: { grade: any; intensity: number }) {
  const g = resolveGrade(zGrade.parse({ preset: grade, intensity })); const to = (c: [number, number, number]) => { const m = g.matrix.map((r) => r[0] * c[0] + r[1] * c[1] + r[2] * c[2] + (r[3] ?? 0)); return `rgb(${m.map((v, i) => { const k = g.curves[i], x = Math.min(1, Math.max(0, v)) * (k.length - 1), a = Math.floor(x); return Math.round((k[a] + ((k[a + 1] ?? k[a]) - k[a]) * (x - a)) * 255); }).join(' ')})`; };
  return <div aria-hidden className="flex h-2.5 overflow-hidden rounded-full">{([[0.1, 0.12, 0.16], [0.2, 0.32, 0.45], [0.35, 0.45, 0.3], [0.72, 0.5, 0.38], [0.85, 0.68, 0.55], [0.95, 0.93, 0.9]] as [number, number, number][]).map((c, i) => <span key={i} className="flex-1" style={{ background: to(c) }} />)}</div>;
}
export function Templates() {
  const go = useNavigate();
  return <Page title="Video Templates" text="Each template sets the format, length, style, titles and ending. Add footage and the first cut is made for you."><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{TEMPLATES.map((t) => { const f = FORMATS[t.format], s = STYLES.find((x) => x.id === t.styleId)!; return <article key={t.id} className="flex flex-col rounded-xl border border-line bg-panel p-5"><div className="mb-5 grid h-36 place-items-center rounded-lg bg-ink"><div className="grid place-items-center overflow-hidden rounded border border-line bg-raised px-1 text-center" style={{ aspectRatio: `${f.width}/${f.height}`, ...(f.width > f.height ? { width: '80%' } : { height: '88%' }) }}><span className="leading-tight" style={{ fontFamily: s.text.font, textTransform: s.text.uppercase ? 'uppercase' : undefined, fontSize: f.width > f.height ? 13 : 10 }}>{t.intro && !t.intro.includes('{') ? t.intro : t.name}</span></div></div><Swatch grade={s.grade} intensity={s.gradeIntensity} /><h2 className="mt-4 font-semibold">{t.name}</h2><p className="mt-1 flex-1 text-[13px] text-mute">{t.description}</p><p className="mt-3 mb-4 text-xs text-soft">{f.label}, {f.ratio}, {clock(t.duration)}</p><Button kind="main" onClick={() => go('/new', { state: { templateId: t.id } })}>Use template</Button></article>; })}</div></Page>;
}

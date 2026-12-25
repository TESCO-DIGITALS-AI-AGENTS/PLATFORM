import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { useState } from 'react';
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import clsx from 'clsx';
import { compact, day, num } from '../lib/api';
import { Button } from './ui';

/** Whether a change is good depends on the metric: a higher cost is worse, higher spend is neither. */
export function Delta({ now, prev, better }: { now?: number | null; prev?: number | null; better?: 'up' | 'down' }) {
  if (now === null || now === undefined || !prev) return <span className="text-soft text-xs">No earlier data</span>;
  const d = ((now - prev) / prev) * 100, flat = Math.abs(d) < 0.5, I = flat ? Minus : d > 0 ? ArrowUpRight : ArrowDownRight, good = better && !flat ? (d > 0) === (better === 'up') : null;
  return <span className={clsx('inline-flex items-center gap-0.5 text-xs font-medium', good === null ? 'text-soft' : good ? 'text-good' : 'text-bad')}><I size={14} />{Math.abs(d) >= 1000 ? 'over 1000' : Math.abs(d).toFixed(0)}%<span className="sr-only">{flat ? 'no change' : d > 0 ? 'up' : 'down'}{good === null ? '' : good ? ', better' : ', worse'}</span></span>;
}
/** The shape of a measure over the period. The number beside it carries the value. */
export function Spark({ values }: { values: (number | null)[] }) {
  const v = values.filter((x): x is number => x !== null); if (v.length < 3) return null;
  const lo = Math.min(...v), span = Math.max(...v) - lo, y = (n: number) => (span ? 27 - ((n - lo) / span) * 24 : 15), x = (i: number) => (i / (v.length - 1)) * 100;
  return <svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true" className="w-full h-9 mt-2"><path d={v.map((n, i) => `${i ? 'L' : 'M'}${x(i).toFixed(2)} ${y(n).toFixed(2)}`).join('')} fill="none" stroke="var(--s1)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" /></svg>;
}
export const Stat = ({ label, value, now, prev, better, hint }: { label: string; value: string; now?: number | null; prev?: number | null; better?: 'up' | 'down'; hint?: string }) => <div className="bg-card px-4 py-3.5 min-w-0"><div className="text-soft text-[13px]" title={hint}>{label}</div><div className="text-xl sm:text-[22px] font-semibold font-display truncate">{value}</div><Delta now={now} prev={prev} better={better} /></div>;

type Point = { date: string; value: number | null; prev?: number | null };
/** One measure over time, with the period before as a quieter line. */
export function Trend({ data, name, format, height = 260 }: { data: Point[]; name: string; format: (n: number | null | undefined) => string; height?: number }) {
  const [table, set] = useState(false), compare = data.some((d) => d.prev !== undefined && d.prev !== null);
  return (
    <div>
      <div className="flex items-center justify-between gap-3 mb-2 text-[13px]"><div className="flex gap-4 text-soft">{compare && <><span className="flex items-center gap-1.5"><i className="w-4 h-0.5" style={{ background: 'var(--s1)' }} />This period</span><span className="flex items-center gap-1.5"><i className="w-4 border-t-2 border-dashed" style={{ borderColor: 'var(--soft)' }} />Period before</span></>}</div><Button small kind="quiet" onClick={() => set(!table)}>{table ? 'Show chart' : 'Show table'}</Button></div>
      {table ? <div className="overflow-auto" style={{ maxHeight: height }}><table className="w-full text-[13px]"><thead><tr className="text-soft text-left"><th className="py-1">Date</th><th className="text-right">{name}</th>{compare && <th className="text-right">Period before</th>}</tr></thead><tbody>{data.map((d) => <tr key={d.date} className="border-t border-line"><td className="py-1.5">{day(d.date)}</td><td className="text-right">{format(d.value)}</td>{compare && <td className="text-right">{format(d.prev)}</td>}</tr>)}</tbody></table></div> : (
        <div style={{ height }} role="img" aria-label={`${name} by day`}><ResponsiveContainer width="100%" height="100%"><ComposedChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--grid)" /><XAxis dataKey="date" tickFormatter={(d) => day(d)} tick={{ fill: 'var(--soft)', fontSize: 12 }} axisLine={{ stroke: 'var(--line)' }} tickLine={false} minTickGap={28} /><YAxis tickFormatter={(n) => compact(n, 2)} tick={{ fill: 'var(--soft)', fontSize: 12 }} axisLine={false} tickLine={false} width={48} />
          <Tooltip cursor={{ stroke: 'var(--soft)', strokeWidth: 1 }} content={({ active, payload }) => { const p = payload?.[0]?.payload as Point | undefined; return active && p ? <div className="bg-card border border-line rounded-lg shadow-lg px-3 py-2 text-[13px]"><div className="text-soft">{day(p.date)}</div><div className="font-semibold">{format(p.value)}</div>{compare && <div className="text-soft">Before: {format(p.prev)}</div>}</div> : null; }} />
          <Area dataKey="value" stroke="none" fill="var(--s1)" fillOpacity={0.08} isAnimationActive={false} activeDot={false} />{compare && <Line dataKey="prev" stroke="var(--soft)" strokeOpacity={0.6} strokeDasharray="4 4" strokeWidth={2} dot={false} activeDot={false} isAnimationActive={false} />}<Line dataKey="value" stroke="var(--s1)" strokeWidth={2} dot={data.length === 1} activeDot={{ r: 5, stroke: 'var(--card)', strokeWidth: 2 }} isAnimationActive={false} />
        </ComposedChart></ResponsiveContainer></div>)}
    </div>
  );
}
/** Horizontal bars with their values written out, so no separate table is needed. */
export function Bars({ rows, format = (n) => num(n) }: { rows: { label: string; value: number; sub?: string }[]; format?: (n: number) => string }) {
  const max = Math.max(...rows.map((r) => r.value), 0);
  return <ul className="space-y-3">{rows.map((r, i) => <li key={`${r.label}${i}`} title={`${r.label}: ${format(r.value)}${r.sub ? `, ${r.sub}` : ''}`}><div className="flex justify-between gap-3 text-[13px] mb-1"><span className="truncate">{r.label}</span><span className="whitespace-nowrap"><b className="font-semibold">{format(r.value)}</b>{r.sub && <span className="text-soft"> · {r.sub}</span>}</span></div><div className="h-2 bg-sunk rounded-r"><div className="h-2 rounded-r" style={{ width: `${max ? Math.max((r.value / max) * 100, 0.5) : 0}%`, background: 'var(--s1)' }} /></div></li>)}</ul>;
}

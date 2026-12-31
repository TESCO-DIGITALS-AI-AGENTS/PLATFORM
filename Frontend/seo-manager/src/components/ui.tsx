import clsx from 'clsx';
import { AlertTriangle, CheckCircle2, Copy, Info, KeyRound, Loader2, PlugZap, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { ApiError } from '../lib/api';

export function Button({ kind = 'plain', busy, small, className, children, ...p }: ComponentProps<'button'> & { kind?: 'primary' | 'plain' | 'quiet' | 'danger'; busy?: boolean; small?: boolean }) {
  return <button type="button" {...p} disabled={p.disabled || busy} className={clsx('inline-flex items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed', small ? 'min-h-8 px-2.5 text-[13px]' : 'min-h-9 px-3.5', { primary: 'bg-accent text-on-accent shadow-card hover:brightness-110', plain: 'bg-card shadow-card border border-line hover:bg-sunk', quiet: 'text-soft hover:bg-sunk hover:text-fg', danger: 'bg-bad-bg text-bad hover:opacity-85' }[kind], className)}>{busy && <Loader2 size={15} className="animate-spin" />}{children}</button>;
}
export const Card = ({ title, note, actions, children, className }: { title?: ReactNode; note?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string }) => (
  <section className={clsx('bg-card border border-line rounded-xl shadow-card p-4 sm:p-5 min-w-0', className)}>
    {(title || actions) && <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 mb-4"><div className="min-w-0">{title && <h2 className="text-[15px]">{title}</h2>}{note && <p className="text-soft text-[13px]">{note}</p>}</div>{actions && <div className="flex flex-wrap gap-2">{actions}</div>}</header>}
    {children}
  </section>
);
export const Page = ({ title, note, actions, children }: { title: string; note?: ReactNode; actions?: ReactNode; children: ReactNode }) => (
  <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-6 lg:py-7 space-y-5"><header className="flex flex-wrap items-end justify-between gap-3"><div className="min-w-0"><h1 className="text-2xl leading-tight">{title}</h1>{note && <p className="text-soft max-w-2xl mt-1">{note}</p>}</div>{actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}</header>{children}</div>
);
const box = 'w-full rounded-lg border border-line bg-card px-3 py-2 text-fg placeholder:text-soft/70 disabled:opacity-60';
export const Input = ({ className, ...p }: ComponentProps<'input'>) => <input {...p} className={clsx(box, 'min-h-9 py-1.5', className)} />;
export const Textarea = ({ className, ...p }: ComponentProps<'textarea'>) => <textarea rows={3} {...p} className={clsx(box, 'resize-y', className)} />;
export const Select = ({ className, ...p }: ComponentProps<'select'>) => <select {...p} className={clsx(box, 'min-h-9 py-1.5', className)} />;
export const Field = ({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) => <label className={clsx('block min-w-0', className)}><span className="block font-medium mb-1 text-[13px]">{label}</span>{children}{hint && <span className="block text-soft text-xs mt-1">{hint}</span>}</label>;
export const Check = ({ label, hint, ...p }: ComponentProps<'input'> & { label: ReactNode; hint?: ReactNode }) => <label className="flex items-start gap-2.5"><input type="checkbox" {...p} className="mt-0.5" /><span>{label}{hint && <span className="block text-soft text-xs">{hint}</span>}</span></label>;
export const Badge = ({ tone = 'plain', children }: { tone?: 'plain' | 'good' | 'warn' | 'bad' | 'accent'; children: ReactNode }) => <span className={clsx('inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap', { plain: 'bg-sunk text-soft', good: 'bg-good-bg text-good', warn: 'bg-warn-bg text-warn', bad: 'bg-bad-bg text-bad', accent: 'bg-accent-bg text-accent' }[tone])}>{children}</span>;
export function Tabs<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: [T, ReactNode][]; label: string }) {
  return <div role="group" aria-label={label} className="inline-flex max-w-full overflow-x-auto rounded-lg bg-sunk p-1 gap-1">{items.map(([k, t]) => <button key={k} type="button" aria-pressed={k === value} onClick={() => onChange(k)} className={clsx('px-3 min-h-8 rounded-md whitespace-nowrap text-[13px] font-medium', k === value ? 'bg-card shadow-sm' : 'text-soft hover:text-fg')}>{t}</button>)}</div>;
}
export const Note = ({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'bad' | 'good'; children: ReactNode }) => { const I = { info: Info, warn: AlertTriangle, bad: AlertTriangle, good: CheckCircle2 }[tone]; return <div role={tone === 'bad' ? 'alert' : undefined} className={clsx('flex gap-2.5 rounded-lg px-3 py-2.5', { info: 'bg-accent-bg', warn: 'bg-warn-bg text-warn', bad: 'bg-bad-bg text-bad', good: 'bg-good-bg text-good' }[tone])}><I size={17} className="flex-none mt-0.5" /><div className="min-w-0 break-words">{children}</div></div>; };
export const Empty = ({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) => <div className="text-center py-10 px-4 flex flex-col items-center gap-2">{icon && <div className="text-accent bg-accent-bg rounded-xl w-12 h-12 grid place-items-center mb-1 [&>svg]:w-6 [&>svg]:h-6">{icon}</div>}<h3 className="text-base">{title}</h3>{children && <p className="text-soft max-w-md">{children}</p>}{action && <div className="mt-2">{action}</div>}</div>;
/** Says what is wrong and offers the one step that fixes it. */
export function Problem({ error, retry }: { error: ApiError | Error; retry?: () => void }) {
  const code = (error as ApiError).code ?? '', link = 'inline-flex items-center gap-2 rounded-lg bg-accent text-on-accent font-medium min-h-10 px-4', connect = ['GOOGLE_NOT_CONNECTED', 'GOOGLE_TOKEN', 'GOOGLE_APP_MISSING', 'NO_GSC', 'NO_GA4'].includes(code);
  if (connect) return <div className="bg-card border border-line rounded-xl"><Empty icon={<PlugZap size={28} />} title={code === 'NO_GSC' || code === 'NO_GA4' ? 'Choose a property' : 'Connect Google'} action={<Link to="/settings" className={link}>Open Settings</Link>}>{error.message} These figures come only from your own Google account, so nothing is shown until then.</Empty></div>;
  if (['AI_NOT_READY', 'AI_KEY', 'NO_DFS', 'NO_PLACES'].includes(code)) return <div className="bg-card border border-line rounded-xl"><Empty icon={<KeyRound size={28} />} title="An API key is needed">{error.message}</Empty></div>;
  return <Note tone="bad">{error.message}{retry && <button type="button" onClick={retry} className="ml-2 underline font-medium">Try again</button>}</Note>;
}
export const Loading = ({ rows = 4 }: { rows?: number }) => <div aria-busy="true" aria-label="Loading" className="space-y-3">{Array.from({ length: rows }, (_, i) => <div key={i} className="h-12 rounded-lg bg-sunk animate-pulse" />)}</div>;
export const Working = ({ children }: { children: ReactNode }) => <div role="status" className="flex items-center gap-3 text-soft py-6 justify-center"><Loader2 size={18} className="animate-spin" />{children}</div>;
export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { if (e.target !== ref.current) return; e.preventDefault(); onClose(); }} className={clsx('m-auto w-[calc(100vw-24px)] rounded-2xl bg-card text-fg border border-line p-0 backdrop:bg-black/50', wide ? 'max-w-4xl' : 'max-w-lg')}>
      <div className="flex flex-col max-h-[calc(100dvh-44px)]">
        <header className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-line"><h2 id={id} className="text-lg min-w-0 break-words">{title}</h2><Button kind="quiet" small aria-label="Close" onClick={onClose}><X size={18} /></Button></header>
        <div className="px-5 py-4 overflow-y-auto space-y-4">{children}</div>
        {footer && <footer className="flex flex-wrap justify-end gap-2 px-5 py-3.5 border-t border-line">{footer}</footer>}
      </div>
    </dialog>
  );
}
export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, set] = useState(false);
  return <Button small kind="quiet" onClick={() => navigator.clipboard.writeText(text).then(() => { set(true); setTimeout(() => set(false), 1500); })}><Copy size={14} />{done ? 'Copied' : label}</Button>;
}
export type Col<T> = { key: string; label: string; num?: boolean; sort?: (r: T) => number | string | null | undefined; cell: (r: T) => ReactNode };
export function Table<T>({ rows, cols, id, caption, start }: { rows: T[]; cols: Col<T>[]; id: (r: T) => string; caption: string; start?: string }) {
  const [by, set] = useState<{ key: string; up: boolean } | null>(start ? { key: start, up: false } : null), c = cols.find((x) => x.key === by?.key);
  const list = c?.sort ? [...rows].sort((a, b) => { const x = c.sort!(a), y = c.sort!(b); if (x === null || x === undefined) return 1; if (y === null || y === undefined) return -1; return (typeof x === 'string' ? x.localeCompare(String(y)) : x - (y as number)) * (by!.up ? 1 : -1); }) : rows;
  return (
    <div className="overflow-x-auto -mx-4 sm:-mx-5"><table className="w-full border-collapse text-[13px]"><caption className="sr-only">{caption}</caption>
      <thead><tr>{cols.map((x) => <th key={x.key} scope="col" aria-sort={by?.key === x.key ? (by.up ? 'ascending' : 'descending') : undefined} className={clsx('text-soft font-medium text-xs py-2 px-2 first:pl-4 sm:first:pl-5 last:pr-4 sm:last:pr-5 bg-sunk/60 border-y border-line whitespace-nowrap', x.num ? 'text-right' : 'text-left')}>{x.sort ? <button type="button" className="hover:text-fg font-medium" onClick={() => set({ key: x.key, up: by?.key === x.key ? !by.up : !x.num })}>{x.label}{by?.key === x.key ? (by.up ? ' ↑' : ' ↓') : ''}</button> : x.label}</th>)}</tr></thead>
      <tbody>{list.map((r) => <tr key={id(r)} className="hover:bg-sunk/50 last:[&>td]:border-b-0">{cols.map((x) => <td key={x.key} className={clsx('py-3 px-2 first:pl-4 sm:first:pl-5 last:pr-4 sm:last:pr-5 border-b border-line align-middle', x.num ? 'text-right whitespace-nowrap' : 'text-left')}>{x.cell(r)}</td>)}</tr>)}</tbody>
    </table></div>
  );
}

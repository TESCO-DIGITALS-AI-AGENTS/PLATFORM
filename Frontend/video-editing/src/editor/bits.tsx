import type { OpCall } from '@ave/shared';
import type { ReactNode } from 'react';
import { nice } from '../pages/Brand';
import { useEditor } from './state';

/** Small pieces every tool panel uses. */
export const Group = ({ title, children }: { title: string; children: ReactNode }) => <section className="space-y-3 border-b border-line px-4 py-4 last:border-0"><h3 className="text-[13px] font-semibold break-words">{title}</h3>{children}</section>;
export const opts = <T extends string>(l: readonly T[]) => l.map((v) => ({ value: v, label: nice(v) }));
export const pc = (v: number) => `${Math.round(v * 100)}%`, sec = (v: number) => `${v.toFixed(1)}s`;
export const run = (...ops: OpCall[]) => useEditor.getState().run(ops), live = (o: OpCall) => useEditor.getState().live(o);
export const num = (v: string) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

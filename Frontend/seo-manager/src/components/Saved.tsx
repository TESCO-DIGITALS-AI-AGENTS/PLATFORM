import { useEffect, useState } from 'react';
import { api, useApi, when } from '../lib/api';
import { useApp } from '../lib/app';
import { Card } from './ui';
export type SavedItem = { _id: string; title: string; createdAt: string; input: any; output: any };
/** Earlier results of one kind. The newest opens by itself. */
export function useSaved(kind: string) {
  const { path, fail } = useApp(), list = useApi<SavedItem[]>(`${path}/saved/${kind}`), [item, set] = useState<SavedItem | null>(null);
  const open = (id: string) => api<SavedItem>(`${path}/saved/${kind}/${id}`).then(set, fail), first = list.data?.[0]?._id;
  useEffect(() => { if (first && !item) void open(first); }, [first]);
  return { item, show: (x: SavedItem) => { set(x); list.reload(); }, history: list.data && list.data.length > 1 ? <Card title="Earlier results"><ul className="divide-y divide-line">{list.data.map((x) => <li key={x._id}><button type="button" className={`w-full text-left py-2 flex justify-between gap-3 hover:underline ${x._id === item?._id ? 'font-semibold' : ''}`} onClick={() => open(x._id)}><span className="truncate">{x.title}</span><span className="text-soft flex-none">{when(x.createdAt)}</span></button></li>)}</ul></Card> : null };
}
export const Bullets = ({ title, items }: { title: string; items?: string[] }) => (items?.length ? <div><h3 className="mb-1.5">{title}</h3><ul className="list-disc pl-5 space-y-1">{items.map((x, i) => <li key={i}>{x}</li>)}</ul></div> : null);
export const Score = ({ value, label, note }: { value?: number | null; label: string; note?: string }) => { const tone = value === null || value === undefined ? 'var(--soft)' : value >= 90 ? 'var(--good)' : value >= 50 ? 'var(--warn)' : 'var(--bad)'; return <div className="flex items-center gap-3"><svg viewBox="0 0 44 44" className="w-14 h-14 flex-none" role="img" aria-label={`${label}: ${value ?? 'no result'}`}><circle cx="22" cy="22" r="18" fill="none" stroke="var(--sunk)" strokeWidth="5" /><circle cx="22" cy="22" r="18" fill="none" stroke={tone} strokeWidth="5" strokeLinecap="round" strokeDasharray={`${((value ?? 0) / 100) * 113} 113`} transform="rotate(-90 22 22)" /><text x="22" y="26.5" textAnchor="middle" fontSize="13" fontWeight="600" fill="var(--fg)">{value ?? '–'}</text></svg><div><div className="font-medium">{label}</div>{note && <div className="text-soft text-xs">{note}</div>}</div></div>; };

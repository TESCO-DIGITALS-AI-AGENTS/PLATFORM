import { useCallback, useEffect, useRef, useState } from 'react';

/** Empty when this server also serves the pages. On Vercel each agent lives under its own path. */
export const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
export class ApiError extends Error { constructor(message: string, public status: number, public code?: string) { super(message); } }
export async function api<T = any>(path: string, o: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const file = o.body instanceof Blob;
  let r: Response;
  try { r = await fetch(`${BASE}/api${path}`, { method: o.method ?? (o.body === undefined ? 'GET' : 'POST'), signal: o.signal, headers: o.body === undefined || file ? {} : { 'Content-Type': 'application/json' }, body: o.body === undefined ? undefined : file ? (o.body as Blob) : JSON.stringify(o.body) }); }
  catch (e) { if ((e as Error).name === 'AbortError') throw e; throw new ApiError('The app server is not answering. Check that it is still running.', 0); }
  let j = await r.json().catch(() => null), status = r.status;
  if (j?.late === true) { status = j.status; j = j.body; }
  if (status >= 400) { if (status === 401 && !path.startsWith('/auth')) window.dispatchEvent(new Event('signed-out')); throw new ApiError(j?.error ?? 'Something went wrong. Try again.', status, j?.code); }
  return j as T;
}
/** Loads data and keeps the previous answer on screen while a new one is on its way. */
export function useApi<T = any>(path: string | null) {
  const [s, set] = useState<{ data?: T; error?: ApiError; loading: boolean }>({ loading: path !== null }), [n, again] = useState(0), last = useRef(path);
  useEffect(() => {
    if (path === null) { set({ loading: false }); return; }
    const c = new AbortController(), same = last.current?.split('?')[0] === path.split('?')[0]; last.current = path;
    set((p) => ({ data: same ? p.data : undefined, loading: true }));
    api<T>(path, { signal: c.signal }).then((data) => set({ data, loading: false }), (error) => { if (!c.signal.aborted) set({ error, loading: false }); });
    return () => c.abort();
  }, [path, n]);
  return { ...s, reload: useCallback(() => again((x) => x + 1), []), setData: (data: T) => set({ data, loading: false }) };
}
export const qs = (o: Record<string, string | undefined>) => { const p = new URLSearchParams(Object.entries(o).filter((e): e is [string, string] => Boolean(e[1]))).toString(); return p ? `?${p}` : ''; };
const DASH = '–';
export const num = (n?: number | null, d = 0) => (n === null || n === undefined ? DASH : n.toLocaleString('en-IN', { maximumFractionDigits: d }));
export const compact = (n: number, digits = 1) => new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: digits }).format(n);
export const cash = (n: number | null | undefined, cur = 'INR', short = false) => (n === null || n === undefined ? DASH : new Intl.NumberFormat('en-IN', { style: 'currency', currency: cur, ...(short ? { notation: 'compact' as const, maximumFractionDigits: 1 } : { maximumFractionDigits: n >= 1000 ? 0 : 2, minimumFractionDigits: n >= 1000 || Number.isInteger(Math.round(n * 100) / 100) ? 0 : 2 }) }).format(n));
export const pct = (n?: number | null) => (n === null || n === undefined ? DASH : `${n.toFixed(2)}%`);
export const day = (s?: string | null, year = false) => (s ? new Date(s.length === 10 ? `${s}T00:00:00` : s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) }) : DASH);
export const when = (s?: string | null) => (s ? new Date(s).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : DASH);
export const nice = (s?: string | null) => (s ? s.replace(/^OUTCOME_/, '').toLowerCase().replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) : '');
export const PRESET_LABELS: Record<string, string> = { today: 'Today', yesterday: 'Yesterday', last_7d: 'Last 7 days', last_14d: 'Last 14 days', last_30d: 'Last 30 days', this_week: 'This week', last_week: 'Last week', this_month: 'This month', last_month: 'Last month' };

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Review, type ActionItem } from '../components/Review';
import { Note } from '../components/ui';
import { api, ApiError } from './api';

export type Settings = { mode: 'manual' | 'assistant' | 'automation'; limits: { maxDailyTotal: number; maxChangePct: number; maxActionsPerDay: number; minSpend: number }; allow: { pause: boolean; decrease: boolean; increase: boolean }; reports: { daily: boolean; weekly: boolean; monthly: boolean } };
type Named = { id: string; name: string };
export type Status = {
  meta: { appReady: boolean; redirectUri: string; version: string; connected: boolean; status?: string; reason?: string; name?: string; expiresAt?: string; scopes?: string[]; missing?: string[]; business?: Named | null; account?: (Named & { currency: string; timezone: string; status: number }) | null; page?: Named | null; instagram?: { id: string; username: string } | null; pixel?: Named | null };
  claude: { ready: boolean; model: string }; images: { ready: boolean; model: string }; settings: Settings; pending: number;
};
type Ctx = {
  status: Status | null; refresh: () => Promise<void>; say: (text: string, tone?: 'good' | 'bad') => void; fail: (e: unknown) => void;
  /** Prepares a change and shows its preview. Nothing reaches Meta before the user approves it there. */
  propose: (op: string, params: unknown, done?: (a: ActionItem) => void) => Promise<void>; review: (a: ActionItem, done?: (a: ActionItem) => void) => void;
};
const C = createContext<Ctx>(null!);
export const useApp = () => useContext(C);
export function AppProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status | null>(null), [toasts, setToasts] = useState<{ id: number; text: string; tone: 'good' | 'bad' }[]>([]), [open, setOpen] = useState<{ a: ActionItem; done?: (a: ActionItem) => void } | null>(null);
  const say = useCallback((text: string, tone: 'good' | 'bad' = 'good') => { const id = Date.now() + Math.random(); setToasts((t) => [...t.slice(-2), { id, text, tone }]); setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'bad' ? 9000 : 4500); }, []);
  const fail = useCallback((e: unknown) => say(e instanceof ApiError ? e.message : 'Something went wrong. Try again.', 'bad'), [say]);
  const refresh = useCallback(async () => { setStatus(await api<Status>('/status')); }, []);
  useEffect(() => {
    refresh().catch(fail);
    const t = setInterval(() => { if (!document.hidden) api<{ count: number }>('/pending').then(({ count }) => setStatus((s) => s && { ...s, pending: count }), () => {}); }, 60e3); return () => clearInterval(t);
  }, [refresh, fail]);
  const review = useCallback((a: ActionItem, done?: (a: ActionItem) => void) => setOpen({ a, done }), []);
  const propose = useCallback(async (op: string, params: unknown, done?: (a: ActionItem) => void) => { try { review(await api<ActionItem>('/actions', { body: { op, params } }), done); } catch (e) { fail(e); } }, [review, fail]);
  return <C.Provider value={{ status, refresh, say, fail, propose, review }}>{children}
    {open && <Review key={open.a._id} action={open.a} onClose={() => { setOpen(null); refresh().catch(() => {}); }} onDone={(a) => { open.done?.(a); refresh().catch(() => {}); }} />}
    <div aria-live="polite" className="fixed z-50 bottom-4 right-4 left-4 sm:left-auto sm:w-96 space-y-2 pointer-events-none">{toasts.map((t) => <div key={t.id} className="shadow-lg rounded-lg"><Note tone={t.tone}>{t.text}</Note></div>)}</div>
  </C.Provider>;
}

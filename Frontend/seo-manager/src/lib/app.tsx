import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Note } from '../components/ui';
import { api, ApiError } from './api';
export type Site = { _id: string; url: string; name: string; country: string; language: string; gsc?: string; ga4?: { id?: string; name?: string }; business?: Record<'name' | 'address' | 'phone' | 'category' | 'area', string | undefined>; auto: { audit: boolean; rankings: boolean; speed: boolean; report: boolean } };
export type Status = { google: { appReady: boolean; keyReady: boolean; redirectUri: string; connected: boolean; status?: string; reason?: string; search: boolean; analytics: boolean }; claude: { ready: boolean; model: string }; market: { ready: boolean }; countries: Record<string, string>; sites: Site[] };
type Ctx = { status: Status | null; site: Site; path: string; pick: (id: string) => void; refresh: () => Promise<void>; say: (t: string, tone?: 'good' | 'bad') => void; fail: (e: unknown) => void };
const C = createContext<Ctx>(null!);
export const useApp = () => useContext(C);
/** Inside the TESCO DIGITALS platform, sign-in and downloads that cannot run in a frame open in their own tab. */
export const framed = window.self !== window.top;
export function AppProvider({ children }: { children: (ready: boolean, sites: number) => ReactNode }) {
  const [status, setStatus] = useState<Status | null>(null), [id, setId] = useState(localStorage.getItem('site') ?? ''), [toasts, setToasts] = useState<{ id: number; text: string; tone: 'good' | 'bad' }[]>([]);
  const say = useCallback((text: string, tone: 'good' | 'bad' = 'good') => { const k = Date.now() + Math.random(); setToasts((t) => [...t.slice(-2), { id: k, text, tone }]); setTimeout(() => setToasts((t) => t.filter((x) => x.id !== k)), tone === 'bad' ? 9000 : 4500); }, []);
  const fail = useCallback((e: unknown) => say(e instanceof ApiError ? e.message : 'Something went wrong. Try again.', 'bad'), [say]), refresh = useCallback(async () => setStatus(await api<Status>('/status')), []);
  useEffect(() => { refresh().catch(fail); const back = () => { if (!document.hidden) refresh().catch(() => {}); }; document.addEventListener('visibilitychange', back); return () => document.removeEventListener('visibilitychange', back); }, [refresh, fail]);
  const site = (status?.sites.find((s) => s._id === id) ?? status?.sites[0])!;
  return <C.Provider value={{ status, site, path: site ? `/sites/${site._id}` : '', pick: (x) => { localStorage.setItem('site', x); setId(x); }, refresh, say, fail }}>{children(!!status, status?.sites.length ?? 0)}
    <div aria-live="polite" className="fixed z-50 bottom-4 right-4 left-4 sm:left-auto sm:w-96 space-y-2 pointer-events-none">{toasts.map((t) => <div key={t.id} className="shadow-lg rounded-lg"><Note tone={t.tone}>{t.text}</Note></div>)}</div></C.Provider>;
}
/** Runs one action with a busy flag, and shows what went wrong. */
export function useAction() { const [busy, set] = useState(''), { fail } = useApp(); return { busy, run: async (name: string, job: () => Promise<unknown>) => { set(name); try { await job(); } catch (e) { fail(e); } finally { set(''); } } }; }

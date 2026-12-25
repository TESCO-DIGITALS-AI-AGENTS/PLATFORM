import type { Asset, ServerEvent } from '@ave/shared';
import { create } from 'zustand';
import { BASE, type Job, type Me, call, whenSignedOut } from './api';

export interface UploadItem { id: string; name: string; size: number; sent: number; projectId: string | null; state: 'sending' | 'waiting' | 'failed' | 'done'; error?: string; file: File; role: string; serverId?: string }
interface App {
  me: Me | null; ready: boolean; online: boolean; uploads: UploadItem[]; library: Asset[] | null; jobs: Job[] | null; toasts: { id: number; text: string; kind: 'info' | 'bad' }[];
  load: () => Promise<void>; setMe: (m: Me | null) => void; toast: (text: string, kind?: 'info' | 'bad') => void; loadLibrary: () => Promise<void>; loadJobs: () => Promise<void>;
}
let toastId = 0;
export const useApp = create<App>((set, get) => ({
  me: null, ready: false, online: true, uploads: [], library: null, jobs: null, toasts: [],
  load: async () => { try { set({ me: (await call('GET', '/auth/me')).user, ready: true }); void connect(); } catch { set({ me: null, ready: true }); } },
  setMe: (me) => { const was = get().me; set({ me, ...(me ? {} : { library: null, jobs: null }) }); if (me && !was) void connect(); if (!me) { socket?.close(); socket = null; } },
  toast: (text, kind = 'info') => { const id = ++toastId; set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, kind }] })); setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), kind === 'bad' ? 8000 : 4000); },
  loadLibrary: async () => set({ library: await call('GET', '/library') }),
  loadJobs: async () => set({ jobs: await call('GET', '/exports') }),
}));
whenSignedOut(() => useApp.getState().setMe(null));
/** Run something the person asked for and show a problem if it fails. */
export async function attempt<T>(fn: () => Promise<T>): Promise<T | undefined> { try { return await fn(); } catch (e) { useApp.getState().toast((e as Error).message, 'bad'); return undefined; } }

const listeners = new Set<(e: ServerEvent | { type: 'reconnected' }) => void>();
export const onEvent = (f: (e: ServerEvent | { type: 'reconnected' }) => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
let socket: WebSocket | null = null, wait = 500, dropped = false, asking = false;
const LIVE: string | undefined = import.meta.env.VITE_LIVE_URL;
const again = () => { dropped = true; if (!useApp.getState().me) return; useApp.setState({ online: false }); setTimeout(() => void connect(), wait); wait = Math.min(8000, wait * 2); };
async function connect() {
  if (socket || asking) return;
  let address = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  if (LIVE) { asking = true; try { address = `${LIVE}/ws?ticket=${(await call('POST', '/auth/ticket')).ticket}`; } catch { return again(); } finally { asking = false; } if (!useApp.getState().me) return; }
  const w = (socket = new WebSocket(address));
  w.onopen = () => { wait = 500; useApp.setState({ online: true }); if (dropped) { dropped = false; listeners.forEach((f) => f({ type: 'reconnected' })); const s = useApp.getState(); if (s.jobs) void s.loadJobs().catch(() => {}); if (s.library) void s.loadLibrary().catch(() => {}); } };
  w.onmessage = (m) => {
    const e: ServerEvent = JSON.parse(m.data), s = useApp.getState();
    if (e.type === 'job' && s.jobs) useApp.setState({ jobs: s.jobs.some((j) => j.id === e.job.id) ? s.jobs.map((j) => (j.id === e.job.id ? e.job : j)) : [e.job, ...s.jobs] });
    if (e.type === 'asset' && !e.projectId && s.library) { const a = e.asset as Asset; useApp.setState({ library: s.library.some((x) => x.id === a.id) ? s.library.map((x) => (x.id === a.id ? a : x)) : [a, ...s.library] }); }
    listeners.forEach((f) => f(e));
  };
  w.onclose = () => { if (socket !== w) return; socket = null; again(); };
}

const patch = (id: string, p: Partial<UploadItem>) => useApp.setState((s) => ({ uploads: s.uploads.map((u) => (u.id === id ? { ...u, ...p } : u)) }));
const CHUNK = (BASE ? 4 : 8) * 1024 * 1024; let sending = 0; /** Projects that received files since this page was opened. */ export const fed = new Set<string>(); const line: string[] = [];
/** Files go up in pieces, two at a time. A dropped connection continues where it stopped. */
export function upload(files: Iterable<File>, projectId: string | null, role = 'auto') {
  if (projectId) fed.add(projectId);
  const items = [...files].map((file) => ({ id: crypto.randomUUID(), name: file.name, size: file.size, sent: 0, projectId, state: 'waiting' as const, file, role }));
  useApp.setState((s) => ({ uploads: [...s.uploads.filter((u) => u.state !== 'done'), ...items] })); line.push(...items.map((i) => i.id)); pump(); return items.map((i) => i.id);
}
export const retryUpload = (id: string) => { patch(id, { state: 'waiting', error: undefined }); line.push(id); pump(); };
export const cancelUpload = (id: string) => { const u = useApp.getState().uploads.find((x) => x.id === id); useApp.setState((s) => ({ uploads: s.uploads.filter((x) => x.id !== id) })); if (u?.serverId) void call('DELETE', `/uploads/${u.serverId}`).catch(() => {}); };
function pump() { while (sending < 2 && line.length) { const id = line.shift()!; sending++; void sendFile(id).finally(() => { sending--; pump(); }); } }
async function sendFile(id: string) {
  const get = () => useApp.getState().uploads.find((u) => u.id === id), u = get(); if (!u) return;
  try {
    patch(id, { state: 'sending' }); const s = await call('POST', '/uploads', { name: u.name, size: u.size, projectId: u.projectId, role: u.role }); let at: number = s.received, fails = 0; patch(id, { serverId: s.id, sent: at });
    while (at < u.size) {
      if (!get()) return;
      try {
        const r = await fetch(`${BASE}/api/uploads/${s.id}?offset=${at}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: u.file.slice(at, at + CHUNK) }), j = await r.json();
        if (!r.ok) throw Object.assign(new Error(j.error), { final: r.status < 500 && r.status !== 409 }); at = j.received; fails = 0; patch(id, { sent: at });
      } catch (e: any) { if (e.final || ++fails > 8) throw new Error(e.final ? e.message : 'The connection was lost. Try again to continue where it stopped.'); await new Promise((r) => setTimeout(r, Math.min(15000, 500 * 2 ** fails))); }
    }
    patch(id, { state: 'done' }); setTimeout(() => useApp.setState((s) => ({ uploads: s.uploads.filter((x) => x.id !== id) })), 1500);
  } catch (e) { if (get()) { patch(id, { state: 'failed', error: (e as Error).message }); useApp.getState().toast(`${u.name}: ${(e as Error).message}`, 'bad'); } }
}

import type { Approval, Asset, BrandKit, Brief, ChatMessage, PreparedCopy, RenderJob, StyleGuide, Timeline } from '@ave/shared';
/** Empty when this server also serves the pages. On Vercel each agent lives under its own path. */
export const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
export class ApiError extends Error { constructor(readonly status: number, m: string) { super(m); } }
let onSignedOut = () => {};
export const whenSignedOut = (f: () => void) => { onSignedOut = f; };
export async function call<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  let r: Response;
  try { r = await fetch(`${BASE}/api${url}`, { method, headers: body !== undefined ? { 'content-type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined }); }
  catch { throw new ApiError(0, 'The app server is not answering. Check that it is still running.'); }
  const j = await r.json().catch(() => ({ error: 'The app server is not answering. Check that it is still running.' }));
  if (!r.ok) { if (r.status === 401 && !url.startsWith('/auth/')) onSignedOut(); throw new ApiError(r.status, j.error ?? 'Something went wrong.'); }
  return j;
}
export interface Me { id: string; email: string; name: string; brand: BrandKit; settings: { approval: Approval; analyseUploads: boolean; askFirst: boolean; checkExports: boolean }; usage: Record<string, { input: number; cached: number; output: number }> }
export interface ProjectCard { id: string; name: string; width: number; height: number; duration: number; clips: number; media: number; styleId: string | null; thumbUrl: string; updatedAt: string; createdAt: string }
export interface Recipe { styleId: string; seconds: number; templateId: string | null; started: boolean; done: boolean; error?: string }
export interface ProjectFull { id: string; name: string; recipe: Recipe | null; brief: Brief; guideId: string | null; guides: StyleGuide[]; revision: number; canUndo: boolean; canRedo: boolean; timeline: Timeline; prepared: Record<string, PreparedCopy>; assets: Asset[]; chat: ChatMessage[] }
export interface Status { engine: Record<string, boolean>; ai: { configured: boolean; primary: string; fast: string }; storage: { driver: string; cloud: string | null; used: number; free: number } }
export type Job = RenderJob;
export const clock = (s: number, tenths = false) => { const v = Math.max(0, s), m = Math.floor(v / 60), r = v - m * 60; return `${m}:${tenths ? r.toFixed(1).padStart(4, '0') : String(Math.floor(r)).padStart(2, '0')}`; };
/** Minutes, seconds and frames, for frame-accurate work. */
export const timecode = (s: number, fps: number) => { const f = Math.max(0, Math.round(s * fps)), r = Math.round(fps), p = (v: number) => String(v).padStart(2, '0'); return `${Math.floor(f / r / 60)}:${p(Math.floor(f / r) % 60)}:${p(f % r)}`; };
export const bytes = (n: number) => { const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (n >= 1000 && i < 4) { n /= 1000; i++; } return `${n < 10 && i ? n.toFixed(1) : Math.round(n)} ${u[i]}`; };
export const when = (d: string) => { const s = (Date.now() - +new Date(d)) / 1000; return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); };
export const ratio = (w: number, h: number) => { const r = w / h; for (const [n, v] of [['9:16', 9 / 16], ['4:5', 0.8], ['1:1', 1], ['4:3', 4 / 3], ['16:9', 16 / 9], ['21:9', 21 / 9]] as const) if (Math.abs(r - v) < 0.01) return n; return `${w}×${h}`; };

/** Change notes and agent steps name items by id so the agents can follow them. People do not need the ids. */
export const plain = (s: string) => s.replace(/\s?\((?:id:? )?[0-9a-f]{24}\)/g, '').replace(/ as (?:(?:clip|layer|text|audio|track) )?(?:clip|aud|txt|ovl|cue|fx)_\w+/g, '').replace(/\(?\b(?:clip|aud|txt|ovl|cue|fx)_\w+\)?(?:, )?/g, '').replace(/ {2,}/g, ' ').replace(/( as|:| at the end as)? *$/, '');

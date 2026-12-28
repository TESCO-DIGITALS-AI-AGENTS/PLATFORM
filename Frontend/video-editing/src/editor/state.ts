import type { PlayerRef } from '@remotion/player';
import { type Asset, type AudioItem, type ChatMessage, type Clip, type Key, type KeyProp, type OpCall, type OpContext, type Overlay, type PreparedCopy, type TextItem, type Timeline, applyOp, clipTimeToSource, layout } from '@ave/shared';
import { create } from 'zustand';
import { type ProjectFull, call } from '../lib/api';
import { useApp } from '../lib/store';

export type Tool = 'brief' | 'media' | 'style' | 'adjust' | 'effects' | 'text' | 'audio' | 'captions' | 'brand';
export type Kind = 'clip' | 'text' | 'overlay' | 'audio' | 'cue' | 'effect';
export interface Selection { kind: Kind; id: string }
interface EditorState {
  /** group holds everything selected; selection is the one the panels show. */
  project: ProjectFull | null; error: string; ghost: Timeline | null; pending: number; selection: Selection | null; group: Selection[]; tool: Tool; compare: boolean; /** Something to follow is being pointed out in the preview. */ aim: { clipId: string; use: 'blur' | 'spotlight' | 'attach' | 'camera'; itemId?: string; busy: boolean } | null;
  open: (id: string) => Promise<void>; refresh: () => Promise<void>; run: (ops: OpCall[], label?: string) => Promise<boolean>; live: (op: OpCall | OpCall[]) => void; undo: () => Promise<void>; redo: () => Promise<void>;
  select: (s: Selection | null, tool?: Tool) => void; toggle: (s: Selection) => void; setAsset: (a: Asset) => void; setChat: (m: ChatMessage) => void; setPrepared: (key: string, copy: PreparedCopy) => void;
}
export const player: { current: PlayerRef | null } = { current: null };
/** Kept apart so that playback only redraws what shows the time. */
export const useFrame = create<{ frame: number; playing: boolean }>(() => ({ frame: 0, playing: false }));
export const seek = (seconds: number, fps: number, total: number) => { const f = Math.max(0, Math.min(Math.round(seconds * fps), total - 1)); player.current?.seekTo(f); useFrame.setState({ frame: f }); };
let chain: Promise<unknown> = Promise.resolve();
const allIds = (t: Timeline) => [...t.clips.map((x) => ['clip', x.id]), ...t.texts.map((x) => ['text', x.id]), ...t.overlays.map((x) => ['overlay', x.id]), ...t.audio.map((x) => ['audio', x.id]), ...t.effects.map((x) => ['effect', x.id])] as [Kind, string][];
const has = (t: Timeline, s: Selection | null) => !s || (s.kind === 'cue' ? t.subtitles.cues.some((c) => c.id === s.id) : allIds(t).some(([k, i]) => k === s.kind && i === s.id));
/** The panel with the settings of what was selected. Effects stays open, since it fits every kind of item. */
const panelFor = (s: Selection, open: Tool): Tool => (open === 'effects' && s.kind !== 'cue' ? 'effects' : ({ clip: 'adjust', text: 'text', overlay: 'brand', audio: 'audio', cue: 'captions', effect: 'effects' } as const)[s.kind]);
const NONE = { selection: null, group: [] as Selection[] };
const only = (t: Timeline, s: Pick<EditorState, 'selection' | 'group'>) => { const group = s.group.filter((x) => has(t, x)); return group.length === s.group.length ? {} : { group, selection: group.at(-1) ?? null }; };

export const useEditor = create<EditorState>((set, get) => {
  const ctx = (): OpContext => ({ assets: get().project!.assets, brand: useApp.getState().me!.brand });
  const bad = (e: unknown) => useApp.getState().toast((e as Error).message, 'bad');
  const take = (r: { revision: number; timeline: Timeline; canUndo: boolean; canRedo: boolean }) => set((s) => ({ project: { ...s.project!, revision: r.revision, timeline: r.timeline, canUndo: r.canUndo, canRedo: r.canRedo }, ghost: null, ...only(r.timeline, s) }));
  const step = async (to: 'undo' | 'redo') => { const id = get().project!.id; chain = chain.then(async () => { try { const r = await call('POST', `/projects/${id}/${to}`); if (get().project?.id === id) take(r); } catch (e) { bad(e); } }); await chain; };
  return {
    project: null, error: '', ghost: null, pending: 0, ...NONE, tool: 'media', compare: false, aim: null,
    open: async (id) => { set({ project: null, error: '', ghost: null, pending: 0, ...NONE, tool: 'media', compare: false, aim: null }); useFrame.setState({ frame: 0, playing: false }); try { set({ project: await call('GET', `/projects/${id}`) }); } catch (e) { set({ error: (e as Error).message }); } },
    refresh: async () => { const id = get().project?.id; if (!id) return; const p = await call('GET', `/projects/${id}`); if (get().project?.id === id) set((s) => ({ project: s.pending ? { ...p, timeline: s.project!.timeline } : p, ...only(p.timeline, s) })); },
    live: (o) => { try { let t = get().project!.timeline; for (const x of Array.isArray(o) ? o : [o]) t = applyOp(t, x.op, x.input, ctx()).timeline; set({ ghost: t }); } catch { /* an in-between value the edit does not allow */ } },
    /** Show the edit at once, then save it. The server applies the same operation and its answer is final. */
    run: async (ops, label) => {
      if (proposal(get()) && !get().compare) { useApp.getState().toast('Apply or discard the proposed edit first.'); set({ ghost: null }); return false; }
      const id = get().project!.id, before = get().project!.timeline; let t = before;
      try { for (const o of ops) t = applyOp(t, o.op, o.input, ctx()).timeline; } catch (e) { set({ ghost: null }); bad(e); return false; }
      set((s) => ({ project: { ...s.project!, timeline: t }, ghost: null, pending: s.pending + 1, ...only(t, s) }));
      let ok = true;
      const job = chain.then(async () => {
        try {
          const r = await call('POST', `/projects/${id}/ops`, { ops, label }); set((s) => ({ pending: s.pending - 1 })); if (get().project?.id !== id) return;
          // What was just added, pasted or duplicated becomes the selection.
          if (!get().pending) { const old = new Set(allIds(before).map((x) => x[1])), fresh = allIds(r.timeline).filter((x) => !old.has(x[1])).map(([kind, id]) => ({ kind, id })), op = ops[0].op; take(r); if (fresh.length && (/^(paste|duplicate)_/.test(op) || (fresh.length === 1 && /^(add_|clip_to|layer_to|attach)/.test(op)))) set((s) => ({ group: fresh, selection: fresh.at(-1)!, tool: s.tool === 'media' ? 'media' : panelFor(fresh.at(-1)!, s.tool) })); }
        } catch (e) { ok = false; set((s) => ({ pending: s.pending - 1 })); bad(e); await get().refresh().catch(() => {}); }
      });
      chain = job; await job; return ok;
    },
    undo: () => step('undo'), redo: () => step('redo'),
    select: (selection, tool) => set((s) => ({ selection, group: selection ? [selection] : [], tool: tool ?? (selection ? panelFor(selection, s.tool) : s.tool) })),
    toggle: (x) => set((s) => { const group = s.group.some((g) => g.id === x.id) ? s.group.filter((g) => g.id !== x.id) : [...s.group, x]; return { group, selection: group.at(-1) ?? null }; }),
    setAsset: (a) => set((s) => { const p = s.project; if (!p || (a.projectId && a.projectId !== p.id)) return {}; return { project: { ...p, assets: p.assets.some((x) => x.id === a.id) ? p.assets.map((x) => (x.id === a.id ? a : x)) : [...p.assets, a] } }; }),
    setChat: (m) => set((s) => { const p = s.project!, chat = p.chat.some((x) => x.id === m.id) ? p.chat.map((x) => (x.id === m.id ? m : x)) : [...p.chat, m]; return { project: { ...p, chat }, ...(m.state === 'proposed' ? { compare: false } : {}) }; }),
    setPrepared: (key, copy) => set((s) => (s.project ? { project: { ...s.project, prepared: { ...s.project.prepared, [key]: copy } } } : {})),
  };
});
export const proposal = (s: Pick<EditorState, 'project'>) => { const m = s.project?.chat.at(-1); return m?.state === 'proposed' && m.draft ? m : null; };
/** What the preview and timeline show: a proposed AI edit, a slider being moved, or the saved project. */
export const useView = (): Timeline => useEditor((s) => (!s.compare && proposal(s)?.draft) || s.ghost || s.project!.timeline);
export const viewNow = (): Timeline => { const s = useEditor.getState(); return (!s.compare && proposal(s)?.draft) || s.ghost || s.project!.timeline; };
export const lengthOf = (t: Timeline) => layout(t);
export const now = () => useFrame.getState().frame / viewNow().fps;

// ---------- Items and their keyframes ----------
export type AnyItem = Clip | Overlay | TextItem | AudioItem;
export interface Found { kind: Exclude<Kind, 'cue' | 'effect'>; item: AnyItem; start: number; duration: number }
export function find(t: Timeline, s: Selection | null): Found | null {
  if (!s || s.kind === 'cue' || s.kind === 'effect') return null;
  if (s.kind === 'clip') { const p = layout(t).clips.find((x) => x.clip.id === s.id); return p ? { kind: 'clip', item: p.clip, start: p.from / t.fps, duration: p.frames / t.fps } : null; }
  const x = (s.kind === 'text' ? t.texts : s.kind === 'overlay' ? t.overlays : t.audio).find((v) => v.id === s.id); return x ? { kind: s.kind, item: x, start: x.start, duration: x.duration } : null;
}
/** Add or replace one keyframe. */
export const putKey = (f: Found, property: KeyProp, t: number, v: number, fps: number): OpCall => {
  const at = Math.min(f.duration, Math.max(0, t)), near = 0.5 / fps, old = (f.item.keys[property] ?? []) as Key[], same = old.find((k) => Math.abs(k.t - at) < near);
  return { op: 'set_keyframes', input: { id: f.item.id, property, keys: [...old.filter((k) => k !== same), { t: at, v, ease: same?.ease ?? 'ease' }].sort((a, b) => a.t - b.t) } };
};

// ---------- Clipboard, shared by the keyboard and the toolbar ----------
type Clipping = Pick<Timeline, 'clips' | 'overlays' | 'texts' | 'audio' | 'effects'>;
export const useClipboard = create<{ held: Clipping | null }>(() => ({ held: null }));
export const chosenIds = () => useEditor.getState().group.filter((g) => g.kind !== 'cue').map((g) => g.id);
export function copySelected() {
  const t = viewNow(), ids = new Set(chosenIds()); if (!ids.size) return false; const pick = <T extends { id: string }>(l: T[]) => structuredClone(l.filter((x) => ids.has(x.id)));
  useClipboard.setState({ held: { clips: pick(t.clips), overlays: pick(t.overlays), texts: pick(t.texts), audio: pick(t.audio), effects: pick(t.effects) } }); useApp.getState().toast(ids.size === 1 ? 'Copied.' : `${ids.size} items copied.`); return true;
}
export const paste = () => { const h = useClipboard.getState().held; return h ? useEditor.getState().run([{ op: 'paste_items', input: { at: now(), ...h } }], 'Paste') : undefined; };
export const duplicateSelected = () => { const ids = chosenIds(); return ids.length ? useEditor.getState().run([{ op: 'duplicate_items', input: { ids } }]) : undefined; };
export const removeSelected = () => { const { selection: s, run } = useEditor.getState(), ids = chosenIds(); if (ids.length) return run([{ op: 'remove_items', input: { ids } }]); if (s?.kind === 'cue') return run([{ op: 'remove_cue', input: { id: s.id } }]); };
export const splitHere = () => useEditor.getState().run([{ op: 'split_clip', input: { at: now() } }]);
/** Trim the selected item so that it starts or ends at the playhead. */
export function trimHere(side: 'start' | 'end') {
  const t = viewNow(), sel = useEditor.getState().selection, f = find(t, sel), at = now(), e = sel?.kind === 'effect' ? t.effects.find((x) => x.id === sel.id) : undefined;
  if (e) { if (at <= e.start || at >= e.start + e.duration) return useApp.getState().toast('Move the playhead over the selected item first.'); return useEditor.getState().run([{ op: 'update_effect', input: { id: e.id, ...(side === 'start' ? { start: at, duration: e.start + e.duration - at } : { duration: at - e.start }) } }]); }
  if (!f) return; const d = at - f.start;
  if (d <= 0 || d >= f.duration) return useApp.getState().toast('Move the playhead over the selected item first.');
  if (f.kind === 'clip') {
    const c = f.item as Clip; if (c.kind !== 'video') return useEditor.getState().run([{ op: 'trim_clip', input: { clipId: c.id, end: side === 'start' ? c.end - d : c.start + d } }]);
    // A reversed clip plays its source from the end.
    return useEditor.getState().run([{ op: 'trim_clip', input: { clipId: c.id, [(side === 'start') !== c.reverse ? 'start' : 'end']: clipTimeToSource(c, d) } } as OpCall]);
  }
  const x = f.item as Overlay | TextItem | AudioItem, speed = 'speed' in x ? x.speed : 1, input = side === 'start' ? { id: x.id, start: at, duration: f.duration - d, ...('offset' in x && !('loop' in x && x.loop) ? { offset: x.offset + d * speed } : {}) } : { id: x.id, duration: d };
  return useEditor.getState().run([{ op: { text: 'update_text', overlay: 'update_overlay', audio: 'update_audio' }[f.kind], input } as OpCall]);
}

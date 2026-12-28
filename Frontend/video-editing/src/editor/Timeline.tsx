import { type AudioItem, type Clip, type EffectItem, type Keys, type OpCall, type Overlay, type TextItem, clipDuration, layout, placeCues, stretch } from '@ave/shared';
import clsx from 'clsx';
import { ArrowLeftToLine, ArrowRightToLine, Captions, ClipboardPaste, Copy, CopyPlus, Eye, EyeOff, Film, Image, Layers, Lock, LockOpen, Magnet, Mic, Music, Plus, Sparkles, Scissors, Trash2, Type, Volume2, ZapIcon, ZoomIn } from 'lucide-react';
import { type PointerEvent as PE, type ReactNode, memo, useEffect, useMemo, useRef, useState } from 'react';
import { clock, timecode } from '../lib/api';
import { Button, follow } from '../lib/ui';
import { type Kind, type Selection, copySelected, duplicateSelected, now, paste, proposal, removeSelected, seek, splitHere, trimHere, useClipboard, useEditor, useFrame, useView } from './state';

type Item = { id: string; start: number; duration: number };
type Placed = TextItem | Overlay | AudioItem | EffectItem;
type PlacedKind = 'text' | 'overlay' | 'audio' | 'effect';
const UPDATE = { text: 'update_text', overlay: 'update_overlay', audio: 'update_audio', effect: 'update_effect' } as const;
/** Put items that overlap in time on separate rows. */
function lanes<I extends Item>(items: I[]): I[][] { const rows: I[][] = []; for (const i of [...items].sort((a, b) => a.start - b.start)) { const r = rows.find((x) => { const l = x.at(-1)!; return l.start + l.duration <= i.start + 0.001; }); if (r) r.push(i); else rows.push([i]); } return rows; }
/** Tracks from the top one down, each with the rows it needs. */
const tracks = <I extends Item & { track: number }>(items: I[]) => [...new Set(items.map((x) => x.track))].sort((a, b) => b - a).map((track) => ({ track, rows: lanes(items.filter((x) => x.track === track)) }));
const HEAD = 112;
const Playhead = ({ pxs, fps }: { pxs: number; fps: number }) => { const frame = useFrame((s) => s.frame); return <div className="pointer-events-none absolute inset-y-0 z-20 w-px bg-accent" style={{ left: HEAD + (frame / fps) * pxs }}><span className="absolute top-0 -left-[5px] h-3 w-[11px] rounded-b bg-accent" /></div>; };
const Wave = memo(({ peaks, from, to, total }: { peaks: number[]; from: number; to: number; total: number }) => {
  const n = 160, d = Array.from({ length: n }, (_, i) => { const t = (from + ((to - from) * i) / n) % Math.max(0.01, total), v = Math.min(1, peaks[Math.floor((t / total) * peaks.length)] ?? 0); return `M${i} ${50 - v * 46}V${50 + v * 46}`; }).join('');
  return <svg viewBox={`0 0 ${n} 100`} preserveAspectRatio="none" className="absolute inset-0 size-full opacity-45"><path d={d} stroke="currentColor" strokeWidth="0.7" /></svg>;
});
const Row = ({ icon: Icon, label, h, row, items = [], op, children }: { icon: typeof Film; label: string; h: number; row?: string; items?: { id: string; locked: boolean; hidden?: boolean }[]; op?: 'update_text' | 'update_overlay' | 'update_audio' | 'update_effect'; children: ReactNode }) => {
  const locked = items.length > 0 && items.every((x) => x.locked), hidden = items.length > 0 && items.every((x) => x.hidden), all = (v: object) => void useEditor.getState().run(items.map((x) => ({ op, input: { id: x.id, ...v } }) as OpCall));
  return <div data-row={row} className={clsx('relative border-b border-line/60', hidden && '[&>[data-item]]:opacity-35')} style={{ height: h }}>
    <span title={label} className="sticky left-0 z-10 flex h-full items-center gap-1 border-r border-line bg-panel pl-2 text-mute" style={{ width: HEAD }}><Icon className="size-3.5 shrink-0" /><span className="min-w-0 flex-1 truncate text-[11px]">{label}</span>
      {op && op !== 'update_audio' && <button disabled={locked} aria-pressed={hidden} aria-label={`${hidden ? 'Show' : 'Hide'} track ${label}`} title={locked ? 'Unlock the track first' : hidden ? 'Show this track' : 'Hide this track'} onClick={() => all({ hidden: !hidden })} className="p-0.5 hover:text-fg disabled:opacity-40">{hidden ? <EyeOff className="size-3 text-accent" /> : <Eye className="size-3" />}</button>}
      {op && <button aria-pressed={locked} aria-label={`${locked ? 'Unlock' : 'Lock'} track ${label}`} title={locked ? 'Unlock this track' : 'Lock this track against changes'} onClick={() => all({ locked: !locked })} className="mr-1 p-0.5 hover:text-fg">{locked ? <Lock className="size-3 text-accent" /> : <LockOpen className="size-3" />}</button>}</span>{children}</div>;
};
const Grip = ({ side, onPointerDown }: { side: 'left' | 'right'; onPointerDown: (e: PE) => void }) => <span className={clsx('absolute inset-y-0 z-10 w-2 cursor-ew-resize touch-none bg-white/0 hover:bg-white/60', side === 'left' ? 'left-0' : 'right-0')} onPointerDown={onPointerDown} />;
const Tool = ({ icon: Icon, label, hint, ...p }: { icon: typeof Film; label: string; hint?: string; disabled?: boolean; onClick: () => void }) => <Button kind="ghost" size="icon" aria-label={label} title={hint ? `${label} (${hint})` : label} {...p}><Icon className="size-4" /></Button>;
const rowAt = (m: { clientX: number; clientY: number }) => (document.elementsFromPoint(m.clientX, m.clientY).find((x) => (x as HTMLElement).dataset?.row) as HTMLElement | undefined)?.dataset.row ?? '';

export function Timeline() {
  const t = useView(), assets = useEditor((s) => s.project!.assets), group = useEditor((s) => s.group), locked = useEditor((s) => !!proposal(s) && !s.compare), held = useClipboard((s) => s.held), { run, live, select, toggle } = useEditor.getState();
  const lay = useMemo(() => layout(t), [t]), cues = useMemo(() => (t.subtitles.enabled ? placeCues(t, lay) : []), [t, lay]), byId = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]), picked = useMemo(() => new Set(group.map((g) => g.id)), [group]);
  const box = useRef<HTMLDivElement>(null), [zoom, setZoom] = useState<number | null>(null), [width, setWidth] = useState(800), [snap, setSnap] = useState(true), [drop, setDrop] = useState<number | null>(null), [area, setArea] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  useEffect(() => { const o = new ResizeObserver(([e]) => setWidth(e.contentRect.width)); o.observe(box.current!); return () => o.disconnect(); }, []);
  const end = Math.max(lay.duration, ...t.audio.filter((a) => a.kind !== 'music').map((a) => a.start + a.duration), 1), fit = Math.max(1, (width - HEAD - 40) / end), most = Math.max(fit * 1.01, t.fps * 24), pxs = Math.min(most, zoom ?? fit);
  // Follow the playhead during playback.
  useEffect(() => useFrame.subscribe((s) => { const b = box.current; if (!s.playing || !b) return; const x = HEAD + (s.frame / t.fps) * pxs; if (x > b.scrollLeft + b.clientWidth - 60 || x < b.scrollLeft + HEAD) b.scrollLeft = x - HEAD - 60; }), [pxs, t.fps]);
  /** Zoom while keeping one moment in place: the pointer's, or else the playhead's. */
  const zoomTo = (next: number, clientX?: number) => {
    const b = box.current!, v = Math.max(fit, Math.min(most, next)), left = b.getBoundingClientRect().left, playX = HEAD + now() * pxs - b.scrollLeft, x = clientX !== undefined ? clientX - left : playX > HEAD && playX < b.clientWidth ? playX : b.clientWidth / 2, at = (x + b.scrollLeft - HEAD) / pxs;
    setZoom(v <= fit ? null : v); requestAnimationFrame(() => { b.scrollLeft = HEAD + at * v - x; });
  };
  const wheel = useRef(zoomTo); wheel.current = (f, x) => zoomTo(pxs * f, x);
  useEffect(() => { const b = box.current!, f = (e: WheelEvent) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); wheel.current(Math.exp(-e.deltaY * 0.002), e.clientX); }; b.addEventListener('wheel', f, { passive: false }); return () => b.removeEventListener('wheel', f); }, []);

  const timeAt = (clientX: number) => (clientX - box.current!.getBoundingClientRect().left + box.current!.scrollLeft - HEAD) / pxs;
  const indexAt = (at: number, skip?: string) => lay.clips.filter((p) => p.clip.id !== skip && (p.from + p.frames / 2) / t.fps < at).length;
  const markAt = (i: number, skip?: string) => { const p = lay.clips.filter((x) => x.clip.id !== skip)[i]; return p ? p.from / t.fps : lay.duration; };
  /** Snap to cuts, other items and the playhead, otherwise to the nearest frame. */
  const stick = (v: number, not?: Set<string>) => {
    const edges = snap ? [0, now(), lay.duration, ...lay.clips.flatMap((p) => [p.from / t.fps, (p.from + p.frames) / t.fps]), ...[...t.texts, ...t.overlays, ...t.audio, ...t.effects].filter((x) => !not?.has(x.id)).flatMap((x) => [x.start, x.start + x.duration])] : [];
    const e = edges.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a), Infinity); return Math.abs(e - v) * pxs < 8 ? e : Math.max(0, Math.round(v * t.fps) / t.fps);
  };
  const choose = (e: PE, s: Selection) => { if (e.shiftKey || e.ctrlKey || e.metaKey) { toggle(s); return false; } if (!picked.has(s.id)) select(s); return !locked; };

  /** Drag with a live preview; the edit is saved once, when the pointer is released. */
  const drag = (e: PE, s: Selection, make: (dt: number, m: PointerEvent) => OpCall[] | null, isLocked = false) => {
    if (e.button !== 0) return; e.stopPropagation(); if (!choose(e, s)) return; const x0 = e.clientX, y0 = e.clientY; let ops: OpCall[] | null = null, moved = false;
    follow(e, (m) => { if (isLocked || (!moved && Math.hypot(m.clientX - x0, m.clientY - y0) < 4)) return; moved = true; ops = make((m.clientX - x0) / pxs, m); if (ops?.[0].op === 'layer_to_clip') useEditor.setState({ ghost: null }); else if (ops) live(ops); },
      () => { setDrop(null); if (ops) void run(ops); else { useEditor.setState({ ghost: null }); if (!moved && picked.size > 1) select(s); } });
  };
  /** Move one item, or everything selected with it. A layer dropped on the main track becomes a clip. */
  const slide = (kind: PlacedKind, i: Placed) => {
    const all = [...t.texts.map((x) => ['text', x] as const), ...t.overlays.map((x) => ['overlay', x] as const), ...t.audio.map((x) => ['audio', x] as const), ...t.effects.map((x) => ['effect', x] as const)].filter(([, x]) => !x.locked && (x.id === i.id || (picked.has(i.id) && picked.has(x.id)))), first = Math.min(...all.map(([, x]) => x.start)), ids = new Set(all.map(([, x]) => x.id)), end = i.start + i.duration;
    return (dt: number, m: PointerEvent): OpCall[] | null => {
      const row = rowAt(m); setDrop(null);
      if (all.length === 1 && kind === 'overlay' && row === 'main') { const index = indexAt(timeAt(m.clientX)); setDrop(markAt(index)); return [{ op: 'layer_to_clip', input: { id: i.id, index } }]; }
      let to = stick(i.start + dt, ids); const tail = stick(end + dt, ids); if (Math.abs(to - i.start - dt) > 1 / t.fps || Math.abs(tail - end - dt) >= Math.abs(to - i.start - dt)) { /* the start decides */ } else to = tail - i.duration;
      const d = Math.max(-first, to - i.start), [type, n] = row.split(':'), list = kind === 'text' ? t.texts : t.overlays, track = all.length > 1 || kind === 'audio' || kind === 'effect' ? undefined : row === 'new' ? Math.min(9, Math.max(-1, ...list.filter((x) => x.id !== i.id).map((x) => x.track)) + 1) : type === kind ? Number(n) : undefined;
      return all.map(([k, x]) => ({ op: UPDATE[k], input: { id: x.id, start: x.start + d, ...(track !== undefined ? { track } : {}) } }) as OpCall);
    };
  };
  /** Clips change places on the main track, or become a layer when dropped on a layer track. */
  const reorder = (e: PE, c: Clip, index: number) => {
    if (e.button !== 0) return; e.stopPropagation(); if (!choose(e, { kind: 'clip', id: c.id })) return; const x0 = e.clientX, y0 = e.clientY; let op: OpCall | null = null, moved = false;
    follow(e, (m) => {
      if (!moved && Math.hypot(m.clientX - x0, m.clientY - y0) < 6) return; moved = true; const row = rowAt(m), at = timeAt(m.clientX);
      if ((row === 'new' || row.startsWith('overlay')) && !c.card) { const start = stick(Math.max(0, at)); setDrop(start); op = { op: 'clip_to_layer', input: { clipId: c.id, start, track: row === 'new' ? Math.min(9, Math.max(-1, ...t.overlays.map((o) => o.track)) + 1) : Number(row.split(':')[1]) } }; return; }
      const to = indexAt(at, c.id); setDrop(markAt(to, c.id)); op = to === index ? null : { op: 'move_clip', input: { clipId: c.id, toIndex: to } };
    }, () => { setDrop(null); if (op) void run([op]); else if (!moved && picked.size > 1) select({ kind: 'clip', id: c.id }); });
  };
  const pause = () => { if (useFrame.getState().playing) document.dispatchEvent(new CustomEvent('ave-pause')); };
  const scrub = (e: PE) => { if (e.button !== 0) return; pause(); const go = (x: number) => seek(timeAt(x), t.fps, lay.totalFrames); go(e.clientX); follow(e, (m) => go(m.clientX), () => {}); };
  /** Draw a box over an empty part to select what it touches. */
  const lasso = (e: PE) => {
    const hit = e.target as HTMLElement; if (e.button !== 0 || !(hit === e.currentTarget || hit.dataset.row)) return; const b = box.current!, r = b.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY; let any = false; if (!e.shiftKey) select(null);
    follow(e, (m) => {
      const l = Math.min(x0, m.clientX), top = Math.min(y0, m.clientY), w = Math.abs(m.clientX - x0), h = Math.abs(m.clientY - y0); if (!any && w + h < 6) return; any = true; setArea({ x: l - r.left + b.scrollLeft, y: top - r.top + b.scrollTop, w, h });
      const found = [...b.querySelectorAll<HTMLElement>('[data-item]')].filter((n) => { const q = n.getBoundingClientRect(); return q.left < l + w && q.right > l && q.top < top + h && q.bottom > top; }).map((n) => ({ kind: n.dataset.kind as Kind, id: n.dataset.item! })); useEditor.setState({ group: found, selection: found.at(-1) ?? null });
    }, () => setArea(null));
  };

  /** Keyframes of an item. Drag one to change when it happens. */
  const marks = ({ id, keys, start, duration, kind, fixed }: { id: string; keys: Keys; start: number; duration: number; kind: Kind; fixed: boolean }) => {
    const times = [...new Set(Object.values(keys).flatMap((l) => (l ?? []).map((k) => Math.round(k.t * 1000) / 1000)))]; if (!times.length) return null; const near = (a: number, b: number) => Math.abs(a - b) < 0.002;
    return <>{times.sort((a, b) => a - b).map((v, n) => <span key={n} title={`Keyframe at ${timecode(start + v, t.fps)}. Drag to move it`} className="absolute bottom-0.5 z-[11] size-2.5 -translate-x-1/2 rotate-45 cursor-ew-resize touch-none border border-black/60 bg-accent" style={{ left: v * pxs }} onDoubleClick={(e) => { e.stopPropagation(); void run(Object.entries(keys).filter(([, l]) => l?.some((k) => near(k.t, v))).map(([property, l]) => ({ op: 'set_keyframes', input: { id, property, keys: l!.filter((k) => !near(k.t, v)) } }) as OpCall)); }}
      onPointerDown={(e) => { if (!e.shiftKey) { pause(); seek(start + v, t.fps, lay.totalFrames); } drag(e, { kind, id }, (dt) => { const to = Math.min(duration, Math.max(0, stick(start + v + dt) - start)); return Object.entries(keys).filter(([, l]) => l?.some((k) => near(k.t, v))).map(([property, l]) => ({ op: 'set_keyframes', input: { id, property, keys: l!.filter((k) => near(k.t, v) || !near(k.t, to)).map((k) => (near(k.t, v) ? { ...k, t: to } : k)).sort((a, b) => a.t - b.t) } }) as OpCall); }, fixed); }} />)}</>;
  };
  const block = (kind: PlacedKind, i: Placed, label: string, cls: string, extra?: ReactNode, source?: { offset: number; speed: number; max: number }) => {
    const s = { kind, id: i.id }, on = picked.has(i.id), mk = (input: object) => [{ op: UPDATE[kind], input: { id: i.id, ...input } } as OpCall], only = new Set([i.id]);
    return <div key={i.id} data-item={i.id} data-kind={kind} role="button" tabIndex={0} aria-pressed={on} aria-label={`${label}, ${clock(i.start, true)} to ${clock(i.start + i.duration, true)}`} onKeyDown={(e) => e.key === 'Enter' && select(s)} className={clsx('absolute inset-y-0.5 touch-none overflow-hidden rounded-md border text-left text-[11px] leading-none text-white', cls, on ? 'border-white ring-1 ring-white' : 'border-white/15', i.locked && 'cursor-default')} style={{ left: HEAD + i.start * pxs, width: Math.max(8, i.duration * pxs) }} onPointerDown={(e) => drag(e, s, slide(kind, i), i.locked)}>
      {extra}<span className="pointer-events-none absolute inset-x-2.5 top-1/2 flex -translate-y-1/2 items-center gap-1 py-1">{i.locked && <Lock className="size-3 shrink-0" />}<span className="truncate">{label}</span></span>{'keys' in i && marks({ id: i.id, keys: i.keys, start: i.start, duration: i.duration, kind, fixed: i.locked })}
      {!i.locked && <><Grip side="left" onPointerDown={(e) => drag(e, s, (dt) => { const at = Math.min(stick(i.start + dt, only), i.start + i.duration - 0.1), d = at - i.start; return source && source.offset + d * source.speed < -0.001 ? null : mk({ start: at, duration: i.duration - d, ...(source ? { offset: Math.max(0, source.offset + d * source.speed) } : {}) }); })} /><Grip side="right" onPointerDown={(e) => drag(e, s, (dt) => mk({ duration: Math.min(source ? (source.max - source.offset) / source.speed : Infinity, Math.max(0.1, stick(i.start + i.duration + dt, only) - i.start)) }))} /></>}</div>;
  };
  const f1 = 1 / t.fps, gap = [f1, 2 * f1, 5 * f1, 10 * f1, 1, 2, 5, 10, 15, 30, 60, 120, 300].find((g) => g * pxs > 64) ?? 600, shown = Math.max(end, (width - HEAD) / pxs) + gap, [from, setFrom] = useState(0), tick0 = Math.max(0, Math.floor(from / gap) - 1);
  const ticks = Array.from({ length: Math.min(Math.ceil(shown / gap) - tick0, Math.ceil(width / (gap * pxs)) + 3) }, (_, i) => (i + tick0) * gap);
  const texts = tracks(t.texts), layers = tracks(t.overlays), clipOnly = group.length === 1 && group[0].kind === 'clip' ? t.clips.find((c) => c.id === group[0].id) : undefined, none = !group.length || locked, uncuttable = group.length !== 1 || group[0].kind === 'cue' || locked;

  return <section aria-label="Timeline" className="flex h-full min-h-0 flex-col bg-panel">
    <div className="flex shrink-0 items-center gap-0.5 overflow-x-auto border-b border-line px-2 py-1.5"><Button kind="ghost" size="sm" disabled={!t.clips.length || locked} title="Split at the playhead (S)" onClick={() => void splitHere()}><Scissors className="size-4" />Split</Button><Tool icon={ArrowLeftToLine} label="Trim the start to the playhead" hint="Q" disabled={uncuttable} onClick={() => void trimHere('start')} /><Tool icon={ArrowRightToLine} label="Trim the end to the playhead" hint="W" disabled={uncuttable} onClick={() => void trimHere('end')} /><span className="mx-1 h-5 w-px shrink-0 bg-line" />
      <Tool icon={Copy} label="Copy" hint="Ctrl+C" disabled={!group.length} onClick={copySelected} /><Tool icon={ClipboardPaste} label="Paste at the playhead" hint="Ctrl+V" disabled={!held || locked} onClick={() => void paste()} /><Tool icon={CopyPlus} label="Duplicate" hint="Ctrl+D" disabled={none} onClick={() => void duplicateSelected()} /><Tool icon={Trash2} label="Delete" hint="Del" disabled={none} onClick={() => void removeSelected()} /><Tool icon={Layers} label="Move this clip to a layer above the main video" disabled={locked || !clipOnly || !!clipOnly.card || t.clips.length < 2} onClick={() => { const p = lay.clips.find((x) => x.clip.id === clipOnly!.id)!; void run([{ op: 'clip_to_layer', input: { clipId: p.clip.id, start: p.from / t.fps } }]); }} />
      <Button kind="ghost" size="sm" aria-pressed={snap} title="Snap to cuts, other items and the playhead" className={snap ? '!text-accent' : ''} onClick={() => setSnap(!snap)}><Magnet className="size-4" />Snap</Button><span className="flex-1" />{group.length > 1 && <span className="shrink-0 px-2 text-xs text-mute">{group.length} selected</span>}
      <ZoomIn className="size-4 shrink-0 text-mute" /><input type="range" aria-label="Timeline zoom" title="Zoom in as far as single frames. Ctrl and the mouse wheel also zooms" min={0} max={1} step={0.01} className="w-24 shrink-0" value={Math.log(pxs / fit) / Math.log(most / fit)} onChange={(e) => zoomTo(fit * (most / fit) ** Number(e.target.value))} /><Button kind="ghost" size="sm" onClick={() => setZoom(null)}>Fit</Button></div>
    <div ref={box} className="relative min-h-0 flex-1 overflow-auto" onScroll={(e) => { const v = e.currentTarget.scrollLeft / pxs; if (Math.abs(v - from) * pxs > 40) setFrom(v); }} onDragOver={(e) => { if (!e.dataTransfer.types.includes('ave/asset')) return; e.preventDefault(); const row = rowAt(e), at = timeAt(e.clientX); setDrop(row === 'new' || row.startsWith('overlay') || row === 'audio' ? stick(Math.max(0, at)) : markAt(indexAt(at))); }} onDragLeave={() => setDrop(null)} onDrop={(e) => {
      setDrop(null); const [id, a, b] = e.dataTransfer.getData('ave/asset').split('|'), x = byId.get(id); if (!x) return; e.preventDefault(); const at = timeAt(e.clientX), row = rowAt(e), start = stick(Math.max(0, at)), from = a ? Number(a) : 0, len = a ? Number(b) - from : x.kind === 'video' ? x.duration : 4;
      if (x.kind === 'audio') return void run([{ op: 'add_audio', input: { assetId: id, kind: x.role === 'sfx' ? 'sfx' : x.role === 'voiceover' ? 'voiceover' : 'music', start } }]);
      if ((row === 'new' || row.startsWith('overlay')) && t.clips.length) return void run([{ op: 'add_overlay', input: { assetId: id, start, duration: Math.max(0.1, Math.min(len, lay.duration - start)), offset: from, width: 0.4, track: row === 'new' ? Math.min(9, Math.max(-1, ...t.overlays.map((o) => o.track)) + 1) : Number(row.split(':')[1]) } } as OpCall]);
      void run([{ op: 'add_clip', input: { assetId: id, index: indexAt(at), ...(a ? { start: from, end: Number(b) } : {}) } }]);
    }}>
      <div className="relative min-h-full min-w-full pb-6" style={{ width: HEAD + end * pxs + 80 }} onPointerDown={lasso}>
        <div className="sticky top-0 z-[15] h-6 cursor-ew-resize touch-none border-b border-line bg-panel text-[10px] text-mute tabular-nums" onPointerDown={scrub}>{ticks.map((v) => <span key={v} className="absolute top-0 h-full border-l border-line pt-1 pl-1" style={{ left: HEAD + v * pxs }}>{gap < 1 ? timecode(v, t.fps) : clock(v)}</span>)}</div>
        <Playhead pxs={pxs} fps={t.fps} />{drop !== null && <div className="pointer-events-none absolute inset-y-6 z-20 w-0.5 bg-white" style={{ left: HEAD + drop * pxs }} />}{area && <div className="pointer-events-none absolute z-20 border border-accent bg-accent/15" style={{ left: area.x, top: area.y, width: area.w, height: area.h }} />}
        {lay.clips.length > 0 && <Row icon={Plus} label="New track" h={18} row="new"><span className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-[10px] whitespace-nowrap text-mute" style={{ left: HEAD + 10 }}>Drag footage, a clip or a layer here for a new track</span></Row>}
        {texts.flatMap(({ track, rows }) => rows.map((r, k) => <Row key={`t${track}.${k}`} icon={Type} label={`Text ${track + 1}`} h={28} row={`text:${track}`} op="update_text" items={r}>{r.map((x) => block('text', x, x.text.replace(/\n/g, ' '), 'bg-t-text'))}</Row>))}
        {layers.flatMap(({ track, rows }) => rows.map((r, k) => <Row key={`o${track}.${k}`} icon={Image} label={`Layer ${track + 1}`} h={36} row={`overlay:${track}`} op="update_overlay" items={r}>{r.map((x) => { const a = byId.get(x.assetId); return block('overlay', x, a?.name ?? 'Missing file', 'bg-t-overlay', a && <img src={a.thumbUrl} alt="" draggable={false} className="pointer-events-none absolute inset-y-0 left-0 h-full opacity-60" />, x.kind === 'video' && a ? { offset: x.offset, speed: x.speed, max: a.duration } : undefined); })}</Row>))}
        {lanes(t.effects).map((r, k) => <Row key={`e${k}`} icon={Sparkles} label={`Light ${k + 1}`} h={24} row="effect" op="update_effect" items={r}>{r.map((x) => block('effect', x, x.type.replace(/_/g, ' '), 'bg-[#7a5f9e]'))}</Row>)}
        {cues.length > 0 && <Row icon={Captions} label="Subtitles" h={24}>{cues.map((c) => <button key={c.key} className={clsx('absolute inset-y-0.5 truncate rounded border bg-t-sub px-1.5 text-left text-[10px] text-white', picked.has(c.id) ? 'border-white' : 'border-white/15')} style={{ left: HEAD + c.start * pxs, width: Math.max(4, (c.end - c.start) * pxs) }} onClick={() => { select({ kind: 'cue', id: c.id }); seek(c.start + 0.01, t.fps, lay.totalFrames); }}>{c.text}</button>)}</Row>}
        <Row icon={Film} label="Main video" h={66} row="main">{lay.clips.map((p) => {
          const c = p.clip, a = c.assetId ? byId.get(c.assetId) : undefined, on = picked.has(c.id), w = (p.frames / t.fps) * pxs, sp = a?.analysis?.sprite, tile = sp ? 64 * (sp.width / sp.height) : 0, n = sp ? Math.min(60, Math.ceil(w / tile)) : 0, max = a?.kind === 'video' ? a.duration : Infinity, s = { kind: 'clip', id: c.id } as const, video = a?.kind === 'video';
          /** Move the edge of a clip. Playing backwards, the left edge is the end of the source. */
          const edge = (side: 'left' | 'right') => (dt: number): OpCall[] => { const d = Math.round(dt * t.fps) / t.fps; if (!video) return [{ op: 'trim_clip', input: { clipId: c.id, end: Math.max(0.2, c.end + (side === 'left' ? -d : d)) } }]; const first = (side === 'left') !== c.reverse, k = (side === 'left') === first ? d : -d; return [{ op: 'trim_clip', input: { clipId: c.id, ...(first ? { start: Math.min(c.end - 0.1, Math.max(0, c.start + k / stretch(c))) } : { end: Math.min(max, Math.max(c.start + 0.1, c.end + k / stretch(c))) }) } }]; };
          return <div key={c.id} data-item={c.id} data-kind="clip" role="button" tabIndex={0} aria-pressed={on} aria-label={`${c.card ? `Card ${c.card.title}` : c.label || 'Clip'}, ${clipDuration(c).toFixed(1)} seconds`} onKeyDown={(e) => e.key === 'Enter' && select(s)} className={clsx('absolute inset-y-0.5 touch-none overflow-hidden rounded-md border text-[11px] text-white', c.card ? 'bg-[#4a3a24]' : 'bg-t-video', on ? 'z-[9] border-white ring-1 ring-white' : 'border-black')} style={{ left: HEAD + (p.from / t.fps) * pxs, width: Math.max(8, w) }} onPointerDown={(e) => reorder(e, c, p.index)}>
            {sp ? Array.from({ length: n }, (_, i) => { const u = ((i + 0.5) * tile) / Math.max(w, tile), src = c.start + (c.end - c.start) * (c.reverse ? 1 - u : u), k = Math.max(0, Math.min(sp.count - 1, Math.floor((src / a!.duration) * sp.count))); return <span key={i} className="pointer-events-none absolute inset-y-0" style={{ left: i * tile, width: tile, backgroundImage: `url(${sp.url})`, backgroundSize: `${sp.count * tile}px 100%`, backgroundPosition: `${-k * tile}px 0` }} />; }) : a && <span className="pointer-events-none absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${a.thumbUrl})` }} />}
            {p.overlap > 0 && <span title={c.transition.type.replace(/_/g, ' ')} className="pointer-events-none absolute inset-y-0 left-0 border-r border-white/50 bg-white/30" style={{ width: (p.overlap / t.fps) * pxs }} />}
            <span className="pointer-events-none absolute inset-x-0 top-0 flex items-center gap-1.5 truncate bg-black/65 px-2 py-1">{c.locked && <Lock aria-label="Approved" className="size-3 shrink-0 text-good" />}{c.card ? c.card.title : c.label}{(c.speed !== 1 || c.ramp === 'custom') && <span className="shrink-0 text-accent">{c.ramp === 'none' ? `${+c.speed.toFixed(2)}×` : 'Ramp'}</span>}{c.reverse && <span className="shrink-0 text-accent">Reversed</span>}{c.background.mode !== 'keep' && <span className="shrink-0 text-accent">Cut-out</span>}</span>{marks({ id: c.id, keys: c.keys, start: p.from / t.fps, duration: p.frames / t.fps, kind: 'clip', fixed: false })}
            <Grip side="left" onPointerDown={(e) => drag(e, s, edge('left'))} /><Grip side="right" onPointerDown={(e) => drag(e, s, edge('right'))} /></div>;
        })}{!lay.clips.length && <p className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-[13px] text-mute" style={{ left: HEAD + 16 }}>Drag footage here, or press + on a file in Media.</p>}</Row>
        {(['voiceover', 'extracted', 'music', 'sfx'] as const).flatMap((k) => lanes(t.audio.filter((a) => a.kind === k)).map((r, n) => <Row key={k + n} icon={{ voiceover: Mic, extracted: Volume2, music: Music, sfx: ZapIcon }[k]} label={`${{ voiceover: 'Voice', extracted: 'Sound', music: 'Music', sfx: 'Effects' }[k]} ${n + 1}`} h={k === 'sfx' ? 26 : 38} row="audio" op="update_audio" items={r}>{r.map((x) => { const a = byId.get(x.assetId); return block('audio', x, a?.name ?? 'Missing file', { voiceover: 'bg-t-voice', extracted: 'bg-t-video', music: 'bg-t-music', sfx: 'bg-t-sfx' }[k], a?.analysis?.peaks.length ? <Wave peaks={a.analysis.peaks} from={x.offset} to={x.offset + x.duration} total={a.duration} /> : null, x.loop || !a ? undefined : { offset: x.offset, speed: 1, max: a.duration }); })}</Row>))}
      </div></div></section>;
}

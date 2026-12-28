import { Preview } from '@ave/graphics';
import { type Clip, type KeyProp, type OpCall, type Overlay, type PreparedCopy, type TextItem, clipPose, hasKeys, layerPose, prepKey, prepsFor, textPose, valueAt } from '@ave/shared';
import { Player } from '@remotion/player';
import { LoaderCircle, Maximize, Pause, Play, RotateCcw, SkipBack, StepBack, StepForward, Volume2, VolumeX } from 'lucide-react';
import { type PointerEvent as PE, useEffect, useMemo, useRef, useState } from 'react';
import { call, timecode } from '../lib/api';
import { attempt } from '../lib/store';
import { Button, follow } from '../lib/ui';
import { Aim } from './Studio';
import { type Found, find, lengthOf, player, proposal, putKey, seek, useEditor, useFrame, useView } from './state';

const Time = ({ fps, total }: { fps: number; total: number }) => { const f = useFrame((s) => s.frame); return <span title="Minutes, seconds and frames" className="text-[13px] tabular-nums"><span className="text-fg">{timecode(f / fps, fps)}</span> <span className="text-mute">/ {timecode(total / fps, fps)}</span></span>; };

/** Drag the selected picture or text in the preview to move it, a corner to size it and the top handle to turn it. */
function Handles({ w, h }: { w: number; h: number }) {
  const t = useView(), sel = useEditor((s) => s.selection), one = useEditor((s) => s.group.length === 1), assets = useEditor((s) => s.project!.assets), shut = useEditor((s) => !!proposal(s) && !s.compare), frame = useFrame((s) => s.frame), playing = useFrame((s) => s.playing), [size, setSize] = useState({ w: 0, h: 0 });
  const f = find(t, sel), at = f ? frame / t.fps - f.start : 0, on = !!f && one && !shut && !playing && f.kind !== 'audio' && at >= -0.001 && at < f.duration && !('locked' in f.item && f.item.locked) && !('hidden' in f.item && f.item.hidden) && !('card' in f.item && f.item.card);
  // Text decides its own size, so it is measured on the page.
  useEffect(() => { if (!on || f!.kind !== 'text') return; const id = requestAnimationFrame(() => { const e = document.querySelector<HTMLElement>(`[data-item="${f!.item.id}"][style]:not([data-kind])`); if (e && (e.offsetWidth !== size.w || e.offsetHeight !== size.h)) setSize({ w: e.offsetWidth, h: e.offsetHeight }); }); return () => cancelAnimationFrame(id); });
  if (!on || !f) return null;
  const W = t.width, H = t.height, k = w / W, { live, run } = useEditor.getState();
  let box: { x: number; y: number; w: number; h: number; r: number }, base: { x: number; y: number; scale: number; rotation: number };
  if (f.kind === 'text') { const x = f.item as TextItem, p = textPose(x, at), sw = size.w * p.scale, a = (p.rotation * Math.PI) / 180, off = x.align === 'left' ? sw / 2 : x.align === 'right' ? -sw / 2 : 0; box = { x: p.x * W + off * Math.cos(a), y: p.y * H + off * Math.sin(a), w: sw, h: size.h * p.scale, r: p.rotation }; base = p; }
  else if (f.kind === 'overlay') { const o = f.item as Overlay, a = assets.find((v) => v.id === o.assetId); if (!a) return null; const still = { ...o, animation: 'none' as const, shake: { ...o.shake, amount: 0 } }, p = layerPose(still, at, a, W, H), z = valueAt(o.keys.scale, at, 1), r = valueAt(o.keys.rotation, at, o.rotation), x = valueAt(o.keys.x, at, o.x), y = valueAt(o.keys.y, at, o.y); box = { x: x * W, y: y * H, w: p.w * z, h: p.h * z, r }; base = { x, y, scale: z, rotation: r }; }
  else { const c = f.item as Clip, x = valueAt(c.keys.x, at, c.x), y = valueAt(c.keys.y, at, c.y), z = valueAt(c.keys.scale, at, c.scale), r = valueAt(c.keys.rotation, at, c.rotation); box = { x: (0.5 + x) * W, y: (0.5 + y) * H, w: W * z, h: H * z, r }; base = { x, y, scale: z, rotation: r }; }
  /** A property that already has keyframes gets one at the playhead; otherwise the whole item changes. */
  const change = (v: Partial<Record<'x' | 'y' | 'scale' | 'rotation', number>>): OpCall[] => {
    const out: OpCall[] = [], plain: Record<string, number> = {}, id = f.item.id; let cur: Found = f;
    for (const [p, n] of Object.entries(v) as [KeyProp, number][]) { if (hasKeys(cur.item.keys, p)) out.push(putKey(cur, p, at, n, t.fps)); else plain[p] = n; }
    if (Object.keys(plain).length) {
      if (f.kind === 'text') { const x = f.item as TextItem, { scale, ...rest } = plain; out.push({ op: 'update_text', input: { id, ...rest, ...(scale !== undefined ? { size: Math.min(0.5, Math.max(0.01, x.size * (scale / base.scale))) } : {}) } }); }
      else out.push({ op: 'set_transform', input: { items: [id], ...plain, ...(plain.scale !== undefined && f.kind === 'overlay' ? { scale: plain.scale / base.scale } : {}) } });
    }
    return out;
  };
  const grab = (e: PE, make: (m: PointerEvent, x: number, y: number) => OpCall[]) => { if (e.button !== 0) return; e.preventDefault(); e.stopPropagation(); const x0 = e.clientX, y0 = e.clientY; let ops: OpCall[] | null = null; follow(e, (m) => { const dx = (m.clientX - x0) / k, dy = (m.clientY - y0) / k; if (!ops && Math.hypot(dx, dy) * k < 3) return; ops = make(m, dx, dy); live(ops); }, () => { if (ops) void run(ops, 'Moved in the preview'); }); };
  const near = (v: number, to: number, size: number) => (Math.abs(v - to) * size * k < 6 ? to : v), mid = f.kind === 'clip' ? 0 : 0.5;
  const centre = (e: PE) => { const r = (e.currentTarget as HTMLElement).closest('[data-frame]')!.getBoundingClientRect(); return { x: r.left + box.x * k, y: r.top + box.y * k }; };
  const scale = (e: PE) => { const c = centre(e), d0 = Math.max(4, Math.hypot(e.clientX - c.x, e.clientY - c.y)); grab(e, (m) => change({ scale: Math.min(10, Math.max(0.02, base.scale * (Math.hypot(m.clientX - c.x, m.clientY - c.y) / d0))) })); };
  const turn = (e: PE) => { const c = centre(e), a0 = Math.atan2(e.clientY - c.y, e.clientX - c.x); grab(e, (m) => { const r = base.rotation + ((Math.atan2(m.clientY - c.y, m.clientX - c.x) - a0) * 180) / Math.PI, s = Math.round(r / 45) * 45; return change({ rotation: Math.abs(r - s) < 3 ? s : Math.round(r * 10) / 10 }); }); };
  const dot = 'absolute size-3 rounded-full border border-black/50 bg-white touch-none';
  return <div data-frame className="pointer-events-none absolute inset-0"><div className="absolute" style={{ left: box.x * k, top: box.y * k, width: Math.max(10, box.w * k), height: Math.max(10, box.h * k), transform: `translate(-50%, -50%) rotate(${box.r}deg)` }}>
    <div role="presentation" className="pointer-events-auto absolute inset-0 cursor-move touch-none border border-white/90 shadow-[0_0_0_1px_rgba(0,0,0,.45)]" onPointerDown={(e) => grab(e, (_, dx, dy) => change({ x: near(base.x + dx / W, mid, W), y: near(base.y + dy / H, mid, H) }))} />
    {(['-top-1.5 -left-1.5 cursor-nwse-resize', '-top-1.5 -right-1.5 cursor-nesw-resize', '-bottom-1.5 -left-1.5 cursor-nesw-resize', '-right-1.5 -bottom-1.5 cursor-nwse-resize'] as const).map((c) => <span key={c} title="Drag to resize" className={`pointer-events-auto ${dot} ${c}`} onPointerDown={scale} />)}<span title="Drag to rotate" className={`pointer-events-auto ${dot} left-1/2 -translate-x-1/2 cursor-grab ${f.kind === 'clip' ? 'top-3' : '-top-6'}`} onPointerDown={turn} /></div></div>;
}

/** What the preview is still working on, and what only shows in a rendered video. */
function Notices({ needs }: { needs: { id: string; copy: PreparedCopy | undefined }[] }) {
  const t = useView(), id = useEditor((s) => s.project!.id), busy = needs.filter((n) => n.copy?.status !== 'ready' && n.copy?.status !== 'failed'), failed = needs.filter((n) => n.copy?.status === 'failed'), pictures = [...t.clips, ...t.overlays];
  const only = [pictures.some((x) => x.motionBlur > 0) && 'Motion blur', pictures.some((x) => x.grade.grain > 0) && 'Film grain'].filter(Boolean).join(' and '), loud = t.masterVolume > 1 || t.audio.some((a) => a.volume * t.masterVolume > 1) || t.clips.some((c) => c.kind === 'video' && c.volume * t.masterVolume > 1);
  const again = () => attempt(async () => { for (const n of failed) { const r = await call('POST', `/projects/${id}/prepared/retry`, { key: n.id }); useEditor.setState((s) => (s.project?.id === id ? { project: { ...s.project, prepared: { ...s.project.prepared, ...r.prepared } } } : {})); } });
  if (!busy.length && !failed.length && !only && !loud) return null;
  return <div className="space-y-0.5 px-4 pb-1 text-center text-xs text-mute">{busy.length > 0 && <p role="status" className="flex items-center justify-center gap-1.5"><LoaderCircle className="size-3 animate-spin text-accent" />Preparing the preview of {busy.length === 1 ? 'an effect' : `${busy.length} effects`}, {Math.round((busy.reduce((a, n) => a + (n.copy?.progress ?? 0), 0) / busy.length) * 100)}%. Until then it shows without {busy.length === 1 ? 'it' : 'them'}.</p>}
    {failed.length > 0 && <p className="flex items-center justify-center gap-2 text-bad"><span className="truncate">An effect could not be prepared: {failed[0].copy!.error}</span><button className="inline-flex shrink-0 items-center gap-1 underline" onClick={again}><RotateCcw className="size-3" />Try again</button></p>}
    {(only || loud) && <p>{[only && `${only} ${only.includes(' and ') ? 'show' : 'shows'} in rendered video, not here.`, loud && 'Sound above 100% is only louder in rendered video.'].filter(Boolean).join(' ')} Use Quick render to check the exact result.</p>}</div>;
}
export function Monitor() {
  const t = useView(), aim = useEditor((s) => !!s.aim), assets = useEditor((s) => s.project!.assets), copies = useEditor((s) => s.project!.prepared), playing = useFrame((s) => s.playing), lay = useMemo(() => lengthOf(t), [t]), total = Math.max(1, lay.totalFrames), box = useRef<HTMLDivElement>(null), [size, setSize] = useState({ w: 0, h: 0 }), [mute, setMute] = useState(false);
  const used = useMemo(() => JSON.stringify([...new Set([...t.clips.flatMap((c) => [c.assetId, c.card?.logoAssetId, c.background.imageAssetId]), ...t.overlays.map((o) => o.assetId), ...t.audio.map((a) => a.assetId)].filter(Boolean))]), [t]);
  const media = useMemo(() => Object.fromEntries((JSON.parse(used) as string[]).flatMap((id) => { const a = assets.find((x) => x.id === id); return a ? [[id, a]] : []; })), [used, assets]);
  const needs = useMemo(() => prepsFor(t, Object.values(media)).map((p) => { const id = `${p.assetId}/${prepKey(p)}`; return { id, copy: copies[id] as PreparedCopy | undefined }; }), [t, media, copies]), ready = JSON.stringify(needs.flatMap((n) => (n.copy?.status === 'ready' ? [[n.id, n.copy.url]] : [])));
  const props = useMemo(() => ({ timeline: t, media, prepared: Object.fromEntries(JSON.parse(ready)) as Record<string, string> }), [t, media, ready]);
  useEffect(() => { const o = new ResizeObserver(([e]) => { const { width: W, height: H } = e.contentRect, k = Math.min(W / t.width, H / t.height); setSize({ w: Math.floor(t.width * k), h: Math.floor(t.height * k) }); }); o.observe(box.current!); return () => o.disconnect(); }, [t.width, t.height]);
  const attach = (p: any) => { if (player.current === p) return; player.current = p; if (!p) return; p.addEventListener('frameupdate', (e: any) => useFrame.setState({ frame: e.detail.frame })); p.addEventListener('play', () => useFrame.setState({ playing: true })); for (const n of ['pause', 'ended']) p.addEventListener(n, () => useFrame.setState({ playing: false })); };
  useEffect(() => { const stop = () => player.current?.pause(); document.addEventListener('ave-pause', stop); return () => { document.removeEventListener('ave-pause', stop); useFrame.setState({ playing: false }); }; }, []);
  useEffect(() => { if (useFrame.getState().frame >= total) seek(total / t.fps, t.fps, total); }, [total, t.fps]);
  const step = (n: number) => { player.current?.pause(); seek((useFrame.getState().frame + n) / t.fps, t.fps, total); };
  return <section aria-label="Preview" className="flex h-full min-h-0 flex-col overflow-hidden"><div ref={box} className="relative m-3 mb-1 min-h-0 flex-1"><div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" style={{ width: size.w, height: size.h }}><div className="size-full overflow-hidden rounded bg-black">{size.w > 0 && <Player ref={attach} component={Preview} inputProps={props} durationInFrames={total} fps={t.fps} compositionWidth={t.width} compositionHeight={t.height} style={{ width: size.w, height: size.h }} acknowledgeRemotionLicense numberOfSharedAudioTags={12} spaceKeyToPlayOrPause={false} doubleClickToFullscreen={false} errorFallback={({ error }) => <div className="grid size-full place-items-center p-8 text-center text-3xl text-soft">The preview could not show this moment. {error.message}</div>} />}</div>{size.w > 0 && (aim ? <Aim w={size.w} h={size.h} /> : <Handles w={size.w} h={size.h} />)}</div></div>
    <Notices needs={needs} />
    <div className="flex shrink-0 items-center justify-center gap-1.5 px-3 pb-2"><Button kind="ghost" size="icon" aria-label="Back to start" title="Back to start (Home)" onClick={() => seek(0, t.fps, total)}><SkipBack className="size-4" /></Button><Button kind="ghost" size="icon" aria-label="One frame back" title="One frame back (Left arrow)" onClick={() => step(-1)}><StepBack className="size-4" /></Button><Button size="icon" className="size-10 rounded-full" disabled={!lay.totalFrames} aria-label={playing ? 'Pause' : 'Play'} title="Play or pause (Space)" onClick={(e) => player.current?.toggle(e as any)}>{playing ? <Pause className="size-4" /> : <Play className="size-4" />}</Button><Button kind="ghost" size="icon" aria-label="One frame forward" title="One frame forward (Right arrow)" onClick={() => step(1)}><StepForward className="size-4" /></Button><Button kind="ghost" size="icon" aria-label={mute ? 'Turn sound on' : 'Mute preview'} title="Mute preview" onClick={() => { if (mute) player.current?.unmute(); else player.current?.mute(); setMute(!mute); }}>{mute ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}</Button><Time fps={t.fps} total={lay.totalFrames} /><Button kind="ghost" size="icon" aria-label="Full screen" title="Full screen" onClick={() => player.current?.requestFullscreen()}><Maximize className="size-4" /></Button></div></section>;
}

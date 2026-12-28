import { STYLES } from '@ave/shared';
import clsx from 'clsx';
import { AudioLines, Captions, ChevronLeft, ClipboardList, Download, Film, Gauge, History as Clock, Layers, Palette, Redo2, SlidersHorizontal, Sparkles, Type, Undo2, WandSparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Offline } from '../App';
import { call } from '../lib/api';
import { attempt, fed, onEvent, useApp } from '../lib/store';
import { Button, Loading, Problem } from '../lib/ui';
import { Chat } from './Chat';
import { ExportDialog, History, QuickRender } from './Dialogs';
import { Monitor } from './Monitor';
import { type Tool, copySelected, duplicateSelected, lengthOf, paste, player, proposal, removeSelected, seek, splitHere, trimHere, useClipboard, useEditor, useFrame, useView } from './state';
import { Timeline } from './Timeline';
import { PANELS } from './Tools';

const TOOLS: [Tool, string, typeof Film][] = [['brief', 'Brief', ClipboardList], ['media', 'Media', Film], ['style', 'Style', Palette], ['adjust', 'Adjust', SlidersHorizontal], ['effects', 'Effects', WandSparkles], ['text', 'Text', Type], ['audio', 'Audio', AudioLines], ['captions', 'Subtitles', Captions], ['brand', 'Layers', Layers]];
function Name() { const p = useEditor((s) => s.project!), [v, setV] = useState(p.name); useEffect(() => { document.title = `${p.name} | AI Video Editor`; setV(p.name); }, [p.name]); const save = () => { const n = v.trim(); if (!n || n === p.name) return setV(p.name); void attempt(async () => { await call('PATCH', `/projects/${p.id}`, { name: n }); useEditor.setState((s) => ({ project: { ...s.project!, name: n } })); }); }; return <input aria-label="Project name" value={v} maxLength={120} onChange={(e) => setV(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} className="h-8 min-w-0 flex-1 truncate rounded-md bg-transparent px-2 font-medium hover:bg-hover focus:bg-ink focus:outline-none sm:max-w-72" />; }

/** The automatic first cut starts by itself when the files added with the project have arrived. */
function FirstCut() {
  const p = useEditor((s) => s.project!), ups = useApp((s) => s.uploads).filter((u) => u.projectId === p.id && u.state !== 'done'), sent = useRef(false), r = p.recipe, sending = ups.some((u) => u.state === 'sending' || u.state === 'waiting'), failed = ups.some((u) => u.state === 'failed'), any = p.assets.some((a) => a.projectId === p.id), saw = fed.has(p.id);
  const go = () => { sent.current = true; void attempt(async () => { await call('POST', `/projects/${p.id}/start`); await useEditor.getState().refresh(); }); };
  useEffect(() => { if (r && !r.started && !r.done && saw && !sending && !failed && any && !sent.current) go(); });
  if (!r || (r.done && !r.error)) return null; if (r.done) return <div className="p-3"><Problem>The automatic first cut stopped: {r.error}</Problem></div>;
  const name = STYLES.find((s) => s.id === r.styleId)?.name, waiting = !r.started && !sending && (failed || !saw);
  return <div role="status" className="flex flex-wrap items-center gap-3 border-b border-line bg-accent-soft px-4 py-2 text-[13px]"><Sparkles className="size-4 text-accent" /><span className="flex-1">{waiting ? `A ${name} first cut is set up for this project.` : `Making your ${name} first cut. ${sending ? 'Uploading files' : 'Analysing footage'}.`}</span>{waiting && any && <Button size="sm" onClick={go}>Make it with these files</Button>}</div>;
}
function Actions() {
  const p = useEditor((s) => s.project!), pending = useEditor((s) => s.pending), draft = useEditor((s) => !!proposal(s)), { undo, redo } = useEditor.getState(), [open, setOpen] = useState<'' | 'export' | 'quick' | 'history'>(''), none = !p.timeline.clips.length;
  return <><span aria-live="polite" className="hidden text-xs text-mute lg:block">{pending ? 'Saving' : 'All changes saved'}</span><Button kind="ghost" size="icon" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!p.canUndo} onClick={undo}><Undo2 className="size-4" /></Button><Button kind="ghost" size="icon" aria-label="Redo" title="Redo (Ctrl+Y)" disabled={!p.canRedo} onClick={redo}><Redo2 className="size-4" /></Button><Button kind="ghost" size="icon" aria-label="Edit history" title="Edit history" onClick={() => setOpen('history')}><Clock className="size-4" /></Button><Button size="sm" disabled={none} title={draft ? 'Renders the saved version, not the proposal' : 'Render a small version to check the result'} onClick={() => setOpen('quick')}><Gauge className="size-4" /><span className="hidden md:inline">Quick render</span></Button><Button kind="main" size="sm" disabled={none} onClick={() => setOpen('export')}><Download className="size-4" />Export</Button>
    {open === 'export' && <ExportDialog onClose={() => setOpen('')} />}{open === 'quick' && <QuickRender onClose={() => setOpen('')} />}{open === 'history' && <History onClose={() => setOpen('')} />}</>;
}
function Keys() {
  const t = useView(), total = Math.max(1, lengthOf(t).totalFrames);
  useEffect(() => { const f = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement; if (document.querySelector('dialog[open]') || el.isContentEditable || /^(TEXTAREA|SELECT)$/.test(el.tagName) || (el.tagName === 'INPUT' && !/^(range|checkbox)$/.test((el as HTMLInputElement).type))) return;
    const s = useEditor.getState(), fr = useFrame.getState().frame / t.fps, k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey, range = el.tagName === 'INPUT';
    if (mod && k === 'z') { e.preventDefault(); void (e.shiftKey ? s.redo() : s.undo()); } else if (mod && k === 'y') { e.preventDefault(); void s.redo(); } else if (mod && k === 'c') { if (!getSelection()?.toString() && copySelected()) e.preventDefault(); } else if (mod && k === 'x') { if (copySelected()) { e.preventDefault(); void removeSelected(); } } else if (mod && k === 'v') { if (useClipboard.getState().held) { e.preventDefault(); void paste(); } } else if (mod && k === 'd') { e.preventDefault(); void duplicateSelected(); } else if (mod && k === 'a') { e.preventDefault(); const group = [...t.clips.map((x) => ({ kind: 'clip' as const, id: x.id })), ...t.overlays.map((x) => ({ kind: 'overlay' as const, id: x.id })), ...t.texts.map((x) => ({ kind: 'text' as const, id: x.id })), ...t.audio.map((x) => ({ kind: 'audio' as const, id: x.id })), ...t.effects.map((x) => ({ kind: 'effect' as const, id: x.id }))]; useEditor.setState({ group, selection: group.at(-1) ?? null }); } else if (mod || e.altKey) return;
    else if (k === ' ' && !range) { e.preventDefault(); if (el.tagName === 'BUTTON') el.blur(); player.current?.toggle(); } else if (k === 's' && t.clips.length) void splitHere(); else if (k === 'delete' || k === 'backspace') { if (s.selection) { e.preventDefault(); void removeSelected(); } } else if (k === 'd') void duplicateSelected(); else if (k === 'q' || k === 'w') void trimHere(k === 'q' ? 'start' : 'end');
    else if (k === 'escape') s.select(null); else if (k === 'home') seek(0, t.fps, total); else if (k === 'end') seek(total / t.fps, t.fps, total); else if (!range && (k === 'arrowleft' || k === 'arrowright')) { e.preventDefault(); seek(fr + ((k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? t.fps : 1)) / t.fps, t.fps, total); }
  }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }, [t, total]); return null;
}
export default function Editor() {
  const { id } = useParams(), { project: p, error, tool, open } = useEditor(), online = useApp((s) => s.online), [side, setSide] = useState<'tools' | 'timeline' | 'chat'>('timeline'), selection = useEditor((s) => s.selection), loadJobs = useApp((s) => s.loadJobs);
  useEffect(() => { void open(id!); void loadJobs().catch(() => {}); }, [id, open, loadJobs]);
  useEffect(() => onEvent((e) => { const s = useEditor.getState(); if (!s.project) return; if (e.type === 'reconnected') return void s.refresh().catch(() => {}); if (e.type === 'asset') return s.setAsset(e.asset as any); if (e.type === 'prepared') return s.setPrepared(`${e.assetId}/${e.key}`, e.copy); if (e.type === 'project' && e.projectId === s.project.id) return useEditor.setState({ project: { ...s.project, brief: e.brief, guideId: e.guideId, guides: e.guides } }); if (e.type === 'chat' && e.projectId === s.project.id) return s.setChat(e.message); if (e.type === 'timeline' && e.projectId === s.project.id && !s.pending) { useEditor.setState({ project: { ...s.project, revision: e.revision, timeline: e.timeline, canUndo: e.canUndo, canRedo: e.canRedo } }); if (s.project.recipe && !s.project.recipe.done) void s.refresh().catch(() => {}); } }), []);
  if (error) return <div className="mx-auto max-w-md space-y-4 px-6 py-24"><Problem>{error}</Problem><Link to="/projects" className="text-accent hover:underline">Back to My Projects</Link></div>;
  if (!p || p.id !== id) return <Loading what="the project" />;
  const Panel = PANELS[tool];
  return <div className="flex h-dvh flex-col overflow-hidden"><Keys />{!online && <Offline />}
    <header className="flex h-12 shrink-0 items-center gap-1.5 border-b border-line bg-panel px-2 sm:gap-2 sm:px-3"><Link to="/projects" aria-label="Back to My Projects" title="Back to My Projects" className="grid size-8 shrink-0 place-items-center rounded-lg text-soft hover:bg-hover hover:text-fg"><ChevronLeft className="size-5" /></Link><Name /><span className="hidden flex-1 sm:block" /><Actions /></header><FirstCut />
    <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,42fr)_auto_minmax(0,58fr)] lg:grid-cols-[21rem_minmax(0,1fr)_21rem] lg:grid-rows-[minmax(0,1fr)_minmax(13rem,34vh)]">
      <div className="min-h-0 lg:col-start-2 lg:row-start-1"><Monitor /></div>
      <div role="tablist" aria-label="Editor panels" className="flex border-y border-line bg-panel lg:hidden">{(['timeline', 'tools', 'chat'] as const).map((k) => <button key={k} role="tab" aria-selected={side === k} onClick={() => setSide(k)} className={clsx('h-11 flex-1 border-b-2 font-medium', side === k ? 'border-accent' : 'border-transparent text-mute')}>{{ timeline: 'Timeline', tools: 'Tools', chat: 'AI editor' }[k]}</button>)}</div>
      <aside aria-label="Editing tools" className={clsx('min-h-0 border-line bg-panel lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:flex lg:border-r', side === 'tools' ? 'flex' : 'hidden')}><nav aria-label="Tools" className="flex w-16 shrink-0 flex-col gap-1 overflow-y-auto border-r border-line p-1.5">{TOOLS.map(([k, label, Icon]) => <button key={k} aria-current={tool === k} onClick={() => useEditor.setState({ tool: k })} className={clsx('flex shrink-0 flex-col items-center gap-1 rounded-lg py-2 text-[10.5px]', tool === k ? 'bg-hover text-fg' : 'text-mute hover:text-fg')}><Icon className="size-[18px]" />{label}</button>)}</nav><div key={tool} className="min-w-0 flex-1 overflow-y-auto"><Panel /></div></aside>
      <div className={clsx('min-h-0 border-line lg:col-start-3 lg:row-span-2 lg:row-start-1 lg:block lg:border-l', side !== 'chat' && 'hidden')}><Chat /></div>
      <div className={clsx('relative min-h-0 border-line lg:col-start-2 lg:row-start-2 lg:block lg:border-t', side !== 'timeline' && 'hidden')}><Timeline />{selection && <Button size="sm" className="absolute right-3 bottom-3 z-30 lg:hidden" onClick={() => setSide('tools')}>Edit selection</Button>}</div>
    </div></div>;
}

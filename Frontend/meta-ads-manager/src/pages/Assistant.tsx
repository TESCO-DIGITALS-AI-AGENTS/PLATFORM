import { Check, FileBarChart, Loader2, PenLine, Plus, Send, Sparkles, Square, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import type { Event } from '../../../../Backend/meta-ads-manager/backend/src/ai/agent';
import { Markdown } from '../components/Markdown';
import { STATUS, type ActionItem } from '../components/Review';
import { Badge, Button, Note, Select } from '../components/ui';
import { BASE, api, useApi } from '../lib/api';
import { useApp } from '../lib/app';
type Msg = { role: 'user'; text: string } | { role: 'assistant'; blocks: Event[] };
const ASK = ['Show my best-performing campaign this month.', 'Reduce unnecessary spend.', 'Create a campaign for my product.', 'Generate five new ad variations.', 'Prepare a weekly client report.', 'Why is my CPC increasing?'];
function ActionCard({ id }: { id: string }) {
  const r = useApi<ActionItem>(`/actions/${id}`), { review } = useApp(), a = r.data; if (r.error) return <Note tone="bad">{r.error.message}</Note>; if (!a) return <div className="h-20 bg-sunk rounded-xl animate-pulse" />; const [t, tone] = STATUS[a.status];
  return <div className="border border-line rounded-xl p-3.5 bg-card space-y-2"><div className="flex flex-wrap items-center justify-between gap-2"><b className="font-semibold min-w-0 break-words">{a.preview.title}</b><Badge tone={tone}>{t}</Badge></div><ul className="text-[13px]">{a.preview.lines.slice(0, 3).map((l) => <li key={l.label} className="break-words line-clamp-2"><span className="text-soft">{l.label}:</span> {l.before && <span className="text-soft line-through">{l.before}</span>} <b className="font-medium">{l.after}</b></li>)}</ul>{a.error && <p className="text-bad text-[13px]">{a.error}</p>}<Button small kind={a.status === 'pending' ? 'primary' : 'plain'} onClick={() => review(a, r.setData)}>{a.status === 'pending' ? 'Review and decide' : 'See details'}</Button></div>;
}
const Out = ({ to, icon, children }: { to: string; icon: React.ReactNode; children: React.ReactNode }) => <Link to={to} className="flex items-center gap-2.5 border border-line rounded-xl p-3.5 bg-card hover:bg-sunk font-medium">{icon}<span className="min-w-0">{children}</span></Link>;
function Block({ b }: { b: Event }) {
  if (b.type === 'text') return b.text.trim() ? <Markdown text={b.text} /> : null;
  if (b.type === 'step') return <div className="flex items-center gap-2 text-soft text-[13px]">{b.state === 'running' ? <Loader2 size={14} className="animate-spin" /> : b.state === 'done' ? <Check size={14} className="text-good" /> : <X size={14} className="text-bad" />}{b.label}{b.state === 'failed' && ' (did not work)'}</div>;
  if (b.type === 'action') return <ActionCard id={b.id} />;
  if (b.type === 'draft') return <Out to={`/builder/${b.id}`} icon={<Sparkles size={17} />}>Open the draft "{b.name}"</Out>;
  if (b.type === 'report') return <Out to={`/reports?id=${b.id}`} icon={<FileBarChart size={17} />}>Open the {b.name}</Out>;
  return <Out to="/copy" icon={<PenLine size={17} />}>Open the new ad texts</Out>;
}
export default function Assistant() {
  const { id } = useParams(), go = useNavigate(), at = useLocation(), chats = useApi<{ _id: string; title: string }[]>('/chats'), { fail, refresh, status } = useApp(), [msgs, set] = useState<Msg[]>([]), [text, setText] = useState(''), [live, setLive] = useState(false), stop = useRef<AbortController | null>(null), end = useRef<HTMLDivElement>(null), mine = useRef<string | null>(null), asked = useRef(false);
  useEffect(() => { if (!id) { if (!live) set([]); return; } if (mine.current === id) return; mine.current = id; stop.current?.abort(); set([]); api<{ view: Msg[] }>(`/chats/${id}`).then((c) => mine.current === id && set(c.view), (e) => { fail(e); go('/assistant', { replace: true }); }); }, [id]);
  useEffect(() => () => stop.current?.abort(), []);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs]);
  const send = async (t: string) => {
    if (!t.trim() || live) return; setLive(true); setText(''); const c = new AbortController(); stop.current = c; let chat = id;
    try {
      if (!chat) { chat = (await api('/chats', { body: {} }))._id as string; mine.current = chat; go(`/assistant/${chat}`, { replace: true }); }
      set((m) => [...m, { role: 'user', text: t }, { role: 'assistant', blocks: [] }]);
      const add = (e: Event) => set((m) => { const last = m.at(-1); if (last?.role !== 'assistant') return m; const b = [...last.blocks], l = b.at(-1); if (e.type === 'text' && l?.type === 'text') b[b.length - 1] = { ...l, text: l.text + e.text }; else { const i = e.type === 'step' ? b.findIndex((x) => x.type === 'step' && x.id === e.id) : -1; if (i >= 0) b[i] = e; else b.push(e); } return [...m.slice(0, -1), { role: 'assistant', blocks: b }]; });
      const r = await fetch(`${BASE}/api/chats/${chat}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: t }), signal: c.signal });
      if (!r.ok || !r.body) { const j = await r.json().catch(() => null); add({ type: 'text', text: j?.error ?? 'Something went wrong. Try again.' }); return; }
      const rd = r.body.pipeThrough(new TextDecoderStream()).getReader(); let buf = '', ended = false;
      for (;;) { const { done, value } = await rd.read(); if (done) break; buf += value; const parts = buf.split('\n\n'); buf = parts.pop()!; for (const p of parts) if (p.startsWith('data: ')) { const e = JSON.parse(p.slice(6)); if (e.type === 'end') ended = true; else add(e); } }
      if (!ended) add({ type: 'text', text: '\n\nThe connection ended before the answer was finished. Open the chat again to see what was saved.' });
    } catch (e) { if ((e as Error).name !== 'AbortError') fail(e); } finally { if (stop.current === c) { setLive(false); stop.current = null; } chats.reload(); refresh().catch(() => {}); }
  };
  useEffect(() => { const q = (at.state as { ask?: string } | null)?.ask; if (q && !asked.current) { asked.current = true; go(at.pathname, { replace: true, state: null }); setText(q); } }, []);
  const waiting = live && msgs.at(-1)?.role === 'assistant' && !(msgs.at(-1) as { blocks: Event[] }).blocks.some((b) => b.type !== 'step' || b.state === 'running');
  return (
    <div className="h-full flex flex-col max-w-4xl mx-auto px-4 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-2 py-4"><h1 className="text-xl">AI Marketing Assistant</h1><div className="flex gap-2 min-w-0">{!!chats.data?.length && <Select aria-label="Earlier chats" className="!w-52 min-w-0" value={id ?? ''} onChange={(e) => go(e.target.value ? `/assistant/${e.target.value}` : '/assistant')}><option value="">Earlier chats</option>{chats.data.map((c) => <option key={c._id} value={c._id}>{c.title}</option>)}</Select>}<Button disabled={live} onClick={() => { mine.current = null; set([]); go('/assistant'); }}><Plus size={16} />New chat</Button></div></header>
      <div className="flex-1 overflow-y-auto space-y-6 pb-4" aria-live="polite" aria-busy={live}>
        {!msgs.length && !id && <div className="py-8"><h2 className="text-lg">What do you want to know or change?</h2><p className="text-soft max-w-xl">I read your Meta account, explain what I see and prepare changes. {status?.settings.mode === 'manual' ? 'Manual mode is on, so I only advise.' : status?.settings.mode === 'automation' ? 'Automation mode is on, so small changes inside your limits can happen without asking.' : 'You approve every change before it happens.'}</p><div className="grid sm:grid-cols-2 gap-2 mt-4">{ASK.map((q) => <button key={q} type="button" className="text-left border border-line bg-card rounded-xl px-4 py-3 hover:bg-sunk" onClick={() => send(q)}>{q}</button>)}</div>{status && !status.claude.ready && <div className="mt-4"><Note tone="warn">The assistant needs the Claude API key. Add ANTHROPIC_API_KEY to the .env file and restart the app.</Note></div>}</div>}
        {msgs.map((m, i) => (m.role === 'user' ? <div key={i} className="flex justify-end"><p className="bg-accent-bg rounded-2xl rounded-br-md px-4 py-2.5 max-w-[85%] whitespace-pre-wrap break-words">{m.text}</p></div> : <div key={i} className="space-y-3 max-w-full">{m.blocks.map((b, j) => <Block key={b.type === 'step' || b.type === 'action' ? b.id : j} b={b} />)}</div>))}
        {waiting && <div className="flex items-center gap-2 text-soft"><Loader2 size={16} className="animate-spin" />Thinking</div>}<div ref={end} />
      </div>
      <form className="flex items-end gap-2 py-3 border-t border-line" onSubmit={(e) => { e.preventDefault(); send(text); }}><textarea aria-label="Message" rows={Math.min(6, text.split('\n').length)} value={text} maxLength={8000} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(text); } }} placeholder="Ask about your ads or describe a change" className="flex-1 resize-none rounded-xl border border-line bg-card px-4 py-2.5" />{live ? <Button className="min-h-11" onClick={() => stop.current?.abort()}><Square size={15} />Stop</Button> : <Button type="submit" kind="primary" className="min-h-11" disabled={!text.trim()} aria-label="Send"><Send size={17} /></Button>}</form>
    </div>
  );
}

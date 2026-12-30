import { CheckCircle2, ExternalLink, Sparkles, Trash2, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, when } from '../lib/api';
import { useApp } from '../lib/app';
import { CREATES, KIND, STATE, titleOf, writeWith, type Handover, type Item, type Kind, type Measured, type Review } from '../lib/instagram';
import { Badge, Button, CopyButton, Field, Input, Modal, Note, Textarea } from './ui';

/** Counts and blockers while typing. They come from the server, so they are the same rules the approval uses. */
export function useMeasure(text: string, kind: Kind) {
  const [m, set] = useState<Measured | null>(null);
  useEffect(() => { const c = new AbortController(), t = setTimeout(() => api('/instagram/measure', { body: { text, kind }, signal: c.signal }).then(set, () => {}), 350); return () => { clearTimeout(t); c.abort(); }; }, [text, kind]);
  return m;
}
export const Counts = ({ m }: { m: Measured | null }) => m && <p className="text-soft text-[13px] nums"><span className={m.characters > m.limit ? 'text-bad font-semibold' : ''}>{m.characters} of {m.limit} characters</span>{m.human && `, sounds human: ${m.human.score} of 100`}{m.stock.length > 0 && <span className="text-warn">, stock phrases: {m.stock.join(', ')}</span>}{m.avoided.length > 0 && <span className="text-warn">, words you never say: {m.avoided.join(', ')}</span>}</p>;
/** Numbers that the person never gave could be made up. */
export const Verify = ({ r }: { r: Review }) => r && r.numbers.length > 0 ? <Note tone="warn">Check {r.numbers.length === 1 ? 'this number' : 'these numbers'}, which you did not give: {r.numbers.join(', ')}</Note> : null;

/** Edit and approve one draft. The app cannot post to Instagram, so the last step is always the person's. */
export function ItemDialog({ item: start, onClose, onChange }: { item: Item; onClose: () => void; onChange: () => void }) {
  const [i, setItem] = useState(start), [text, setText] = useState(start.text), [date, setDate] = useState(start.plannedFor ?? ''), [time, setTime] = useState(start.time ?? ''), [topic, setTopic] = useState(start.topic ?? ''), [url, setUrl] = useState(''), [busy, setBusy] = useState(''), [ask, setAsk] = useState(false);
  const { say, fail, refresh } = useApp(), go = useNavigate(), m = useMeasure(text, i.kind), fixed = i.status === 'posted', creates = CREATES.includes(i.kind), dirty = text !== i.text || date !== (i.plannedFor ?? '') || time !== (i.time ?? '') || topic !== (i.topic ?? '');
  const take = (x: Item) => { setItem(x); setText(x.text); setDate(x.plannedFor ?? ''); setTime(x.time ?? ''); setTopic(x.topic ?? ''); onChange(); void refresh().catch(() => {}); };
  const run = async (name: string, f: () => Promise<Item>, done?: string) => { setBusy(name); try { take(await f()); if (done) say(done); } catch (e) { fail(e); } finally { setBusy(''); } };
  const save = () => api<Item>(`/instagram/items/${i._id}`, { method: 'PUT', body: { text, topic, plannedFor: date || null, time } }), act = (p: string, body: object = {}) => api<Item>(`/instagram/items/${i._id}/${p}`, { body });
  const next = async (key: string) => { setBusy(key); try { let x = i; if (dirty) { x = await save(); take(x); } const [k, h]: [string, Handover] = key === 'write' ? writeWith(x) : key === 'caption' ? ['caption', { about: x.text }] : ['human', { text: x.text, itemId: x._id, kind: x.kind }]; go(`/instagram/skill/${k}`, { state: h }); } catch (e) { fail(e); setBusy(''); } };
  return <Modal wide title={titleOf(i)} onClose={onClose} footer={
    ask ? <><p className="mr-auto self-center">Delete this from the app?{fixed && ' The post on Instagram stays.'}</p><Button onClick={() => setAsk(false)}>Cancel</Button><Button kind="danger" busy={busy === 'delete'} onClick={async () => { setBusy('delete'); try { await api(`/instagram/items/${i._id}`, { method: 'DELETE' }); onChange(); void refresh().catch(() => {}); onClose(); } catch (e) { fail(e); setBusy(''); } }}>Delete</Button></>
      : <><Button kind="quiet" className="mr-auto" onClick={() => setAsk(true)}><Trash2 size={15} />Delete</Button>
        {dirty && !fixed ? <Button kind="primary" busy={busy === 'save'} onClick={() => run('save', save, 'Saved.')}>Save changes</Button> : <>
          {['idea', 'draft'].includes(i.status) && <Button kind="primary" busy={busy === 'submit'} disabled={!m || m.blockers.length > 0} onClick={() => run('submit', () => act('submit'), 'Waiting for your approval.')}>Send for approval</Button>}
          {['ready', 'approved'].includes(i.status) && <Button busy={busy === 'return'} onClick={() => run('return', () => act('return'))}><Undo2 size={15} />Back to draft</Button>}
          {i.status === 'ready' && <Button kind="primary" busy={busy === 'approve'} onClick={() => run('approve', () => act('approve', { text: i.text }), 'Approved. Copy it and post it on Instagram.')}><CheckCircle2 size={15} />Approve</Button>}</>}</>}>
    <div className="flex flex-wrap items-center gap-2"><Badge>{KIND[i.kind]}</Badge><Badge tone={STATE[i.status][1]}>{STATE[i.status][0]}</Badge>{i.type && <Badge>{i.type}</Badge>}{i.postedAt && <span className="text-soft text-[13px]">{when(i.postedAt)}</span>}{i.url && <a className="inline-flex items-center gap-1 text-accent underline" href={i.url} target="_blank" rel="noreferrer">Open on Instagram<ExternalLink size={13} /></a>}</div>
    {i.context && <details className="border border-line rounded-lg p-3"><summary className="font-medium">What this answers</summary><p className="whitespace-pre-line mt-2 text-soft">{i.context}</p></details>}
    {i.plan && !i.text && <dl className="grid sm:grid-cols-2 gap-3">{([['Hook', i.plan.hook], ['Key message', i.plan.keyMessage], ['Call to action', i.plan.cta], ['Why this topic', i.plan.why], ['From your source', i.plan.quote]] as const).filter(([, v]) => v).map(([k, v]) => <div key={k}><dt className="text-soft text-xs">{k}</dt><dd>{v}</dd></div>)}</dl>}
    {creates && !fixed && <Field label="Topic"><Input value={topic} maxLength={300} onChange={(e) => setTopic(e.target.value)} /></Field>}
    <Field label="Text"><Textarea rows={12} value={text} readOnly={fixed} onChange={(e) => setText(e.target.value)} /></Field><div className="flex flex-wrap items-center justify-between gap-2"><Counts m={m} />{text && <CopyButton text={text} />}</div>
    {!fixed && text !== i.text && ['ready', 'approved'].includes(i.status) && <Note tone="warn">Changing the text removes the approval.</Note>}{!fixed && text && !!m?.blockers.length && <Note tone="warn">{m.blockers.join(' ')}</Note>}
    {creates && !fixed && <><div className="grid grid-cols-2 gap-3 max-w-md"><Field label="Planned day"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field><Field label="Time"><Input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field></div><p className="text-soft text-xs">The plan is a reminder. Nothing is posted by itself.</p></>}
    {!fixed && <div className="flex flex-wrap gap-2">{([...(creates && (topic.trim() || i.plan) && !text ? [['write', `Write this ${KIND[i.kind].toLowerCase()}`]] : []), ...(text.trim().length >= 10 ? [['human', 'Humanize']] : []), ...(text.trim().length >= 10 && ['reel', 'story'].includes(i.kind) ? [['caption', 'Write the caption']] : [])]).map(([k, l]) => <Button key={k} small busy={busy === k} onClick={() => next(k)}><Sparkles size={14} />{l}</Button>)}</div>}
    {i.status === 'approved' && !dirty && <div className="border-t border-line pt-4 space-y-3"><p>Copy the text and {i.kind === 'dm' ? 'send it' : ['comment', 'reply'].includes(i.kind) ? 'paste it under the post' : 'use it for your post'} on Instagram. Then mark it here.</p>
      <div className="flex flex-wrap items-end gap-2">{creates && <Field label="Link to it (optional)" className="flex-1 basis-64"><Input value={url} placeholder="https://www.instagram.com/..." onChange={(e) => setUrl(e.target.value)} /></Field>}<Button busy={busy === 'posted'} onClick={() => run('posted', () => act('posted', { url: url.trim() }), 'Marked as posted.')}>{i.kind === 'dm' ? 'I sent it' : 'I posted it'}</Button></div></div>}
  </Modal>;
}

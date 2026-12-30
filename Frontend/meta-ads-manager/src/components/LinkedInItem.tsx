import { CheckCircle2, ExternalLink, Send, Sparkles, Trash2, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, when } from '../lib/api';
import { useApp } from '../lib/app';
import { KIND, STATE, titleOf, type Handover, type Item, type Measures } from '../lib/linkedin';
import { Badge, Button, CopyButton, Field, Input, Modal, Note, Textarea } from './ui';

/** Counts and blockers while typing. They come from the server, so they are the same rules the approval uses. */
export function useMeasure(text: string, kind = 'post') {
  const [m, set] = useState<(Measures & { blockers: string[] }) | null>(null);
  useEffect(() => { const c = new AbortController(), t = setTimeout(() => api('/linkedin/measure', { body: { text, kind }, signal: c.signal }).then(set, () => {}), 350); return () => { clearTimeout(t); c.abort(); }; }, [text, kind]);
  return m;
}
export const Counts = ({ m, limit }: { m: Measures | null; limit: number }) => m && <p className="text-soft text-[13px] nums"><span className={m.characters > limit ? 'text-bad font-semibold' : ''}>{m.characters} of {limit} characters</span>, {m.words} words, {m.hashtags} {m.hashtags === 1 ? 'hashtag' : 'hashtags'}{m.emDashes > 0 && `, ${m.emDashes} em-dashes`}{m.readingEase !== null && `, reading ease ${m.readingEase} of 100`}{m.aiPhrases.length > 0 && <span className="text-warn">, stock phrases: {m.aiPhrases.join(', ')}</span>}</p>;

/** Edit, approve and publish one post, comment or reply. Every step to LinkedIn starts with a click here. */
export function ItemDialog({ item: start, limit, canPost, onClose, onChange }: { item: Item; limit: number; canPost: boolean; onClose: () => void; onChange: () => void }) {
  const [i, setItem] = useState(start), [text, setText] = useState(start.text), [date, setDate] = useState(start.plannedFor ?? ''), [time, setTime] = useState(start.time ?? ''), [topic, setTopic] = useState(start.topic ?? ''), [url, setUrl] = useState(''), [busy, setBusy] = useState(''), [ask, setAsk] = useState<'' | 'publish' | 'delete'>('');
  const { say, fail, refresh } = useApp(), go = useNavigate(), m = useMeasure(text, i.kind), fixed = ['publishing', 'unsure', 'published'].includes(i.status), post = i.kind === 'post', dirty = text !== i.text || date !== (i.plannedFor ?? '') || time !== (i.time ?? '') || topic !== (i.topic ?? '');
  const take = (x: Item) => { setItem(x); setText(x.text); setDate(x.plannedFor ?? ''); setTime(x.time ?? ''); setTopic(x.topic ?? ''); onChange(); void refresh().catch(() => {}); };
  const run = async (name: string, f: () => Promise<Item>, done?: string) => { setBusy(name); try { take(await f()); if (done) say(done); } catch (e) { fail(e); await api<Item>(`/linkedin/items/${i._id}`).then((x) => { setItem(x); onChange(); }, () => {}); } finally { setBusy(''); setAsk(''); } };
  const save = () => api<Item>(`/linkedin/items/${i._id}`, { method: 'PUT', body: { text, topic, plannedFor: date || null, time } }), act = (p: string, body: object = {}) => api<Item>(`/linkedin/items/${i._id}/${p}`, { body });
  const next = async (key: string) => { setBusy(key); try { if (dirty) take(await save()); const h: Handover = key === 'post' ? { itemId: i._id, contentType: i.type, idea: [i.topic, i.plan?.keyMessage && `Key message: ${i.plan.keyMessage}`, i.plan?.hook && `Hook idea: ${i.plan.hook}`, i.plan?.cta && `Call to action: ${i.plan.cta}`].filter(Boolean).join('\n') } : { itemId: i._id, text }; go(`/linkedin/skill/${key}`, { state: h }); } catch (e) { fail(e); setBusy(''); } };
  return <Modal wide title={titleOf(i)} onClose={onClose} footer={
    ask === 'publish' ? <><p className="mr-auto self-center">Publish this post on LinkedIn now? It will be public.</p><Button onClick={() => setAsk('')}>Cancel</Button><Button kind="primary" busy={busy === 'publish'} onClick={() => run('publish', () => act('publish'), 'Published on LinkedIn.')}><Send size={15} />Publish now</Button></>
      : ask === 'delete' ? <><p className="mr-auto self-center">Delete this from the app?{i.status === 'published' && ' The post on LinkedIn stays.'}</p><Button onClick={() => setAsk('')}>Cancel</Button><Button kind="danger" busy={busy === 'delete'} onClick={async () => { setBusy('delete'); try { await api(`/linkedin/items/${i._id}`, { method: 'DELETE' }); onChange(); void refresh().catch(() => {}); onClose(); } catch (e) { fail(e); setBusy(''); } }}>Delete</Button></>
      : <><Button kind="quiet" className="mr-auto" disabled={i.status === 'publishing'} onClick={() => setAsk('delete')}><Trash2 size={15} />Delete</Button>
        {dirty && !fixed ? <Button kind="primary" busy={busy === 'save'} onClick={() => run('save', save, 'Saved.')}>Save changes</Button> : <>
          {['idea', 'draft'].includes(i.status) && <Button kind="primary" busy={busy === 'submit'} disabled={!m || m.blockers.length > 0} onClick={() => run('submit', () => act('submit'), 'Waiting for your approval.')}>Send for approval</Button>}
          {['ready', 'approved'].includes(i.status) && <Button busy={busy === 'return'} onClick={() => run('return', () => act('return'))}><Undo2 size={15} />Back to draft</Button>}
          {i.status === 'ready' && <Button kind="primary" busy={busy === 'approve'} onClick={() => run('approve', () => act('approve', { text: i.text }), 'Approved. Nothing is published until you press Publish.')}><CheckCircle2 size={15} />Approve</Button>}
          {i.status === 'approved' && post && canPost && <Button kind="primary" onClick={() => setAsk('publish')}><Send size={15} />Publish on LinkedIn</Button>}</>}</>}>
    <div className="flex flex-wrap items-center gap-2"><Badge>{KIND[i.kind]}</Badge><Badge tone={STATE[i.status][1]}>{STATE[i.status][0]}</Badge>{i.type && <Badge>{i.type}</Badge>}{i.publishedAt && <span className="text-soft text-[13px]">{when(i.publishedAt)}</span>}{i.url && <a className="inline-flex items-center gap-1 text-accent underline" href={i.url} target="_blank" rel="noreferrer">Open on LinkedIn<ExternalLink size={13} /></a>}</div>
    {i.error && <Note tone="bad">{i.error}</Note>}
    {i.status === 'unsure' && <div className="flex flex-wrap gap-2"><Button busy={busy === 'posted'} onClick={() => run('posted', () => act('posted'))}>It is on LinkedIn</Button><Button busy={busy === 'not'} onClick={() => run('not', () => act('not-posted'))}>It is not there</Button></div>}
    {i.context && <details className="border border-line rounded-lg p-3"><summary className="font-medium">{i.kind === 'reply' ? 'Your post and the comment' : 'The post you are commenting on'}</summary><p className="whitespace-pre-line mt-2 text-soft">{i.context}</p></details>}
    {i.plan && !i.text && <dl className="grid sm:grid-cols-2 gap-3">{([['Hook', i.plan.hook], ['Key message', i.plan.keyMessage], ['Call to action', i.plan.cta], ['Format', i.plan.format], ['Why this topic', i.plan.why]] as const).filter(([, v]) => v).map(([k, v]) => <div key={k}><dt className="text-soft text-xs">{k}</dt><dd>{v}</dd></div>)}</dl>}
    {post && !fixed && <Field label="Topic"><Input value={topic} maxLength={300} onChange={(e) => setTopic(e.target.value)} /></Field>}
    <Field label="Text"><Textarea rows={12} value={text} readOnly={fixed} onChange={(e) => setText(e.target.value)} /></Field><div className="flex flex-wrap items-center justify-between gap-2"><Counts m={m} limit={limit} />{text && <CopyButton text={text} />}</div>
    {!fixed && dirty && ['ready', 'approved'].includes(i.status) && text !== i.text && <Note tone="warn">Changing the text removes the approval.</Note>}{!fixed && text && !!m?.blockers.length && <Note tone="warn">{m.blockers.join(' ')}</Note>}
    {i.checks && (i.checks.confirm.length > 0 || i.checks.warnings.length > 0) && !dirty && <Note><b className="font-semibold">Confirm before you approve</b><ul className="list-disc pl-4">{[...i.checks.confirm, ...i.checks.warnings].map((x) => <li key={x}>{x}</li>)}</ul></Note>}
    {post && !fixed && <><div className="grid grid-cols-2 gap-3 max-w-md"><Field label="Planned day"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field><Field label="Time"><Input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field></div><p className="text-soft text-xs">The plan is a reminder. Posts are never published by themselves.</p>
      <div className="flex flex-wrap gap-2">{(i.text || text ? [['humanize', 'Humanize'], ['check', 'Check quality'], ['review', 'Review with 5 models'], ['publish', 'Prepare for approval']] : [['post', 'Write this post']]).map(([k, l]) => <Button key={k} small busy={busy === k} onClick={() => next(k)}><Sparkles size={14} />{l}</Button>)}</div></>}
    {i.status === 'approved' && !dirty && <div className="border-t border-line pt-4 space-y-3"><p>{post ? (canPost ? 'Or publish it yourself: copy the text and post it on LinkedIn, then mark it here.' : 'LinkedIn is not connected. Copy the text and post it on LinkedIn, or connect it under LinkedIn Setup.') : 'Copy the text, open the post on LinkedIn and paste it there. LinkedIn does not let this app find other people\'s posts for you.'}</p>
      <div className="flex flex-wrap items-end gap-2"><Field label="Link to it (optional)" className="flex-1 basis-64"><Input value={url} placeholder="https://www.linkedin.com/..." onChange={(e) => setUrl(e.target.value)} /></Field><Button busy={busy === 'posted'} onClick={() => run('posted', () => act('posted', { url: url.trim() }), 'Marked as posted.')}>I posted it</Button></div></div>}
  </Modal>;
}

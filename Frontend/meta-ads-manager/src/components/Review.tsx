import { ArrowRight } from 'lucide-react';
import { useState } from 'react';
import { api, when } from '../lib/api';
import { Badge, Button, Modal, Note } from './ui';

export type ActionItem = { _id: string; op: string; params: any; status: 'pending' | 'running' | 'done' | 'failed' | 'rejected' | 'expired'; source: 'user' | 'ai' | 'automation'; reason?: string; error?: string; auto?: boolean; createdAt: string; decidedAt?: string; result?: any; preview: { title: string; risk: 'medium' | 'high'; warnings: string[]; lines: { label: string; before?: string; after: string }[] } };
export const STATUS: Record<ActionItem['status'], [string, 'plain' | 'good' | 'warn' | 'bad' | 'accent']> = { pending: ['Needs approval', 'warn'], running: ['Working', 'accent'], done: ['Done', 'good'], failed: ['Failed', 'bad'], rejected: ['Declined', 'plain'], expired: ['No longer valid', 'plain'] };
export const Lines = ({ a }: { a: ActionItem }) => <dl className="divide-y divide-line border border-line rounded-lg">{a.preview.lines.map((l, i) => <div key={i} className="px-3 py-2 sm:flex gap-4"><dt className="text-soft sm:w-36 flex-none">{l.label}</dt><dd className="min-w-0 break-words whitespace-pre-line">{l.before !== undefined && l.before !== '' && <><span className="text-soft line-through">{l.before}</span><ArrowRight size={14} className="inline mx-2 text-soft" /></>}<span className="font-medium">{l.after}</span></dd></div>)}</dl>;
export function Review({ action, onClose, onDone }: { action: ActionItem; onClose: () => void; onDone: (a: ActionItem) => void }) {
  const [a, set] = useState(action), [busy, setBusy] = useState(''), [error, setError] = useState('');
  const decide = async (what: 'approve' | 'reject') => { setBusy(what); setError(''); try { const r = await api<ActionItem>(`/actions/${a._id}/${what}`, { body: {} }); set(r); onDone(r); if (what === 'reject') onClose(); } catch (e) { setError((e as Error).message); } finally { setBusy(''); } };
  const [label, tone] = STATUS[a.status];
  return (
    <Modal title={a.preview.title} onClose={busy ? () => {} : onClose} footer={a.status === 'pending' ? <><Button onClick={() => decide('reject')} busy={busy === 'reject'} disabled={!!busy}>Decline</Button><Button kind="primary" onClick={() => decide('approve')} busy={busy === 'approve'} disabled={!!busy}>{busy === 'approve' ? 'Sending to Meta' : 'Approve'}</Button></> : <Button kind="primary" onClick={onClose}>Close</Button>}>
      <div className="flex flex-wrap items-center gap-2"><Badge tone={tone}>{label}</Badge>{a.source !== 'user' && <Badge tone="accent">{a.source === 'ai' ? 'Suggested by Claude' : 'Suggested by the optimizer'}</Badge>}<span className="text-soft text-[13px]">{when(a.createdAt)}</span></div>
      {a.reason && <p>{a.reason}</p>}<Lines a={a} />
      {a.status === 'pending' && a.preview.warnings.map((w) => <Note key={w} tone="warn">{w}</Note>)}
      {a.status === 'done' && <Note tone="good">Done. The change is on Meta now.</Note>}{a.error && <Note tone={a.status === 'failed' ? 'bad' : 'warn'}>{a.error}</Note>}{error && <Note tone="bad">{error}</Note>}
      {a.status === 'pending' && <p className="text-soft text-[13px]">Nothing has been sent to Meta yet.</p>}
    </Modal>
  );
}

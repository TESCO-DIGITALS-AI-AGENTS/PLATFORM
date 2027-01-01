import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ItemDialog } from '../../components/InstagramItem';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, Page, Problem, Tabs } from '../../components/ui';
import { api, day, num, useApi, when } from '../../lib/api';
import { useApp } from '../../lib/app';
import { CREATES, KIND, STATE, titleOf, useHome, type Item, type Metrics } from '../../lib/instagram';

type Tab = 'ready' | 'approved' | 'draft,idea' | 'posted';
const NONE: Record<Tab, string> = { ready: 'Nothing is waiting for approval', approved: 'No approved texts are waiting to be posted', 'draft,idea': 'No drafts yet', posted: 'Nothing marked as posted yet' };
export default function Drafts() {
  const [q, setQ] = useSearchParams(), want = q.get('tab') as Tab | null, tab: Tab = want && want in NONE ? want : 'ready', items = useApi<Item[]>(`/instagram/items?status=${tab}`), h = useHome(), [open, setOpen] = useState<Item | null>(null), [results, setResults] = useState<Item | null>(null);
  const reload = () => { items.reload(); h.reload(); }, c = h.data?.counts ?? {}, n = (...k: (keyof typeof c)[]) => { const t = k.reduce((s, x) => s + (c[x] ?? 0), 0); return t ? ` (${t})` : ''; };
  return <Page title="Drafts & Approvals" note="Approve a text here, copy it, and post it on Instagram yourself.">
    <Tabs<Tab> label="Status" value={tab} onChange={(t) => setQ(t === 'ready' ? {} : { tab: t }, { replace: true })} items={[['ready', `Needs approval${n('ready')}`], ['approved', `Approved${n('approved')}`], ['draft,idea', `Drafts and ideas${n('draft', 'idea')}`], ['posted', `Posted${n('posted')}`]]} />
    {tab === 'posted' && <p className="text-soft"><Link className="text-accent underline" to="/instagram/setup">Instagram Setup</Link> brings in your posts with their numbers. You can also copy them from Instagram Insights. The <Link className="text-accent underline" to="/instagram/skill/audit">Account Auditor</Link> works from them.</p>}
    <Card>{items.error ? <Problem error={items.error} retry={items.reload} /> : !items.data ? <Loading /> : !items.data.length ? <Empty title={NONE[tab]} action={<Link className="text-accent underline" to="/instagram">See all skills</Link>} /> : <ul className="divide-y divide-line -my-2">{items.data.map((i) => <li key={i._id} className="py-3 flex flex-wrap items-center gap-3"><button type="button" onClick={() => setOpen(i)} className="text-left min-w-0 flex-1 basis-72 rounded-lg hover:text-accent"><b className="font-semibold">{titleOf(i)}</b><span className="block text-soft text-[13px]">{KIND[i.kind]}{i.status === 'posted' ? `, ${when(i.postedAt)}` : i.plannedFor ? `, planned for ${day(i.plannedFor)}${i.time ? ` at ${i.time}` : ''}` : `, changed ${when(i.updatedAt)}`}</span></button>
      <Badge tone={STATE[i.status][1]}>{STATE[i.status][0]}</Badge>{i.status === 'posted' && CREATES.includes(i.kind) && <Button small onClick={() => setResults(i)}>{i.metrics ? `${num(i.metrics.views)} views` : 'Enter results'}</Button>}<Button small kind={i.status === 'ready' ? 'primary' : 'plain'} onClick={() => setOpen(i)}>{i.status === 'ready' ? 'Review' : 'Open'}</Button></li>)}</ul>}</Card>
    {open && <ItemDialog key={open._id} item={open} onClose={() => setOpen(null)} onChange={reload} />}
    {results && <Results item={results} onClose={() => setResults(null)} onDone={() => { setResults(null); reload(); }} />}
  </Page>;
}
const F: [keyof Metrics, string][] = [['views', 'Views'], ['reach', 'Accounts reached'], ['likes', 'Likes'], ['comments', 'Comments'], ['saves', 'Saves'], ['shares', 'Shares'], ['follows', 'New followers']];
function Results({ item, onClose, onDone }: { item: Item; onClose: () => void; onDone: () => void }) {
  const [m, set] = useState(() => Object.fromEntries(F.map(([k]) => [k, item.metrics?.[k]?.toString() ?? ''])) as Record<keyof Metrics, string>), [busy, setBusy] = useState(false), { fail, say } = useApp();
  return <Modal title="Results of this post" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" busy={busy} disabled={m.views === ''} onClick={async () => { setBusy(true); try { await api(`/instagram/items/${item._id}/metrics`, { method: 'PUT', body: Object.fromEntries(F.map(([k]) => [k, m[k] === '' ? null : +m[k]])) }); say('Results saved.'); onDone(); } catch (e) { fail(e); setBusy(false); } }}>Save results</Button></>}>
    <p className="text-soft">{titleOf(item)}. Only the views are needed. Leave out what you do not know.</p><div className="grid grid-cols-2 gap-3">{F.map(([k, l]) => <Field key={k} label={l}><Input type="number" min={0} step={1} value={m[k]} onChange={(e) => set({ ...m, [k]: e.target.value })} /></Field>)}</div></Modal>;
}

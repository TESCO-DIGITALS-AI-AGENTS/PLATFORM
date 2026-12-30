import { ChevronLeft, ChevronRight, Plus, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ItemDialog } from '../../components/LinkedInItem';
import { Badge, Button, Loading, Page, Problem } from '../../components/ui';
import { api, day, useApi } from '../../lib/api';
import { useApp } from '../../lib/app';
import { iso, monday, shift, STATE, titleOf, useHome, type Item } from '../../lib/linkedin';

export default function Calendar() {
  const week = (useLocation().state as { week?: string } | null)?.week, [start, set] = useState(() => week ?? monday()), items = useApi<Item[]>(`/linkedin/items?from=${start}&to=${shift(start, 6)}`), h = useHome(), [open, setOpen] = useState<Item | null>(null), [busy, setBusy] = useState(''), { fail } = useApp(), today = iso(new Date());
  const add = async (date: string, type: string) => { setBusy(date); try { setOpen(await api<Item>('/linkedin/items', { body: { kind: 'post', plannedFor: date, type, topic: '' } })); items.reload(); } catch (e) { fail(e); } finally { setBusy(''); } };
  const error = items.error ?? h.error;
  return <Page title="Content Calendar" note="Each day has its own kind of post. The plan reminds you. It never publishes." actions={<><Button aria-label="Earlier week" onClick={() => set(shift(start, -7))}><ChevronLeft size={16} /></Button><span className="font-medium min-w-36 text-center">{day(start)} to {day(shift(start, 6))}</span><Button aria-label="Later week" onClick={() => set(shift(start, 7))}><ChevronRight size={16} /></Button><Button onClick={() => set(monday())}>This week</Button><Link to="/linkedin/skill/plan" className="inline-flex items-center gap-2 rounded-lg bg-accent text-on-accent font-medium min-h-9 px-3.5"><Sparkles size={15} />Plan a week</Link></>}>
    {error ? <Problem error={error} retry={() => { items.reload(); h.reload(); }} /> : !items.data || !h.data ? <Loading rows={7} /> : <ol className="bg-card border border-line rounded-xl shadow-card divide-y divide-line">{h.data.week.map((w, n) => { const date = shift(start, n), list = items.data!.filter((i) => i.plannedFor === date); return <li key={w.day} className="p-4 grid md:grid-cols-[210px_minmax(0,1fr)_auto] gap-x-5 gap-y-2 items-start">
      <div><h2 className="text-[15px] flex items-center gap-2">{w.day}<span className="text-soft font-normal text-[13px]">{day(date)}</span>{date === today && <Badge tone="accent">Today</Badge>}</h2><p className="text-soft text-[13px]">{w.type}. {w.goal}.</p></div>
      <ul className="space-y-2 min-w-0">{list.map((i) => <li key={i._id}><button type="button" onClick={() => setOpen(i)} className="w-full text-left rounded-lg border border-line px-3 py-2 hover:bg-sunk flex flex-wrap items-center gap-x-3 gap-y-1"><span className="flex-1 basis-52 min-w-0">{titleOf(i)}{i.time && <span className="text-soft text-[13px]">, {i.time}</span>}</span><Badge tone={STATE[i.status][1]}>{STATE[i.status][0]}</Badge></button></li>)}{!list.length && <li className="text-soft py-1">Nothing planned</li>}</ul>
      <Button small kind="quiet" busy={busy === date} aria-label={`Add a post on ${w.day}`} onClick={() => add(date, w.type)}><Plus size={15} />Add</Button></li>; })}</ol>}
    {open && h.data && <ItemDialog key={open._id} item={open} limit={h.data.limits.post} canPost={h.data.connection.canPost} onClose={() => setOpen(null)} onChange={items.reload} />}
  </Page>;
}

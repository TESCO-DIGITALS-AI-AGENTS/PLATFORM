import { ChevronLeft, ChevronRight, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ItemDialog } from '../../components/InstagramItem';
import { Badge, Button, Loading, Page, Problem, Select } from '../../components/ui';
import { api, day, useApi } from '../../lib/api';
import { useApp } from '../../lib/app';
import { CREATES, KIND, STATE, titleOf, type Item, type Kind } from '../../lib/instagram';
import { iso, monday, shift } from '../../lib/linkedin';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export default function Calendar() {
  const week = (useLocation().state as { week?: string } | null)?.week, [start, set] = useState(() => week ?? monday()), items = useApi<Item[]>(`/instagram/items?from=${start}&to=${shift(start, 6)}`), [open, setOpen] = useState<Item | null>(null), [busy, setBusy] = useState(''), { fail } = useApp(), today = iso(new Date());
  const add = async (date: string, kind: Kind) => { setBusy(date); try { setOpen(await api<Item>('/instagram/items', { body: { kind, plannedFor: date, topic: '' } })); items.reload(); } catch (e) { fail(e); } finally { setBusy(''); } };
  return <Page title="Instagram Calendar" note="Your week of Reels, posts and Stories. It reminds you. It never posts." actions={<><Button aria-label="Earlier week" onClick={() => set(shift(start, -7))}><ChevronLeft size={16} /></Button><span className="font-medium min-w-36 text-center">{day(start)} to {day(shift(start, 6))}</span><Button aria-label="Later week" onClick={() => set(shift(start, 7))}><ChevronRight size={16} /></Button><Button onClick={() => set(monday())}>This week</Button><Link to="/instagram/skill/plan" className="inline-flex items-center gap-2 rounded-lg bg-accent text-on-accent font-medium min-h-9 px-3.5"><Sparkles size={15} />Plan a week</Link></>}>
    {items.error ? <Problem error={items.error} retry={items.reload} /> : !items.data ? <Loading rows={7} /> : <ol className="bg-card border border-line rounded-xl shadow-card divide-y divide-line">{DAYS.map((name, n) => { const date = shift(start, n), list = items.data!.filter((i) => i.plannedFor === date); return <li key={name} className="p-4 grid md:grid-cols-[170px_minmax(0,1fr)_120px] gap-x-5 gap-y-2 items-start">
      <h2 className="text-[15px] flex flex-wrap items-center gap-2">{name}<span className="text-soft font-normal text-[13px]">{day(date)}</span>{date === today && <Badge tone="accent">Today</Badge>}</h2>
      <ul className="space-y-2 min-w-0">{list.map((i) => <li key={i._id}><button type="button" onClick={() => setOpen(i)} className="w-full text-left rounded-lg border border-line px-3 py-2 hover:bg-sunk flex flex-wrap items-center gap-x-3 gap-y-1"><Badge>{KIND[i.kind]}</Badge><span className="flex-1 basis-52 min-w-0">{titleOf(i)}{i.time && <span className="text-soft text-[13px]">, {i.time}</span>}</span><Badge tone={STATE[i.status][1]}>{STATE[i.status][0]}</Badge></button></li>)}{!list.length && <li className="text-soft py-1">Nothing planned</li>}</ul>
      <Select aria-label={`Add to ${name}`} disabled={busy === date} value="" onChange={(e) => add(date, e.target.value as Kind)}><option value="" disabled>Add</option>{CREATES.map((k) => <option key={k} value={k}>{KIND[k]}</option>)}</Select></li>; })}</ol>}
    {open && <ItemDialog key={open._id} item={open} onClose={() => setOpen(null)} onChange={items.reload} />}
  </Page>;
}

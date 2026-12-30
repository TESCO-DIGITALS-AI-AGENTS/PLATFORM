import { CalendarDays, ChartNoAxesCombined, ChevronRight, ClipboardCheck, Compass, FileSearch, MessageCircle, MessagesSquare, PenLine, Send, UserRoundPen, UsersRound, WandSparkles, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge, Card, Loading, Page, Problem } from '../../components/ui';
import { useApi } from '../../lib/api';
import { iso, NEEDED, STATE, titleOf, useHome, type Item } from '../../lib/linkedin';

export const ICON: Record<string, LucideIcon> = { post: PenLine, comment: MessageCircle, reply: MessagesSquare, profile: UserRoundPen, plan: CalendarDays, engage: UsersRound, humanize: WandSparkles, check: ClipboardCheck, review: FileSearch, publish: Send, growth: ChartNoAxesCombined };
const STEPS: [string, string, string[]][] = [['Plan', 'Decide what to say and to whom', ['plan', 'profile']], ['Create', 'Write it, then make it yours', ['post', 'humanize']], ['Review', 'Find problems before readers do', ['check', 'review', 'publish']], ['Engage and grow', 'Take part, then learn from the results', ['comment', 'reply', 'engage', 'growth']]];
export default function Home() {
  const h = useHome(), today = iso(new Date()), due = useApi<Item[]>(`/linkedin/items?from=${today}&to=${today}`), d = h.data;
  if (h.error) return <Page title="LinkedIn Skills"><Problem error={h.error} retry={h.reload} /></Page>; if (!d) return <Page title="LinkedIn Skills"><Loading /></Page>;
  const missing = NEEDED.filter((k) => !d.profile[k]?.trim()).length, open = (due.data ?? []).filter((i) => i.status !== 'published');
  return <Page title="LinkedIn Skills" note="Eleven assistants for one LinkedIn presence. They prepare, you approve. Nothing is ever published by itself.">
    {(missing > 0 || !d.connection.live || !!d.counts.ready || open.length > 0) && <Card title="Next for you"><ul className="divide-y divide-line">
      {missing > 0 && <Row to="/linkedin/setup" text="Tell the skills who you are" note={`${missing} of ${NEEDED.length} details are still empty. Without them the writing stays general.`} />}
      {!d.connection.live && <Row to="/linkedin/setup" text={d.connection.connected ? 'Connect LinkedIn again' : 'Connect LinkedIn'} note="Only needed to publish from here. You can also copy approved posts." />}
      {!!d.counts.ready && <Row to="/linkedin/posts" text={`${d.counts.ready} waiting for your approval`} />}
      {open.map((i) => <Row key={i._id} to="/linkedin/calendar" text={`Planned for today: ${titleOf(i)}`} badge={<Badge tone={STATE[i.status][1]}>{STATE[i.status][0]}</Badge>} />)}
    </ul></Card>}
    <div className="grid lg:grid-cols-2 gap-5 items-start">{STEPS.map(([title, note, keys]) => <Card key={title} title={title} note={note}><ul className="divide-y divide-line">{keys.map((k) => { const s = d.skills.find((x) => x.key === k)!, I = ICON[k]; return <li key={k}><Link to={`/linkedin/skill/${k}`} className="flex items-center gap-3 py-3 -mx-2 px-2 rounded-lg hover:bg-sunk"><span className="w-9 h-9 flex-none grid place-items-center rounded-lg bg-accent-bg text-accent"><I size={18} /></span><span className="min-w-0 flex-1"><b className="font-semibold">{s.name}</b><span className="block text-soft text-[13px]">{s.summary}</span></span><ChevronRight size={16} className="text-soft flex-none" /></Link></li>; })}</ul></Card>)}</div>
  </Page>;
}
const Row = ({ to, text, note, badge }: { to: string; text: string; note?: string; badge?: React.ReactNode }) => <li><Link to={to} className="flex items-center gap-3 py-2.5 -mx-2 px-2 rounded-lg hover:bg-sunk"><span className="min-w-0 flex-1"><span className="font-medium">{text}</span>{note && <span className="block text-soft text-[13px]">{note}</span>}</span>{badge}<ChevronRight size={16} className="text-soft flex-none" /></Link></li>;

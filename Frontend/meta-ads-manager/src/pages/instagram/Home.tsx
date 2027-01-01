import { AtSign, CalendarDays, ChartNoAxesCombined, ChevronRight, CirclePlay, Clapperboard, GalleryHorizontal, MessageCircle, MessagesSquare, PenLine, Recycle, Send, TrendingUp, UserRoundPen, WandSparkles, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Card, Loading, Page, Problem } from '../../components/ui';
import { useApi } from '../../lib/api';
import { NEEDED, STATE, titleOf, useHome, type Item } from '../../lib/instagram';
import { iso } from '../../lib/linkedin';

const ICON: Record<string, LucideIcon> = { reel: Clapperboard, caption: PenLine, carousel: GalleryHorizontal, story: CirclePlay, comment: MessageCircle, reply: MessagesSquare, dm: Send, plan: CalendarDays, profile: UserRoundPen, audit: ChartNoAxesCombined, repurpose: Recycle, viral: TrendingUp, human: WandSparkles };
const GROUPS: [string, string, string[]][] = [['Research and plan', 'Find out what works, then plan the week', ['viral', 'audit', 'plan', 'profile']], ['Create', 'From one idea to a finished draft', ['reel', 'caption', 'carousel', 'story', 'repurpose']], ['Engage', 'Drafts that you post or send yourself', ['comment', 'reply', 'dm']], ['Finish', 'Before anything goes out', ['human']]];
export default function Home() {
  const h = useHome(), today = iso(new Date()), due = useApi<Item[]>(`/instagram/items?from=${today}&to=${today}`), d = h.data;
  if (h.error) return <Page title="Instagram Skills"><Problem error={h.error} retry={h.reload} /></Page>; if (!d) return <Page title="Instagram Skills"><Loading /></Page>;
  const missing = NEEDED.filter((k) => !d.voice[k]?.trim()).length, open = (due.data ?? []).filter((i) => i.status !== 'posted');
  return <Page title="Instagram Skills" note="Thirteen assistants for one Instagram account. They draft, you approve, and you post.">
    {due.error && <Problem error={due.error} retry={due.reload} />}
    {(missing > 0 || !d.connection.live || !!d.counts.ready || !!d.counts.approved || open.length > 0) && <Card title="Next for you"><ul className="divide-y divide-line">
      {missing > 0 && <Row to="/instagram/voice" text="Teach the skills your voice" note={`${missing} of ${NEEDED.length} important details are empty. Paste a few of your captions to fill most of them.`} />}
      {!d.connection.live && <Row to="/instagram/setup" text={d.connection.connected ? 'Connect Instagram again' : 'Connect your Instagram account'} note="Brings in your posts and their results. Writing works without it." />}
      {!!d.counts.ready && <Row to="/instagram/drafts" text={`${d.counts.ready} waiting for your approval`} />}
      {!!d.counts.approved && <Row to="/instagram/drafts?tab=approved" text={`${d.counts.approved} approved and ready to post`} />}
      {open.map((i) => <Row key={i._id} to="/instagram/calendar" text={`Planned for today: ${titleOf(i)}`} badge={<Badge tone={STATE[i.status][1]}>{STATE[i.status][0]}</Badge>} />)}
    </ul></Card>}
    <div className="grid lg:grid-cols-2 gap-5 items-start">{GROUPS.map(([title, note, keys]) => <Card key={title} title={title} note={note}><ul className="divide-y divide-line">{keys.map((k) => { const s = d.skills.find((x) => x.key === k)!, I = ICON[k] ?? AtSign; return <li key={k}><Link to={`/instagram/skill/${k}`} className="flex items-center gap-3 py-3 -mx-2 px-2 rounded-lg hover:bg-sunk"><span className="w-9 h-9 flex-none grid place-items-center rounded-lg bg-accent-bg text-accent"><I size={18} /></span><span className="min-w-0 flex-1"><b className="font-semibold">{s.name}</b><span className="block text-soft text-[13px]">{s.summary}</span></span><ChevronRight size={16} className="text-soft flex-none" /></Link></li>; })}</ul></Card>)}</div>
  </Page>;
}
const Row = ({ to, text, note, badge }: { to: string; text: string; note?: string; badge?: ReactNode }) => <li><Link to={to} className="flex items-center gap-3 py-2.5 -mx-2 px-2 rounded-lg hover:bg-sunk"><span className="min-w-0 flex-1"><span className="font-medium">{text}</span>{note && <span className="block text-soft text-[13px]">{note}</span>}</span>{badge}<ChevronRight size={16} className="text-soft flex-none" /></Link></li>;

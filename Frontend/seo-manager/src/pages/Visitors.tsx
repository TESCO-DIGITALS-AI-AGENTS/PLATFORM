import { useState } from 'react';
import { Card, Loading, Page, Problem, Select, Table } from '../components/ui';
import { Stat, Trend } from '../components/charts';
import { num, pct, useApi } from '../lib/api';
import { useApp } from '../lib/app';
type R = { key: string; sessions: number; users: number; engagement: number; keyEvents: number };
export default function Visitors() {
  const { path } = useApp(), [days, setDays] = useState(28), s = useApi(`${path}/analytics?days=${days}`), d = s.data, t = d?.totals, b = d?.before;
  const table = (rows: R[], label: string) => (rows.length ? <Table caption={label} start="sessions" rows={rows} id={(r) => r.key} cols={[{ key: 'key', label, sort: (r) => r.key, cell: (r) => <span className="break-all">{r.key}</span> }, { key: 'sessions', label: 'Sessions', num: true, sort: (r) => r.sessions, cell: (r) => num(r.sessions) }, { key: 'users', label: 'Users', num: true, sort: (r) => r.users, cell: (r) => num(r.users) }, { key: 'eng', label: 'Engaged', num: true, sort: (r) => r.engagement, cell: (r) => pct(r.engagement) }, { key: 'ke', label: 'Key events', num: true, sort: (r) => r.keyEvents, cell: (r) => num(r.keyEvents) }]} /> : <p className="text-soft">No visits in this period.</p>);
  return <Page title="Google Analytics" note={d?.property ?? 'Who visits your site, and from where.'} actions={<Select aria-label="Period" className="!w-auto" value={days} onChange={(e) => setDays(+e.target.value)}>{[7, 28, 90].map((n) => <option key={n} value={n}>{n} days</option>)}</Select>}>
    {s.error ? <Problem error={s.error} retry={s.reload} /> : !d ? <Loading /> : <><section className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-line border border-line rounded-xl overflow-hidden"><Stat label="Sessions" value={num(t?.sessions)} now={t?.sessions} prev={b?.sessions} better="up" /><Stat label="Users" value={num(t?.users)} now={t?.users} prev={b?.users} better="up" /><Stat label="Sessions from Google and other search" value={num(d.organic?.sessions)} /><Stat label="Key events" value={num(t?.keyEvents)} now={t?.keyEvents} prev={b?.keyEvents} better="up" /></section>
      <Card title="Visits from organic search by day"><Trend name="Sessions" format={(n) => num(n)} data={d.daily.map((x: any) => ({ date: x.date, value: x.sessions }))} /></Card><Card title="Channels">{table(d.channels, 'Channel')}</Card><Card title="Pages where search visitors arrive">{table(d.landing, 'Page')}</Card></>}</Page>;
}

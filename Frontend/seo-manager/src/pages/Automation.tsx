import { Link } from 'react-router-dom';
import { Card, Check, Loading, Page, Problem } from '../components/ui';
import { api, useApi, when } from '../lib/api';
import { useAction, useApp } from '../lib/app';
const JOBS = [['rankings', 'Keyword positions, every day', 'From Search Console, free'], ['audit', 'Site audit, every week', 'Same number of pages as your last audit. It also updates the recommendations'], ['speed', 'Phone speed of the home page, every week', 'PageSpeed Insights'], ['report', 'Report, every week', 'Saved under Reports as PDF and Excel, without the summary by Claude']] as const;
export default function Automation() {
  const { path, site, refresh, say } = useApp(), { busy, run } = useAction(), l = useApi<any[]>(`${path}/activity`);
  return <Page title="SEO Automation" note="Runs by itself while the platform is running. Work missed while the computer was off is caught up.">
    <Card title="What may run by itself" note="Nothing here changes your website or uses paid services."><fieldset disabled={!!busy} className="space-y-3.5">{JOBS.map(([k, label, hint]) => <Check key={k} label={label} hint={hint} checked={site.auto[k]} onChange={(e) => { const on = e.target.checked; void run(k, async () => { await api(path, { method: 'PUT', body: { auto: { ...site.auto, [k]: on } } }); await refresh(); say(on ? 'Switched on.' : 'Switched off.'); }); }} />)}</fieldset></Card>
    <p className="text-soft">For daily checks, alerts and competitors, use <Link to="/monitoring" className="text-accent hover:underline">Monitoring</Link>. While a website is monitored, its audit and speed test follow that schedule instead of the one here.</p>
    <Card title="Activity">{l.error ? <Problem error={l.error} /> : !l.data ? <Loading /> : l.data.length ? <ul className="divide-y divide-line">{l.data.map((a) => <li key={a._id} className="py-2 flex justify-between gap-3"><span className={a.ok ? '' : 'text-bad'}>{a.summary}<span className="block text-soft text-xs">{({ user: 'You', ai: 'Claude', automation: 'Automation', system: 'App' } as any)[a.actor]}</span></span><span className="text-soft flex-none">{when(a.createdAt)}</span></li>)}</ul> : <p className="text-soft">Nothing yet.</p>}</Card></Page>;
}

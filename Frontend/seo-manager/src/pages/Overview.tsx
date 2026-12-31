import { Link } from 'react-router-dom';
import { Badge, Card, Loading, Page, Problem } from '../components/ui';
import { Score } from '../components/Saved';
import { Spark, Stat } from '../components/charts';
import { num, pct, useApi, when } from '../lib/api';
import { useApp } from '../lib/app';
export default function Overview() {
  const { path, site, status } = useApp(), o = useApi(`${path}/overview`), on = status!.google.connected && !!site.gsc, s = useApi(on ? `${path}/search?days=28` : null), d = o.data, t = s.data?.totals, b = s.data?.before;
  const steps = [[!!d?.audit, 'Run the first site audit', '/audit'], [!!d?.monitored, 'Switch on monitoring', '/monitoring'], [status!.google.connected, 'Connect Google', '/settings'], [!!site.gsc, 'Choose the Search Console property', '/settings'], [!!site.ga4?.id, 'Choose the Analytics property', '/settings'], [!!d?.keywords, 'Add keywords to follow', '/tracking']] as const;
  if (o.error) return <Page title="Overview"><Problem error={o.error} retry={o.reload} /></Page>; if (!d) return <Page title="Overview"><Loading /></Page>;
  return <Page title={site.name} note="What is known about this site right now. Every figure comes from a check or from your own Google account.">
    {s.error ? <Problem error={s.error} retry={s.reload} /> : t ? <section aria-label="Google Search, last 28 days" className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-line border border-line rounded-xl overflow-hidden"><Stat label="Clicks from Google" value={num(t.clicks)} now={t.clicks} prev={b?.clicks} better="up" /><Stat label="Impressions" value={num(t.impressions)} now={t.impressions} prev={b?.impressions} better="up" /><Stat label="Click-through rate" value={pct(t.ctr)} now={t.ctr} prev={b?.ctr} better="up" /><Stat label="Average position" value={num(t.position, 1)} now={t.position} prev={b?.position} better="down" /></section> : on && s.loading ? <Loading rows={1} /> : null}
    <div className="grid lg:grid-cols-3 gap-5">
      <Card title="Site audit" actions={<Link className="text-accent hover:underline" to="/audit">Open</Link>}>{d.audit ? <><Score value={d.audit.score} label={`${d.audit.summary.pages} pages checked`} note={when(d.audit.finishedAt)} /><Spark values={d.history.map((x: any) => x.score)} /></> : <p className="text-soft">Not checked yet.</p>}</Card>
      <Card title="Speed on phones" actions={<Link className="text-accent hover:underline" to="/speed">Open</Link>}>{d.speed ? <Score value={d.speed.result.scores.performance} label="PageSpeed score" note={when(d.speed.createdAt)} /> : <p className="text-soft">Not tested yet.</p>}</Card>
      <Card title="Your work"><ul className="space-y-2"><li><Link className="hover:underline" to="/tasks"><b className="text-lg">{d.tasks}</b> open recommendations</Link></li><li><Link className="hover:underline" to="/tracking"><b className="text-lg">{d.keywords}</b> tracked keywords</Link></li><li><Link className="hover:underline" to="/blog"><b className="text-lg">{d.articles}</b> articles written</Link></li></ul></Card>
    </div>
    <div className="grid lg:grid-cols-2 gap-5">
      {steps.some(([x]) => !x) && <Card title="Get set up"><ul className="space-y-2.5">{steps.map(([ok, label, to]) => <li key={label} className="flex justify-between gap-3">{ok ? <span className="text-soft">{label}</span> : <Link to={to} className="text-accent hover:underline">{label}</Link>}<Badge tone={ok ? 'good' : 'plain'}>{ok ? 'Done' : 'To do'}</Badge></li>)}</ul></Card>}
      <Card title="Recent activity">{d.activity.length ? <ul className="space-y-2">{d.activity.map((a: any) => <li key={a._id} className="flex justify-between gap-3"><span className={a.ok ? '' : 'text-bad'}>{a.summary}</span><span className="text-soft flex-none text-[13px]">{when(a.createdAt)}</span></li>)}</ul> : <p className="text-soft">Nothing yet.</p>}</Card>
    </div></Page>;
}

import { useState } from 'react';
import { FileBarChart } from 'lucide-react';
import { Button, Card, Check, Empty, Loading, Page, Problem } from '../components/ui';
import { api, BASE, useApi, when } from '../lib/api';
import { useAction, useApp } from '../lib/app';
export default function Reports() {
  const { path, status, say } = useApp(), r = useApi<any[]>(`${path}/reports`), { busy, run } = useAction(), [ai, setAi] = useState(false), link = 'inline-flex items-center min-h-8 px-2.5 rounded-lg border border-line text-[13px] font-medium hover:bg-sunk';
  return <Page title="Reports" note="Everything known about the site at one moment, as PDF and Excel. Parts that are not connected are named as missing.">
    <Card><div className="flex flex-wrap items-center justify-between gap-4"><Check label="Add a summary by Claude" hint="Uses your Claude credit" checked={ai} disabled={!status!.claude.ready} onChange={(e) => setAi(e.target.checked)} /><Button kind="primary" busy={busy === 'go'} onClick={() => run('go', async () => { await api(`${path}/reports`, { body: { ai } }); r.reload(); say('The report is ready.'); })}>Create report</Button></div></Card>
    {r.error ? <Problem error={r.error} /> : !r.data ? <Loading /> : <Card>{r.data.length ? <ul className="divide-y divide-line">{r.data.map((x) => <li key={x._id} className="py-2.5 flex flex-wrap items-center justify-between gap-3"><span><b className="font-medium">{x.title}</b><span className="block text-soft text-[13px]">{when(x.createdAt)}{x.auto && ', automatic'}</span></span><span className="flex gap-2"><a className={link} href={`${BASE}/api${path}/reports/${x._id}/pdf`} download>PDF</a><a className={link} href={`${BASE}/api${path}/reports/${x._id}/xlsx`} download>Excel</a></span></li>)}</ul> : <Empty icon={<FileBarChart />} title="No reports yet">Run a site audit first, then create a report.</Empty>}</Card>}</Page>;
}

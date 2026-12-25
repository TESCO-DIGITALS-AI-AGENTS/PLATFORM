import { styleById } from '@ave/shared';
import { Film, Plus, Search, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { type ProjectCard, type Status, bytes, call, clock, ratio, when } from '../lib/api';
import { attempt, useApp } from '../lib/store';
import { Button, Confirm, Drop, Empty, Loading, Page, Problem, VIDEO } from '../lib/ui';
import { JobRow } from './Exports';

function useProjects() { const [list, setList] = useState<ProjectCard[] | null>(null), [error, setError] = useState(''); const load = useCallback(() => call('GET', '/projects').then(setList, (e) => setError(e.message)), []); useEffect(() => { void load(); }, [load]); return { list, error, load }; }
export function Card({ p, onDelete }: { p: ProjectCard; onDelete?: () => void }) {
  return <article className="group relative overflow-hidden rounded-xl border border-line bg-panel transition-colors hover:border-mute/60"><Link to={`/editor/${p.id}`} className="block"><div className="grid aspect-video place-items-center overflow-hidden bg-black">{p.thumbUrl ? <img src={p.thumbUrl} alt="" loading="lazy" className="size-full object-cover" /> : <Film className="size-8 text-line" />}</div><div className="p-4 pr-12"><h3 className="truncate font-medium">{p.name}</h3><p className="mt-1 truncate text-[13px] text-mute">{p.clips ? `${clock(p.duration)}, ` : ''}{ratio(p.width, p.height)}{p.styleId ? `, ${styleById(p.styleId)?.name}` : ''}</p><p className="mt-1 text-xs text-mute">Edited {when(p.updatedAt)}</p></div></Link>
    {onDelete && <Button kind="ghost" size="icon" className="absolute right-3 bottom-3" aria-label={`Delete ${p.name}`} title="Delete" onClick={onDelete}><Trash2 className="size-4" /></Button>}</article>;
}
const Grid = ({ children }: { children: React.ReactNode }) => <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{children}</div>;
export const NewButton = () => <Link to="/new" className="inline-flex h-10 items-center gap-2 rounded-lg bg-accent px-4 font-medium text-[#1b0d07] hover:bg-[#ff8159]"><Plus className="size-4" />New project</Link>;

export function Dashboard() {
  const { me, jobs } = useApp(), { list, error } = useProjects(), go = useNavigate(), [st, setSt] = useState<Status | null>(null); useEffect(() => { void call('GET', '/status').then(setSt, () => {}); }, []);
  return <Page title={`Welcome, ${me!.name.split(' ')[0]}`} text="Drop footage to start a new edit, or carry on with a recent project." action={<NewButton />}>
    {st && !st.ai.configured && <div className="mb-6"><Problem>The AI assistant is off because no Anthropic API key is set. Add ANTHROPIC_API_KEY to the .env file and restart the app. Everything else works without it.</Problem></div>}
    <Drop accept={VIDEO} onFiles={(files) => go('/new', { state: { files } })}><span className="block font-medium">Drop videos here, or choose files</span><span className="mt-1 block text-[13px] text-mute">MP4, MOV, AVI, MKV or WEBM. Your originals are never changed.</span></Drop>
    <section className="mt-10"><div className="mb-4 flex items-baseline justify-between"><h2 className="text-lg font-semibold">Recent projects</h2>{!!list?.length && <Link to="/projects" className="text-[13px] text-accent hover:underline">See all {list.length}</Link>}</div>{error ? <Problem>{error}</Problem> : !list ? <Loading what="projects" /> : list.length ? <Grid>{list.slice(0, 6).map((p) => <Card key={p.id} p={p} />)}</Grid> : <p className="text-mute">Your projects will appear here once you upload footage.</p>}</section>
    {!!jobs?.length && <section className="mt-10"><div className="mb-4 flex items-baseline justify-between"><h2 className="text-lg font-semibold">Latest exports</h2><Link to="/exports" className="text-[13px] text-accent hover:underline">Export history</Link></div><ul className="space-y-3">{jobs.slice(0, 3).map((j) => <JobRow key={j.id} job={j} />)}</ul></section>}
    {st && <p className="mt-10 text-[13px] text-mute">Your files use {bytes(st.storage.used)}. {bytes(st.storage.free)} is free on this drive.</p>}
  </Page>;
}
export function Projects() {
  const { list, error, load } = useProjects(), [q, setQ] = useState(''), [del, setDel] = useState<ProjectCard | null>(null); const shown = list?.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
  return <Page title="My Projects" action={<NewButton />}>{error ? <Problem>{error}</Problem> : !list ? <Loading what="projects" /> : !list.length ? <Empty title="No projects yet" text="A project holds your footage, the timeline and the conversation with the AI editor."><NewButton /></Empty> : <>
    <label className="relative mb-6 block max-w-sm"><Search className="absolute top-3 left-3 size-4 text-mute" /><input type="search" aria-label="Search projects" placeholder="Search projects" value={q} onChange={(e) => setQ(e.target.value)} className="h-10 w-full rounded-lg border border-line bg-panel pr-3 pl-9 focus:border-accent focus:outline-none" /></label>{shown!.length ? <Grid>{shown!.map((p) => <Card key={p.id} p={p} onDelete={() => setDel(p)} />)}</Grid> : <p className="text-mute">No project is called “{q}”.</p>}</>}
    {del && <Confirm title={`Delete “${del.name}”?`} text={`This permanently deletes the project and the ${del.media} file${del.media === 1 ? '' : 's'} uploaded to it. Finished exports stay in Export History.`} action="Delete project" onClose={() => setDel(null)} onYes={() => attempt(async () => { await call('DELETE', `/projects/${del.id}`); await load(); })} />}</Page>;
}
export function EditorHome() {
  const { list, error } = useProjects();
  return <Page title="AI Video Editor" text="Choose a project to open it in the editor. Tell the assistant what you want, or edit the timeline by hand." action={<NewButton />}>{error ? <Problem>{error}</Problem> : !list ? <Loading what="projects" /> : list.length ? <Grid>{list.map((p) => <Card key={p.id} p={p} />)}</Grid> : <Empty title="Nothing to edit yet" text="Start a project with one or more videos and it opens here."><NewButton /></Empty>}</Page>;
}

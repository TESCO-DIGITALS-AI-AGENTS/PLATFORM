import clsx from 'clsx';
import { AudioLines, Clapperboard, Download, Folder, LayoutDashboard, LayoutTemplate, LogOut, Menu, BadgeCheck, Plus, Settings as Cog, WifiOff, X } from 'lucide-react';
import { Component, type ReactNode, Suspense, lazy, useEffect, useState } from 'react';
import { NavLink, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { BASE, call } from './lib/api';
import { attempt, useApp } from './lib/store';
import { Button, Loading, Toasts } from './lib/ui';
import { Auth } from './pages/Auth';
import { AudioLibrary } from './pages/AudioLibrary';
import { Brand } from './pages/Brand';
import { Dashboard, EditorHome, Projects } from './pages/Projects';
import { Exports } from './pages/Exports';
import { NewProject } from './pages/NewProject';
import { Settings } from './pages/Settings';
import { Templates } from './pages/Templates';
const Editor = lazy(() => import('./editor/Editor'));

const NAV = [['/', 'Dashboard', LayoutDashboard], ['/new', 'New Project', Plus], ['/editor', 'AI Video Editor', Clapperboard], ['/projects', 'My Projects', Folder], ['/templates', 'Video Templates', LayoutTemplate], ['/audio', 'Audio Library', AudioLines], ['/brand', 'Brand Kit', BadgeCheck], ['/exports', 'Export History', Download], ['/settings', 'Settings', Cog]] as const;
export const Mark = () => <span className="flex items-center gap-2.5 font-display text-[15px] font-semibold"><img src={`${BASE}/icon.svg`} alt="" className="size-7" />AI Video Editor</span>;

function Shell() {
  const { me, setMe, online, jobs, loadJobs } = useApp(), [open, setOpen] = useState(false), at = useLocation(); useEffect(() => setOpen(false), [at.pathname]); useEffect(() => { void loadJobs().catch(() => {}); }, [loadJobs]);
  const busy = jobs?.filter((j) => ['queued', 'rendering', 'checking'].includes(j.status)).length ?? 0;
  return <div className="flex min-h-full">
    <aside className={clsx('fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r border-line bg-panel transition-transform lg:sticky lg:top-0 lg:h-dvh lg:translate-x-0', open ? 'translate-x-0' : 'invisible -translate-x-full lg:visible')}>
      <div className="flex h-16 items-center justify-between px-5"><Mark /><Button kind="ghost" size="icon" className="lg:hidden" aria-label="Close menu" onClick={() => setOpen(false)}><X className="size-4" /></Button></div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3">{NAV.map(([to, label, Icon]) => <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => clsx('flex h-10 items-center gap-3 rounded-lg px-3 transition-colors', isActive ? 'bg-hover font-medium text-fg' : 'text-soft hover:bg-raised hover:text-fg')}><Icon className="size-[18px]" />{label}{to === '/exports' && busy > 0 && <span className="ml-auto rounded-full bg-accent px-2 text-xs font-semibold text-[#1b0d07]">{busy}</span>}</NavLink>)}</nav>
      <div className="flex items-center gap-2 border-t border-line p-4"><div className="min-w-0 flex-1"><p className="truncate font-medium">{me!.name}</p><p className="truncate text-xs text-mute">{me!.email}</p></div><Button kind="ghost" size="icon" aria-label="Sign out" title="Sign out" onClick={() => attempt(async () => { await call('POST', '/auth/logout'); setMe(null); })}><LogOut className="size-4" /></Button></div>
    </aside>
    {open && <button aria-label="Close menu" className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={() => setOpen(false)} />}
    <div className="min-w-0 flex-1"><div className="flex h-14 items-center gap-3 border-b border-line px-4 lg:hidden"><Button kind="ghost" size="icon" aria-label="Open menu" onClick={() => setOpen(true)}><Menu className="size-5" /></Button><Mark /></div>{!online && <Offline />}<main><Outlet /></main></div>
  </div>;
}
export const Offline = () => <p role="status" className="flex items-center justify-center gap-2 bg-warn/15 px-4 py-2 text-[13px] text-warn"><WifiOff className="size-4" />Connection to the app server was lost. Trying again.</p>;
class Guard extends Component<{ children: ReactNode }, { bad: boolean }> {
  state = { bad: false }; static getDerivedStateFromError() { return { bad: true }; }
  render() { return this.state.bad ? <div className="mx-auto max-w-md px-6 py-24 text-center"><h1 className="text-xl font-semibold">This page stopped working</h1><p className="mt-2 mb-6 text-mute">Your saved edits are safe. Reload to continue.</p><Button kind="main" onClick={() => location.reload()}>Reload</Button></div> : this.props.children; }
}
export function App() {
  const { ready, me, load } = useApp(); useEffect(() => { void load(); }, [load]);
  if (!ready) return <Loading what="your workspace" />;
  return <Guard>{!me ? <Auth /> : <Routes><Route element={<Shell />}><Route index element={<Dashboard />} /><Route path="new" element={<NewProject />} /><Route path="editor" element={<EditorHome />} /><Route path="projects" element={<Projects />} /><Route path="templates" element={<Templates />} /><Route path="audio" element={<AudioLibrary />} /><Route path="brand" element={<Brand />} /><Route path="exports" element={<Exports />} /><Route path="settings" element={<Settings />} /></Route><Route path="editor/:id" element={<Suspense fallback={<Loading what="the editor" />}><Editor /></Suspense>} /><Route path="*" element={<Navigate to="/" replace />} /></Routes>}<Toasts /></Guard>;
}

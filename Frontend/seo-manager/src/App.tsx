import clsx from 'clsx';
import { Activity, BookOpenText, FileBarChart, FileSearch, Gauge, KeyRound, LayoutGrid, LineChart, Link2, ListChecks, Loader2, LogOut, MapPin, Menu, Radar, Moon, PenLine, Settings2, Sun, Swords, Timer, TrendingUp, X } from 'lucide-react';
import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { AddSite } from './components/AddSite';
import { Button, Empty, Loading, Select } from './components/ui';
import { AlertBell } from './lib/alerts';
import { api, BASE } from './lib/api';
import { AppProvider, useApp } from './lib/app';
import SignIn from './pages/SignIn';
const page = (f: () => Promise<{ default: () => ReactNode }>) => lazy(f as any) as any;
const Overview = page(() => import('./pages/Overview')), Audit = page(() => import('./pages/Audit')), Speed = page(() => import('./pages/Speed')), Search = page(() => import('./pages/Search')), Visitors = page(() => import('./pages/Visitors')), Research = page(() => import('./pages/Research')), Tracking = page(() => import('./pages/Tracking')), Content = page(() => import('./pages/Content')), Blog = page(() => import('./pages/Blog')), Competitors = page(() => import('./pages/Competitors')), Backlinks = page(() => import('./pages/Backlinks')), Local = page(() => import('./pages/Local')), Tasks = page(() => import('./pages/Tasks')), Monitoring = page(() => import('./pages/Monitoring')), Automation = page(() => import('./pages/Automation')), Reports = page(() => import('./pages/Reports')), Settings = page(() => import('./pages/Settings'));
const NAV = [
  ['', [['/', 'Overview', LayoutGrid, '#0f766e'], ['/monitoring', 'Monitoring', Radar, '#1d4ed8'], ['/tasks', 'Recommendations', ListChecks, '#c2410c']]],
  ['Website', [['/audit', 'Site Audit', FileSearch, '#2563eb'], ['/speed', 'PageSpeed', Gauge, '#15803d'], ['/search', 'Search Console', LineChart, '#0369a1'], ['/visitors', 'Google Analytics', Activity, '#b45309']]],
  ['Keywords and content', [['/research', 'Keyword Research', KeyRound, '#7c3aed'], ['/tracking', 'Keyword Tracking', TrendingUp, '#0e7490'], ['/content', 'On-page & Content', BookOpenText, '#be185d'], ['/blog', 'AI Blog Writer', PenLine, '#a21caf']]],
  ['Market', [['/competitors', 'Competitors', Swords, '#dc2626'], ['/backlinks', 'Backlinks', Link2, '#4f46e5'], ['/local', 'Local SEO', MapPin, '#c2410c']]],
  ['', [['/automation', 'Automation', Timer, '#0f766e'], ['/reports', 'Reports', FileBarChart, '#0e7490'], ['/settings', 'Settings', Settings2, '#475569']]],
] as const;
class Guard extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError = () => ({ broken: true });
  render() { return this.state.broken ? <Empty title="This page could not be shown" action={<Button kind="primary" onClick={() => location.reload()}>Load it again</Button>}>Nothing was changed. If it happens again, open another page from the menu.</Empty> : this.props.children; }
}
function Shell({ name, onOut }: { name: string; onOut: () => void }) {
  const { status, site, pick } = useApp(), [open, set] = useState(false), [adding, add] = useState(false), at = useLocation().pathname, [theme, setTheme] = useState(document.documentElement.dataset.theme);
  useEffect(() => { set(false); document.querySelector('main')?.scrollTo(0, 0); }, [at]);
  const flip = () => { const t = theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = t; localStorage.setItem('theme', t); setTheme(t); }, tool = 'grid place-items-center w-9 h-9 rounded-lg text-soft hover:bg-sunk hover:text-fg';
  return <div className="h-full lg:grid lg:grid-cols-[232px_minmax(0,1fr)] lg:grid-rows-[56px_minmax(0,1fr)] flex flex-col">
    <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-card focus:p-3">Skip to content</a>
    <Link to="/" className="hidden lg:flex items-center gap-2.5 px-5 text-white border-b border-white/10" style={{ background: 'var(--side)' }}><img src={`${BASE}/icon.svg`} alt="" className="w-7 h-7" /><b className="font-semibold text-[15px]">SEO Manager Agent</b></Link>
    <header className="flex items-center gap-2 px-3 lg:px-6 min-h-14 border-b border-line bg-card">
      <button type="button" aria-label="Menu" aria-expanded={open} className={clsx(tool, 'lg:hidden')} onClick={() => set(!open)}>{open ? <X size={20} /> : <Menu size={20} />}</button>
      <Select aria-label="Website" className="!w-auto max-w-[60vw] font-medium" value={site._id} onChange={(e) => (e.target.value === '+' ? add(true) : pick(e.target.value))}>{status!.sites.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}<option value="+">Add a website</option></Select>
      <a href={site.url} target="_blank" rel="noreferrer" className="hidden md:block text-soft text-[13px] truncate hover:underline">{site.url}</a>
      <AlertBell className={clsx(tool, 'ml-auto')} />
      <button type="button" aria-label={theme === 'dark' ? 'Use light colours' : 'Use dark colours'} className={tool} onClick={flip}>{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</button>
    </header>
    <aside className={clsx('flex-col lg:flex lg:static overflow-y-auto no-bar px-3 py-2 text-white', open ? 'flex fixed z-40 inset-0 top-14' : 'hidden')} style={{ background: 'var(--side)' }}>
      <nav aria-label="Main" className="flex-1">{NAV.map(([group, items], i) => <div key={i} className="mb-2">{group && <div className="px-2.5 mb-1 text-xs leading-4 font-medium text-white/65">{group}</div>}{items.map(([to, label, I, colour]) => <NavLink key={to} to={to} end={to === '/'} style={({ isActive }) => (isActive ? { background: colour } : undefined)} className={({ isActive }) => clsx('flex items-center gap-2.5 rounded-lg px-1.5 mb-0.5 h-[var(--nav-row)] focus-visible:!outline-white', isActive ? 'font-semibold' : 'text-white/90 hover:bg-white/10')}>{({ isActive }) => <><span className="w-[var(--nav-icon)] h-[var(--nav-icon)] flex-none grid place-items-center rounded-md" style={{ background: isActive ? 'rgb(255 255 255 / 0.2)' : colour }}><I size={15} /></span>{label}</>}</NavLink>)}</div>)}</nav>
      <div className="border-t border-white/15 pt-2 flex items-center gap-2.5 px-1.5"><span className="flex-1 truncate font-medium">{name}</span><button type="button" aria-label="Sign out" title="Sign out" className="grid place-items-center w-9 h-9 rounded-lg text-white/80 hover:bg-white/10 focus-visible:!outline-white" onClick={() => api('/auth/signout', { body: {} }).finally(onOut)}><LogOut size={17} /></button></div>
    </aside>
    <main id="main" className="relative overflow-y-auto min-w-0 flex-1 lg:h-full lg:min-h-0"><Guard key={at + site._id}><Suspense fallback={<div className="p-6"><Loading /></div>}><Routes>
      <Route path="/" element={<Overview />} /><Route path="/tasks" element={<Tasks />} /><Route path="/audit" element={<Audit />} /><Route path="/speed" element={<Speed />} /><Route path="/search" element={<Search />} /><Route path="/visitors" element={<Visitors />} /><Route path="/research" element={<Research />} /><Route path="/tracking" element={<Tracking />} /><Route path="/content" element={<Content />} /><Route path="/blog" element={<Blog />} /><Route path="/competitors" element={<Competitors />} /><Route path="/backlinks" element={<Backlinks />} /><Route path="/local" element={<Local />} /><Route path="/monitoring" element={<Monitoring />} /><Route path="/automation" element={<Automation />} /><Route path="/reports" element={<Reports />} /><Route path="/settings" element={<Settings />} />
      <Route path="*" element={<Empty title="This page does not exist" action={<Link className="text-accent underline" to="/">Go to Overview</Link>} />} />
    </Routes></Suspense></Guard></main>
    {adding && <AddSite onClose={() => add(false)} />}
  </div>;
}
const WAKING = [0, 502, 503, 504];
export default function App() {
  const [me, set] = useState<{ user: { name: string } | null; canSignUp: boolean } | null>(null), [error, setError] = useState(''), [tries, setTries] = useState(0);
  const load = () => { setError(''); api('/auth/me').then((m) => { setTries(0); set(m); }, (e) => (WAKING.includes(e.status) && tries < 40 ? setTries((n) => n + 1) : setError(e.message))); };
  // The online server sleeps when nobody uses it and needs up to a minute or two to start, so this keeps asking instead of leaving that to the person.
  useEffect(() => { if (!tries) return; const t = setTimeout(load, 4000); return () => clearTimeout(t); }, [tries]);
  useEffect(() => { load(); const out = () => set((m) => m && { ...m, user: null }); window.addEventListener('signed-out', out); return () => window.removeEventListener('signed-out', out); }, []);
  if (error) return <Empty title="The app is not ready" action={<Button kind="primary" onClick={() => { setTries(0); load(); }}>Try again</Button>}>{error}</Empty>;
  if (!me) return tries ? <Empty title="The server is waking up" icon={<Loader2 className="animate-spin" />}>This page opens by itself as soon as it is ready. It can take a minute or two.</Empty> : null; if (!me.user) return <SignIn canSignUp={me.canSignUp} onDone={load} />;
  return <AppProvider>{(ready, sites) => (!ready ? <div className="p-6"><Loading /></div> : sites ? <Shell name={me.user!.name} onOut={load} /> : <main className="min-h-full grid place-items-center p-4"><AddSite first /></main>)}</AppProvider>;
}

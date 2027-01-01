import clsx from 'clsx';
import { AudioLines, BarChart3, Bot, BriefcaseBusiness, CalendarDays, Camera, ClipboardCheck, FileBarChart, FileCheck2, Gauge, Image, Layers, LayoutGrid, LogOut, Megaphone, Menu, Moon, PenLine, Search, Send, Settings2, ShieldCheck, Sparkles, Sun, UserRoundCog, Users, X } from 'lucide-react';
import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { Button, Empty, Loading } from './components/ui';
import { api, BASE } from './lib/api';
import { AppProvider, useApp } from './lib/app';
import SignIn from './pages/SignIn';

const Overview = lazy(() => import('./pages/Overview')), Builder = lazy(() => import('./pages/Builder')), Campaigns = lazy(() => import('./pages/Campaigns')), AdSets = lazy(() => import('./pages/AdSets')), Audiences = lazy(() => import('./pages/Audiences')), Creative = lazy(() => import('./pages/Creative')), Copywriter = lazy(() => import('./pages/Copywriter')), Competitors = lazy(() => import('./pages/Competitors')), Optimizer = lazy(() => import('./pages/Optimizer')), Reports = lazy(() => import('./pages/Reports')), Assistant = lazy(() => import('./pages/Assistant')), Settings = lazy(() => import('./pages/Settings')), Approvals = lazy(() => import('./pages/Approvals')), LinkedInHome = lazy(() => import('./pages/linkedin/Home')), LinkedInSkill = lazy(() => import('./pages/linkedin/Skill')), LinkedInCalendar = lazy(() => import('./pages/linkedin/Calendar')), LinkedInPosts = lazy(() => import('./pages/linkedin/Posts')), LinkedInSetup = lazy(() => import('./pages/linkedin/Setup')), InstagramHome = lazy(() => import('./pages/instagram/Home')), InstagramSkill = lazy(() => import('./pages/instagram/Skill')), InstagramCalendar = lazy(() => import('./pages/instagram/Calendar')), InstagramDrafts = lazy(() => import('./pages/instagram/Drafts')), InstagramVoice = lazy(() => import('./pages/instagram/Voice')), InstagramSetup = lazy(() => import('./pages/instagram/Setup'));
// Each section keeps its own colour. White text is readable on all of them.
const NAV = [
  ['', [['/', 'Overview', LayoutGrid, '#2563eb'], ['/assistant', 'AI Marketing Assistant', Bot, '#7c3aed'], ['/approvals', 'Approvals & Activity', ClipboardCheck, '#c2410c']]],
  ['Campaigns', [['/builder', 'AI Campaign Builder', Sparkles, '#be185d'], ['/campaigns', 'Campaign Manager', Megaphone, '#0369a1'], ['/adsets', 'Ad Set Manager', Layers, '#0f766e'], ['/audiences', 'Audience Manager', Users, '#4f46e5']]],
  ['Creative', [['/creative', 'Creative Studio', Image, '#a21caf'], ['/copy', 'AI Ad Copywriter', PenLine, '#b45309'], ['/competitors', 'Competitor Research', Search, '#dc2626']]],
  ['Results', [['/optimizer', 'Budget Optimizer', Gauge, '#15803d'], ['/reports', 'Analytics & Reports', FileBarChart, '#0e7490']]],
  ['LinkedIn', [['/linkedin', 'LinkedIn Skills', BriefcaseBusiness, '#0a66c2'], ['/linkedin/calendar', 'Content Calendar', CalendarDays, '#6d28d9'], ['/linkedin/posts', 'Posts & Publishing', Send, '#047857'], ['/linkedin/setup', 'LinkedIn Setup', UserRoundCog, '#9f1239']]],
  ['Instagram', [['/instagram', 'Instagram Skills', Camera, '#be185d'], ['/instagram/calendar', 'Instagram Calendar', CalendarDays, '#7c3aed'], ['/instagram/drafts', 'Drafts & Approvals', FileCheck2, '#b45309'], ['/instagram/voice', 'Your Voice', AudioLines, '#0f766e'], ['/instagram/setup', 'Instagram Setup', UserRoundCog, '#9f1239']]],
  ['', [['/settings', 'Settings & Integrations', Settings2, '#475569']]],
] as const;
/** LinkedIn and Instagram show their other pages only while you are in them, so the whole menu still fits the window. */
const SECTIONS = ['/linkedin', '/instagram'], shownIn = (at: string) => (to: string) => { const s = SECTIONS.find((x) => to.startsWith(`${x}/`)); return !s || at === s || at.startsWith(`${s}/`); };
const MODES = { manual: 'Manual mode', assistant: 'AI Assistant mode', automation: 'AI Automation mode' };
/** Keeps the menu usable when one page fails. */
class Guard extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError = () => ({ broken: true });
  render() { return this.state.broken ? <Empty title="This page could not be shown" action={<Button kind="primary" onClick={() => location.reload()}>Load it again</Button>}>Nothing was changed. If it happens again, open another page from the menu.</Empty> : this.props.children; }
}
function Shell({ name, onOut }: { name: string; onOut: () => void }) {
  const { status } = useApp(), [open, set] = useState(false), at = useLocation().pathname, [theme, setTheme] = useState(document.documentElement.dataset.theme);
  useEffect(() => { set(false); document.querySelector('main')?.scrollTo(0, 0); }, [at]);
  const flip = () => { const t = theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = t; localStorage.setItem('theme', t); setTheme(t); };
  const meta = status?.meta, live = meta?.connected && meta.status === 'ok', count = !!status?.pending && <span className="min-w-5 text-center text-xs leading-5 rounded-full px-1.5 font-semibold" style={{ background: 'var(--count)', color: 'var(--on-count)' }}>{status.pending}</span>, tool = 'grid place-items-center w-9 h-9 rounded-lg text-soft hover:bg-sunk hover:text-fg relative';
  return (
    <div className="h-full lg:grid lg:grid-cols-[244px_minmax(0,1fr)] lg:grid-rows-[56px_minmax(0,1fr)] flex flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-card focus:p-3">Skip to content</a>
      <Link to="/" className="hidden lg:flex items-center gap-2.5 px-5 text-white border-b border-white/10" style={{ background: 'var(--side)' }}><img src={`${BASE}/icon.svg`} alt="" className="w-7 h-7" /><b className="font-semibold text-[15px] tracking-tight">AI Meta Ads Manager</b></Link>
      <header className="flex items-center gap-2 px-3 lg:px-6 min-h-14 border-b border-line bg-card">
        <button type="button" aria-label="Menu" aria-expanded={open} className={clsx(tool, 'lg:hidden')} onClick={() => set(!open)}>{open ? <X size={20} /> : <Menu size={20} />}</button>
        <Link to="/settings" className="flex items-center gap-2.5 min-w-0 rounded-lg px-2 py-1 hover:bg-sunk"><span className={clsx('w-2 h-2 rounded-full flex-none', live ? 'bg-good' : 'bg-warn')} /><span className="min-w-0 leading-tight"><span className="block font-medium truncate">{!status ? 'Loading' : meta?.account?.name ?? 'Meta not connected'}</span><span className="block text-xs text-soft truncate">{live ? meta?.account ? `${meta.account.currency}, ${meta.account.timezone.replaceAll('_', ' ')}` : 'Choose an ad account' : meta?.connected ? 'Sign in to Meta again' : 'Open Settings to connect'}</span></span></Link>
        <div className="ml-auto flex items-center gap-1">{status && <Link to="/settings#mode" className="hidden md:inline-flex items-center gap-2 rounded-lg border border-line px-3 min-h-8 text-[13px] font-medium hover:bg-sunk mr-1"><ShieldCheck size={15} className="text-soft" />{MODES[status.settings.mode]}</Link>}
          <Link to="/approvals" aria-label={`${status?.pending ?? 0} changes need approval`} title="Approvals" className={tool}><ClipboardCheck size={18} />{!!status?.pending && <span className="absolute -top-0.5 -right-0.5">{count}</span>}</Link>
          <button type="button" aria-label={theme === 'dark' ? 'Use light colours' : 'Use dark colours'} title={theme === 'dark' ? 'Light colours' : 'Dark colours'} className={tool} onClick={flip}>{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</button></div>
      </header>
      <aside className={clsx('flex-col lg:flex lg:static overflow-y-auto no-bar px-3 py-2 text-white', open ? 'flex fixed z-40 inset-0 top-14' : 'hidden')} style={{ background: 'var(--side)' }}>
        <nav aria-label="Main" className="flex-1">{NAV.map(([group, items], i) => <div key={i} className="mb-2">{group && <div className="px-2.5 mb-1 text-xs leading-4 font-medium text-white/65">{group}</div>}{items.filter(([to]) => shownIn(at)(to)).map(([to, label, I, colour]) => { const inSkill = SECTIONS.includes(to) && at.startsWith(`${to}/skill/`); return <NavLink key={to} to={to} end={to === '/' || SECTIONS.includes(to)} style={({ isActive }) => (isActive || inSkill ? { background: colour } : undefined)} className={({ isActive }) => clsx('flex items-center gap-2.5 rounded-lg px-1.5 mb-0.5 h-[var(--nav-row)] transition-colors focus-visible:!outline-white', isActive || inSkill ? 'font-semibold' : 'text-white/90 hover:bg-white/10 hover:text-white')}>{({ isActive }) => <><span className="w-[var(--nav-icon)] h-[var(--nav-icon)] flex-none grid place-items-center rounded-md" style={{ background: isActive || inSkill ? 'rgb(255 255 255 / 0.2)' : colour }}><I size={16} /></span><span className="flex-1">{label}</span>{to === '/approvals' && !!status?.pending && <span className="min-w-5 text-center text-xs leading-5 rounded-full px-1.5 mr-1 font-semibold bg-white text-[#12161d]">{status.pending}</span>}</>}</NavLink>; })}</div>)}</nav>
        <div className="border-t border-white/15 pt-2 flex items-center gap-2.5 px-1.5"><span aria-hidden="true" className="w-8 h-8 flex-none grid place-items-center rounded-full bg-white/15 font-semibold text-[13px]">{name.trim().charAt(0).toUpperCase()}</span><span className="flex-1 truncate font-medium">{name}</span><button type="button" aria-label="Sign out" title="Sign out" className="grid place-items-center w-9 h-9 rounded-lg text-white/80 hover:bg-white/10 hover:text-white focus-visible:!outline-white" onClick={() => api('/auth/signout', { body: {} }).finally(onOut)}><LogOut size={17} /></button></div>
      </aside>
      <main id="main" className="relative overflow-y-auto min-w-0 flex-1 lg:h-full lg:min-h-0"><Guard key={SECTIONS.some((x) => at.startsWith(x)) ? at : at.split('/')[1]}><Suspense fallback={<div className="p-6"><Loading /></div>}><Routes>
        <Route path="/" element={<Overview />} /><Route path="/builder" element={<Builder />} /><Route path="/builder/:id" element={<Builder />} /><Route path="/campaigns" element={<Campaigns />} /><Route path="/adsets" element={<AdSets />} /><Route path="/audiences" element={<Audiences />} /><Route path="/creative" element={<Creative />} /><Route path="/copy" element={<Copywriter />} /><Route path="/competitors" element={<Competitors />} /><Route path="/optimizer" element={<Optimizer />} /><Route path="/reports" element={<Reports />} /><Route path="/assistant" element={<Assistant />} /><Route path="/assistant/:id" element={<Assistant />} /><Route path="/approvals" element={<Approvals />} /><Route path="/settings" element={<Settings />} />
        <Route path="/linkedin" element={<LinkedInHome />} /><Route path="/linkedin/skill/:key" element={<LinkedInSkill />} /><Route path="/linkedin/calendar" element={<LinkedInCalendar />} /><Route path="/linkedin/posts" element={<LinkedInPosts />} /><Route path="/linkedin/setup" element={<LinkedInSetup />} />
        <Route path="/instagram" element={<InstagramHome />} /><Route path="/instagram/skill/:key" element={<InstagramSkill />} /><Route path="/instagram/calendar" element={<InstagramCalendar />} /><Route path="/instagram/drafts" element={<InstagramDrafts />} /><Route path="/instagram/voice" element={<InstagramVoice />} /><Route path="/instagram/setup" element={<InstagramSetup />} />
        <Route path="*" element={<Empty icon={<BarChart3 size={28} />} title="This page does not exist" action={<Link className="text-accent underline" to="/">Go to Overview</Link>} />} />
      </Routes></Suspense></Guard></main>
    </div>
  );
}
export default function App() {
  const [me, set] = useState<{ user: { name: string } | null; canSignUp: boolean } | null>(null), [error, setError] = useState('');
  const load = () => { setError(''); api('/auth/me').then(set, (e) => setError(e.message)); };
  useEffect(() => { load(); const out = () => set((m) => m && { ...m, user: null }); window.addEventListener('signed-out', out); return () => window.removeEventListener('signed-out', out); }, []);
  if (error) return <Empty title="The app is not ready" action={<Button kind="primary" onClick={load}>Try again</Button>}>{error}</Empty>;
  if (!me) return null;
  if (!me.user) return <SignIn canSignUp={me.canSignUp} onDone={load} />;
  return <AppProvider><Shell name={me.user.name} onOut={load} /></AppProvider>;
}

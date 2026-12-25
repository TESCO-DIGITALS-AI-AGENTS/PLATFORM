import { useState } from 'react';
import { ArrowRight, SearchCheck, LineChart, Eye, EyeOff, Lock, Mail, Sparkles, User } from 'lucide-react';
import { Button, Field, Input, Note } from '../components/ui';
import { api, BASE } from '../lib/api';
/** How the app works, in the colours these sections have in the menu. */
const STEPS = [
  [SearchCheck, '#0e7490', 'Find what holds your site back', 'Every page is opened and checked for technical and on-page problems.'],
  [Sparkles, '#7c3aed', 'Get clear advice from Claude', 'Articles, content reviews and a clear list of what to do next.'],
  [LineChart, '#c2410c', 'Follow real results', 'Clicks, positions and visitors from your own Google account. Nothing is made up.'],
] as const;
const field = 'min-h-11 pl-10 text-[15px] !border-soft/40', mark = 'absolute left-3 top-1/2 -translate-y-1/2 text-soft pointer-events-none';
export default function SignIn({ canSignUp, onDone }: { canSignUp: boolean; onDone: () => void }) {
  const [make, setMake] = useState(canSignUp), [f, set] = useState({ name: '', email: '', password: '' }), [busy, setBusy] = useState(false), [error, setError] = useState(''), [show, setShow] = useState(false), [caps, setCaps] = useState(false);
  const put = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => set({ ...f, [k]: e.target.value }), swap = () => { setMake(!make); setError(''); };
  const go = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); setError(''); try { await api(make ? '/auth/signup' : '/auth/signin', { body: f }); onDone(); } catch (x) { setError((x as Error).message); setBusy(false); } };
  return (
    <main className="min-h-full grid lg:grid-cols-2 bg-card">
      <section className="hidden lg:flex flex-col bg-[#0b2b2a] text-white px-12 xl:px-16 py-10 relative overflow-hidden">
        <div aria-hidden="true" className="absolute inset-0" style={{ backgroundImage: 'linear-gradient(rgb(255 255 255 / 0.045) 1px, transparent 1px), linear-gradient(90deg, rgb(255 255 255 / 0.045) 1px, transparent 1px)', backgroundSize: '56px 56px', maskImage: 'linear-gradient(200deg, #000, transparent 65%)' }} />
        <div className="relative flex items-center gap-3 font-semibold text-base"><img src={`${BASE}/icon.svg`} alt="" className="w-9 h-9" />SEO Manager Agent</div>
        <div className="relative my-auto py-10 max-w-lg">
          <p className="text-[34px] xl:text-[40px] font-semibold leading-[1.15] tracking-tight text-balance">Get found by the people who search for you.</p>
          <ul className="mt-10 space-y-6">{STEPS.map(([I, colour, title, text]) => <li key={title} className="flex gap-4"><span className="w-10 h-10 flex-none grid place-items-center rounded-lg" style={{ background: colour }}><I size={20} aria-hidden="true" /></span><div><b className="block font-semibold text-base">{title}</b><span className="text-white/75">{text}</span></div></li>)}</ul>
        </div>
        <p className="relative text-white/65 text-[13px]">Part of TESCO DIGITALS AI AGENTS</p>
      </section>
      <section className="flex flex-col px-6 py-10">
        <div className="lg:hidden flex items-center gap-2.5 font-semibold text-[15px]"><img src={`${BASE}/icon.svg`} alt="" className="w-8 h-8" />SEO Manager Agent</div>
        <form onSubmit={go} className="w-full max-w-[380px] m-auto py-8 space-y-5">
          <div className="mb-7"><h1 className="text-[28px] leading-tight">{make ? 'Create your account' : 'Welcome back'}</h1><p className="text-soft text-[15px] mt-1.5">{make ? 'This account is only for this app. You add your website in the next step.' : 'Sign in to your SEO workspace.'}</p></div>
          {error && <Note tone="bad">{error}</Note>}
          {make && <Field label="Name"><span className="relative block"><User size={17} className={mark} /><Input required autoComplete="name" className={field} value={f.name} onChange={put('name')} /></span></Field>}
          <Field label="Email"><span className="relative block"><Mail size={17} className={mark} /><Input required autoFocus={!make} type="email" autoComplete="email" className={field} value={f.email} onChange={put('email')} /></span></Field>
          <div><label htmlFor="password" className="block font-medium mb-1 text-[13px]">Password</label>
            <div className="relative"><Lock size={17} className={mark} /><Input id="password" required type={show ? 'text' : 'password'} minLength={make ? 10 : undefined} autoComplete={make ? 'new-password' : 'current-password'} aria-describedby="password-hint" className={`${field} pr-12`} value={f.password} onChange={put('password')} onKeyUp={(e) => setCaps(e.getModifierState('CapsLock'))} onBlur={() => setCaps(false)} />
              <button type="button" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 grid place-items-center rounded-md text-soft hover:text-fg hover:bg-sunk" onClick={() => setShow(!show)}>{show ? <EyeOff size={17} /> : <Eye size={17} />}</button></div>
            <span id="password-hint" aria-live="polite" className={`block text-xs mt-1 ${caps ? 'text-warn' : 'text-soft'}`}>{caps ? 'Caps Lock is on' : make ? 'At least 10 characters' : ''}</span></div>
          <Button type="submit" kind="primary" className="w-full min-h-11 text-[15px]" busy={busy}>{make ? 'Create account' : 'Sign in'}{!busy && <ArrowRight size={17} />}</Button>
          {canSignUp && <p className="text-center text-soft">{make ? 'Already have an account?' : 'New here?'} <button type="button" className="text-accent font-medium hover:underline" onClick={swap}>{make ? 'Sign in' : 'Create an account'}</button></p>}
        </form>
        <p className="text-center text-soft text-[13px] flex items-center justify-center gap-1.5"><Lock size={13} className="flex-none" />Your Google access is stored encrypted.</p>
      </section>
    </main>
  );
}

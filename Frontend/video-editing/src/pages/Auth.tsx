import { useState } from 'react';
import { Mark } from '../App';
import { call } from '../lib/api';
import { useApp } from '../lib/store';
import { Button, Field, Problem } from '../lib/ui';
export function Auth() {
  const [mode, setMode] = useState<'login' | 'register'>('login'), [error, setError] = useState(''), [busy, setBusy] = useState(false), setMe = useApp((s) => s.setMe);
  const submit = async (f: FormData) => { setBusy(true); setError(''); try { setMe((await call('POST', `/auth/${mode}`, Object.fromEntries(f))).user); } catch (e) { setError((e as Error).message); setBusy(false); } };
  return <div className="flex min-h-full items-center justify-center px-4 py-10"><main className="w-full max-w-sm"><Mark /><h1 className="mt-10 text-2xl font-semibold">{mode === 'login' ? 'Sign in' : 'Create your account'}</h1><p className="mt-2 mb-7 text-mute">{mode === 'login' ? 'Pick up your projects where you left them.' : 'Your footage and projects stay private to this account.'}</p>
    <form key={mode} className="space-y-4" onSubmit={(e) => { e.preventDefault(); void submit(new FormData(e.currentTarget)); }}>{mode === 'register' && <Field label="Name" name="name" autoComplete="name" required maxLength={80} />}<Field label="Email" name="email" type="email" autoComplete="email" required /><Field label="Password" name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength={mode === 'register' ? 8 : undefined} hint={mode === 'register' ? 'At least 8 characters.' : undefined} />{error && <Problem>{error}</Problem>}<Button type="submit" kind="main" busy={busy} className="w-full">{mode === 'login' ? 'Sign in' : 'Create account'}</Button></form>
    <p className="mt-6 text-mute">{mode === 'login' ? 'New here?' : 'Already have an account?'} <button className="font-medium text-accent hover:underline" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }}>{mode === 'login' ? 'Create an account' : 'Sign in'}</button></p></main></div>;
}

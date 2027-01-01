import { Camera } from 'lucide-react';
import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, BASE, day, num, when } from '../lib/api';
import { useApp } from '../lib/app';
import { useHome } from '../lib/instagram';
import { useReturn } from '../lib/linkedin';
import { Badge, Button, Card, CopyButton, Loading, Note, Problem } from './ui';

const framed = window.self !== window.top;
/** Connects the person's Instagram account. Shown under Settings and under Instagram Setup. */
export function InstagramAccount({ title = 'Instagram account' }: { title?: string }) {
  const h = useHome(), { say, fail } = useApp(), [busy, setBusy] = useState(''), c = h.data?.connection;
  useReturn(useCallback(() => { if (framed) h.reload(); }, [h.reload]));
  const head = <span className="flex items-center gap-2"><Camera size={18} />{title}</span>;
  if (h.error) return <Card title={head}><Problem error={h.error} retry={h.reload} /></Card>; if (!c) return <Card title={head}><Loading rows={2} /></Card>;
  // Instagram refuses to load inside another page, so in the platform its sign-in opens in its own tab.
  const connect = async () => { if (framed) { window.open(`${BASE}/api/instagram/start`, '_blank', 'noopener'); say('Finish the Instagram sign-in in the new tab, then come back here.'); return; } setBusy('connect'); try { location.href = (await api('/instagram/login')).url; } catch (e) { setBusy(''); fail(e); } };
  const run = async (name: string, f: () => Promise<void>) => { setBusy(name); try { await f(); } catch (e) { fail(e); } finally { setBusy(''); h.reload(); } };
  const sync = () => run('sync', async () => { const r = await api<{ total: number; added: number; updated: number; withoutNumbers: number }>('/instagram/sync', { body: {} }); say(r.total ? `${r.added} new, ${r.updated} updated.${r.withoutNumbers ? ` Instagram gave no numbers for ${r.withoutNumbers}.` : ''}` : 'This account has no posts yet.'); });
  return <Card title={head} note="Brings in your own posts and their results. Uses Instagram's official sign-in. Your password never comes here." actions={<Badge tone={c.live ? 'good' : 'warn'}>{c.live ? 'Connected' : c.connected ? 'Sign in again' : c.appReady ? 'Not connected' : 'Setup needed'}</Badge>}>
    {!c.appReady ? <div className="space-y-3"><p>You need an Instagram business or creator account. Do this once:</p><ol className="list-decimal pl-5 space-y-1"><li>Open your app at <a className="text-accent underline" href="https://developers.facebook.com/apps" target="_blank" rel="noreferrer">developers.facebook.com/apps</a> and add the <b className="font-semibold">Instagram</b> product.</li><li>Open <b className="font-semibold">API setup with Instagram login</b> and add your Instagram account.</li><li>Under <b className="font-semibold">Business login settings</b> add the redirect address below, and copy the Instagram app ID and secret. They differ from the Meta app's.</li><li>Add both to the server's settings (on Render under Environment, on your computer in the <code className="bg-sunk rounded px-1">.env</code> file) and restart it:</li></ol><pre className="bg-sunk rounded-lg p-3 overflow-x-auto text-[13px]">INSTAGRAM_APP_ID=your Instagram app ID{'\n'}INSTAGRAM_APP_SECRET=your Instagram app secret</pre><Redirect uri={c.redirectUri} /></div>
      : <div className="space-y-3">{c.connected && <p>Connected to <b className="font-semibold">@{c.username}</b><span className="text-soft">{c.followers !== null && `, ${num(c.followers)} followers`}{c.posts !== null && `, ${num(c.posts)} posts`}{c.live && c.expiresAt && `. Valid until ${day(c.expiresAt, true)}, and renewed when you bring in posts`}.</span></p>}
        {c.live && !c.canReadResults && <Note tone="warn">Permission to read results is missing. Connect again and allow insights.</Note>}
        <div className="flex flex-wrap gap-2">{c.live && c.canReadResults && <Button kind="primary" busy={busy === 'sync'} disabled={!!busy} onClick={sync}>{c.syncedAt ? 'Update my posts' : 'Bring in my posts'}</Button>}<Button kind={c.live ? 'plain' : 'primary'} busy={busy === 'connect'} disabled={!!busy} onClick={connect}>{c.connected ? 'Connect again' : 'Connect Instagram'}</Button>{c.connected && <Button kind="danger" busy={busy === 'off'} disabled={!!busy} onClick={() => run('off', async () => { await api('/instagram/disconnect', { body: {} }); })}>Disconnect</Button>}</div>
        {c.syncedAt && <p className="text-soft text-[13px]">Last update {when(c.syncedAt)}. See them under <Link className="text-accent underline" to="/instagram/drafts?tab=posted">Posted</Link>, or let the <Link className="text-accent underline" to="/instagram/skill/audit">Account Auditor</Link> compare them.</p>}{!c.connected && <Redirect uri={c.redirectUri} />}</div>}</Card>;
}
const Redirect = ({ uri }: { uri: string }) => <div><p className="text-[13px] font-medium">Redirect address for Instagram's business login settings</p><div className="flex items-center gap-2"><code className="bg-sunk rounded px-2 py-1 break-all">{uri}</code><CopyButton text={uri} /></div></div>;

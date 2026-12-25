import { useState } from 'react';
import { api } from '../lib/api';
import { useAction, useApp, type Site } from '../lib/app';
import { Button, Card, Field, Input, Modal, Select } from './ui';
export function AddSite({ first, onClose }: { first?: boolean; onClose?: () => void }) {
  const { status, refresh, pick } = useApp(), { busy, run } = useAction(), [f, set] = useState({ url: '', name: '', country: 'IN' });
  const form = <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void run('add', async () => { const s = await api<Site>('/sites', { body: f }); await refresh(); pick(s._id); onClose?.(); }); }}>
    <Field label="Website address"><Input required autoFocus placeholder="www.example.com" value={f.url} onChange={(e) => set({ ...f, url: e.target.value })} /></Field>
    <Field label="Name (optional)"><Input value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} /></Field>
    <Field label="Main country of your customers"><Select value={f.country} onChange={(e) => set({ ...f, country: e.target.value })}>{Object.entries(status?.countries ?? {}).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</Select></Field>
    <Button type="submit" kind="primary" className="w-full" busy={busy === 'add'}>Add website</Button></form>;
  return first ? <div className="w-full max-w-md"><Card title="Add your website" note="The agent opens the address once to make sure it works.">{form}</Card></div> : <Modal title="Add a website" onClose={onClose!}>{form}</Modal>;
}

import { Download, Film, ImagePlus, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { api, BASE, useApi } from '../lib/api';
import { useApp } from '../lib/app';
import { Button, Empty, Loading, Modal, Problem } from './ui';

export type MediaItem = { _id: string; kind: 'image' | 'video'; name: string; width?: number; height?: number; source: string; createdAt: string };
export const mediaUrl = (id: string) => `${BASE}/api/media/${id}/file`;
export function UploadButton({ onDone, accept = 'image/png,image/jpeg,video/mp4,video/quicktime', label = 'Upload' }: { onDone: (m: MediaItem) => void; accept?: string; label?: string }) {
  const ref = useRef<HTMLInputElement>(null), [busy, set] = useState(false), { fail } = useApp();
  return <><input ref={ref} type="file" accept={accept} multiple className="hidden" onChange={async (e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; set(true); try { for (const f of files) onDone(await api<MediaItem>(`/media?name=${encodeURIComponent(f.name.slice(0, 120))}`, { body: f })); } catch (x) { fail(x); } finally { set(false); } }} /><Button busy={busy} onClick={() => ref.current?.click()}><Upload size={16} />{busy ? 'Uploading' : label}</Button></>;
}
export const Thumb = ({ m, className = '' }: { m: Pick<MediaItem, '_id' | 'kind' | 'name'>; className?: string }) => (m.kind === 'video' ? <video src={mediaUrl(m._id)} className={className} muted preload="metadata" aria-label={m.name} /> : <img src={mediaUrl(m._id)} alt={m.name} loading="lazy" className={className} />);
export function Library({ onPick, only, version = 0 }: { onPick?: (m: MediaItem) => void; only?: 'image' | 'video'; version?: number }) {
  const r = useApi<MediaItem[]>(`/media?v=${version}`), list = r.data?.filter((m) => !only || m.kind === only);
  if (r.error) return <Problem error={r.error} retry={r.reload} />; if (!list) return <Loading rows={2} />;
  if (!list.length) return <Empty icon={<ImagePlus size={28} />} title="No creatives yet">Upload your photos and videos, or make a banner in Creative Studio.</Empty>;
  return <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">{list.map((m) => { const inner = <><div className="aspect-square bg-sunk rounded-lg overflow-hidden grid place-items-center"><Thumb m={m} className="w-full h-full object-contain" /></div><div className="mt-1.5 text-[13px] truncate text-left">{m.kind === 'video' && <Film size={13} className="inline mr-1" />}{m.name}</div><div className="text-soft text-xs text-left">{m.width ? `${m.width} × ${m.height}` : m.kind}{m.source === 'upload' ? '' : ' · made with AI'}</div></>; return <li key={m._id} className="min-w-0">{onPick ? <button type="button" className="w-full rounded-lg hover:opacity-85" onClick={() => onPick(m)}>{inner}</button> : <>{inner}<a className="inline-flex items-center gap-1 text-[13px] text-accent mt-1" href={`${mediaUrl(m._id)}?download=1`}><Download size={13} />Download</a></>}</li>; })}</ul>;
}
export function MediaPicker({ onPick, onClose, only }: { onPick: (m: MediaItem) => void; onClose: () => void; only?: 'image' | 'video' }) {
  return <Modal wide title={only === 'video' ? 'Choose a video' : only === 'image' ? 'Choose an image' : 'Choose an image or video'} onClose={onClose} footer={<UploadButton onDone={onPick} accept={only === 'video' ? 'video/mp4,video/quicktime' : only === 'image' ? 'image/png,image/jpeg' : undefined} label="Upload new" />}><Library onPick={onPick} only={only} /></Modal>;
}
export function MediaField({ id, onChange, only }: { id: string | null; onChange: (m: MediaItem | null) => void; only?: 'image' | 'video' }) {
  const [open, set] = useState(false), all = useApi<MediaItem[]>(id ? '/media' : null), m = all.data?.find((x) => x._id === id);
  return <div className="flex items-center gap-3">{id && <div className="w-20 h-20 rounded-lg bg-sunk overflow-hidden flex-none">{m && <Thumb m={m} className="w-full h-full object-contain" />}</div>}<div className="space-y-1 min-w-0">{m && <div className="truncate text-[13px]">{m.name}</div>}<div className="flex flex-wrap gap-2"><Button small onClick={() => set(true)}><ImagePlus size={15} />{id ? 'Change' : only === 'image' ? 'Choose image' : 'Choose image or video'}</Button>{id && <Button small kind="quiet" onClick={() => onChange(null)}>Remove</Button>}</div></div>{open && <MediaPicker only={only} onClose={() => set(false)} onPick={(x) => { onChange(x); set(false); }} />}</div>;
}

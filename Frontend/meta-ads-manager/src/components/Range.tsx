import { useState } from 'react';
import { PRESET_LABELS, qs } from '../lib/api';
import { Input, Select } from './ui';
export type RangeValue = { preset?: string; since?: string; until?: string };
/** Remembers the chosen period while the user moves between pages. */
export function useRange(): [RangeValue, (r: RangeValue) => void, string] {
  const [r, set] = useState<RangeValue>(() => { try { return JSON.parse(sessionStorage.getItem('range') ?? '') as RangeValue; } catch { return { preset: 'last_7d' }; } });
  return [r, (v) => { sessionStorage.setItem('range', JSON.stringify(v)); set(v); }, qs(r)];
}
export function RangePicker({ value, onChange }: { value: RangeValue; onChange: (r: RangeValue) => void }) {
  const [own, setOwn] = useState(!value.preset), [d, setD] = useState({ since: value.since ?? '', until: value.until ?? '' });
  const edit = (x: Partial<typeof d>) => { const n = { ...d, ...x }; setD(n); if (n.since && n.until && n.since <= n.until) onChange(n); };
  return <div className="flex flex-wrap gap-2"><Select aria-label="Period" className="!w-auto" value={own ? 'own' : value.preset} onChange={(e) => { if (e.target.value === 'own') setOwn(true); else { setOwn(false); onChange({ preset: e.target.value }); } }}>{Object.entries(PRESET_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}<option value="own">Choose dates</option></Select>{own && <><Input type="date" aria-label="From" className="!w-auto" value={d.since} max={d.until || undefined} onChange={(e) => edit({ since: e.target.value })} /><Input type="date" aria-label="To" className="!w-auto" value={d.until} min={d.since || undefined} onChange={(e) => edit({ until: e.target.value })} /></>}</div>;
}

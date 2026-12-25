import { Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Audience, Plan } from '../../../../Backend/meta-ads-manager/backend/src/meta/plan';
import { api, compact, useApi } from '../lib/api';
import { Button, Check, Field, Input, Note, Select } from './ui';

export type Placements = Plan['placements'];
export const EMPTY_AUDIENCE: Audience = { geo: [], ageMin: 18, ageMax: 65, gender: 'all', interests: [], include: [], exclude: [], advantage: false };
export const PLACEMENT_NAMES: Record<string, string> = { instagram_feed: 'Instagram Feed', instagram_stories: 'Instagram Stories', instagram_reels: 'Instagram Reels', facebook_feed: 'Facebook Feed', facebook_stories: 'Facebook Stories', facebook_reels: 'Facebook Reels', facebook_marketplace: 'Facebook Marketplace' };
const Chips = ({ items, onRemove }: { items: { id: string; name: string }[]; onRemove: (id: string) => void }) => (items.length ? <ul className="flex flex-wrap gap-1.5 mt-2">{items.map((i) => <li key={i.id} className="inline-flex items-center gap-1 bg-accent-bg rounded-md pl-2 text-[13px]">{i.name}<button type="button" aria-label={`Remove ${i.name}`} className="p-1.5" onClick={() => onRemove(i.id)}><X size={13} /></button></li>)}</ul> : null);
/** Searches Meta's own lists, so only things that really exist there can be chosen. */
export function Finder<T>({ path, label, placeholder, show, onPick }: { path: string; label: string; placeholder: string; show: (t: T) => [string, string?]; onPick: (t: T) => void }) {
  const [q, setQ] = useState(''), [list, set] = useState<T[] | null>(null), [error, setError] = useState('');
  useEffect(() => {
    if (q.trim().length < 2) { set(null); setError(''); return; } const c = new AbortController();
    const t = setTimeout(() => api<T[]>(`${path}?q=${encodeURIComponent(q.trim())}`, { signal: c.signal }).then((r) => { set(r); setError(''); }, (e) => { if (!c.signal.aborted) { set(null); setError(e.message); } }), 350);
    return () => { clearTimeout(t); c.abort(); };
  }, [q, path]);
  return <div className="relative"><Search size={15} className="absolute left-3 top-3 text-soft" /><Input aria-label={label} placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} className="!pl-9" />
    {error && <p className="text-bad text-xs mt-1">{error}</p>}
    {list && <ul className="absolute z-20 left-0 right-0 mt-1 bg-card border border-line rounded-lg shadow-lg max-h-64 overflow-y-auto">{list.length ? list.map((t, i) => { const [a, b] = show(t); return <li key={i}><button type="button" className="w-full text-left px-3 py-2 hover:bg-sunk" onClick={() => { onPick(t); setQ(''); }}>{a}{b && <span className="block text-soft text-xs">{b}</span>}</button></li>; }) : <li className="px-3 py-2 text-soft">Meta has nothing by that name.</li>}</ul>}
  </div>;
}
export function AudienceEditor({ value: a, onChange, placements: p, onPlacements }: { value: Audience; onChange: (a: Audience) => void; placements: Placements; onPlacements: (p: Placements) => void }) {
  const set = (x: Partial<Audience>) => onChange({ ...a, ...x }), saved = useApi<{ id: string; name: string; ready: boolean }[]>('/audiences'), [size, setSize] = useState<{ low: number; high: number } | null | 'busy' | undefined>(undefined);
  const add = <T extends { id: string }>(l: T[], x: T) => (l.some((i) => i.id === x.id) ? l : [...l, x]), key = JSON.stringify([a, p]);
  useEffect(() => {
    if (!a.geo.length || a.ageMin > a.ageMax || (!p.automatic && !p.list.length)) { setSize(undefined); return; } const c = new AbortController(); setSize('busy');
    const t = setTimeout(() => api('/reach', { body: { audience: a, placements: p }, signal: c.signal }).then(setSize, () => { if (!c.signal.aborted) setSize(null); }), 700); return () => { clearTimeout(t); c.abort(); };
  }, [key]);
  const ages = Array.from({ length: 48 }, (_, i) => i + 18), age = (v: number) => (v === 65 ? '65+' : v);
  const pick = (which: 'include' | 'exclude') => <><Select aria-label={which} value="" onChange={(e) => { const x = saved.data?.find((s) => s.id === e.target.value); if (x) set({ [which]: add(a[which], { id: x.id, name: x.name }) }); }}><option value="">{saved.data?.length ? 'Choose a saved audience' : 'No saved audiences yet'}</option>{saved.data?.map((s) => <option key={s.id} value={s.id}>{s.name}{s.ready ? '' : ' (not ready)'}</option>)}</Select><Chips items={a[which]} onRemove={(id) => set({ [which]: a[which].filter((i) => i.id !== id) })} /></>;
  return (
    <div className="space-y-4">
      <div><span className="block font-medium mb-1 text-[13px]">Locations</span><Finder<{ type: 'country' | 'region' | 'city'; key: string; name: string; region?: string; country: string }> path="/search/places" label="Search locations" placeholder="Search a country, state or city" show={(g) => [g.name, [g.type, g.region, g.type !== 'country' && g.country].filter(Boolean).join(', ')]} onPick={(g) => { if (!a.geo.some((x) => x.key === g.key && x.type === g.type)) set({ geo: [...a.geo, { type: g.type, key: g.key, name: g.type === 'country' ? g.name : `${g.name}, ${g.region && g.type === 'city' ? `${g.region}, ` : ''}${g.country}` }] }); }} /><Chips items={a.geo.map((g) => ({ id: `${g.type}${g.key}`, name: g.name }))} onRemove={(id) => set({ geo: a.geo.filter((g) => `${g.type}${g.key}` !== id) })} /></div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3"><Field label="Youngest age"><Select value={a.ageMin} onChange={(e) => set({ ageMin: +e.target.value })}>{ages.map((n) => <option key={n} value={n}>{age(n)}</option>)}</Select></Field><Field label="Oldest age"><Select value={a.ageMax} onChange={(e) => set({ ageMax: +e.target.value })}>{ages.map((n) => <option key={n} value={n}>{age(n)}</option>)}</Select></Field><Field label="Gender" className="col-span-2 sm:col-span-1"><Select value={a.gender} onChange={(e) => set({ gender: e.target.value as Audience['gender'] })}><option value="all">Everyone</option><option value="female">Women</option><option value="male">Men</option></Select></Field></div>
      <div><span className="block font-medium mb-1 text-[13px]">Interests</span><Finder<{ id: string; name: string; low?: number; high?: number; path: string[] }> path="/search/interests" label="Search interests" placeholder="Search Meta's interests" show={(i) => [i.name, i.low ? `${compact(i.low)} to ${compact(i.high ?? i.low)} people` : undefined]} onPick={(i) => set({ interests: add(a.interests, { id: i.id, name: i.name }) })} /><Chips items={a.interests} onRemove={(id) => set({ interests: a.interests.filter((i) => i.id !== id) })} /></div>
      <div className="grid sm:grid-cols-2 gap-3"><div><span className="block font-medium mb-1 text-[13px]">Only show to (retargeting)</span>{pick('include')}</div><div><span className="block font-medium mb-1 text-[13px]">Never show to</span>{pick('exclude')}</div></div>
      <Check checked={a.advantage} onChange={(e) => set({ advantage: e.target.checked })} label="Advantage+ audience" hint="Meta may show ads outside these ages, genders and interests when it expects better results." />
      <fieldset className="space-y-2"><legend className="font-medium text-[13px] mb-1">Placements</legend><Check checked={p.automatic} onChange={(e) => onPlacements({ ...p, automatic: e.target.checked })} label="Let Meta choose placements" />{!p.automatic && <div className="grid sm:grid-cols-2 gap-2 pl-6">{Object.entries(PLACEMENT_NAMES).map(([k, n]) => <Check key={k} label={n} checked={p.list.includes(k as never)} onChange={(e) => onPlacements({ ...p, list: e.target.checked ? [...p.list, k as never] : p.list.filter((x) => x !== k) })} />)}</div>}</fieldset>
      {size !== undefined && <Note>{size === 'busy' ? 'Asking Meta for the audience size' : size ? <>Meta estimates <b>{compact(size.low)}{size.high !== size.low && ` to ${compact(size.high)}`}</b> people.{size.high < 50000 && ' That is small, so results may take longer.'}</> : 'Meta gives no size estimate for this audience.'}</Note>}
      {a.interests.length > 0 && <Button small kind="quiet" onClick={() => set({ interests: [] })}>Clear interests</Button>}
    </div>
  );
}
/** Turns what Meta stores into the editor's form, and names what the editor cannot show. */
export function readTargeting(t: any = {}): { audience: Audience; placements: Placements; lost: string[] } {
  const g = t.geo_locations ?? {}, lost: string[] = [], names: Record<string, string> = {}; try { const dn = new Intl.DisplayNames('en', { type: 'region' }); for (const c of g.countries ?? []) names[c] = dn.of(c) ?? c; } catch { /* the code is shown instead */ }
  const geo: Audience['geo'] = [...(g.countries ?? []).map((k: string) => ({ type: 'country' as const, key: k, name: names[k] ?? k })), ...(g.regions ?? []).map((r: any) => ({ type: 'region' as const, key: String(r.key), name: r.name ?? r.key })), ...(g.cities ?? []).map((c: any) => { const km = c.radius ? Math.round(c.distance_unit === 'mile' ? c.radius * 1.609 : c.radius) : undefined; return { type: 'city' as const, key: String(c.key), name: c.name ?? c.key, ...(km && km >= 17 && km <= 80 ? { radiusKm: km } : {}) }; })];
  for (const k of ['zips', 'custom_locations', 'places', 'country_groups', 'geo_markets', 'neighborhoods']) if (g[k]?.length) lost.push('some locations');
  const flex = (t.flexible_spec ?? []) as any[]; if (flex.length > 1 || flex.some((f) => Object.keys(f).some((k) => k !== 'interests'))) lost.push('detailed targeting groups'); if (t.exclusions) lost.push('excluded interests or behaviours'); if (t.excluded_geo_locations) lost.push('excluded locations'); if (t.locales) lost.push('languages'); if (t.user_os || t.user_device) lost.push('device settings');
  const map: Record<string, string> = { 'instagram:stream': 'instagram_feed', 'instagram:story': 'instagram_stories', 'instagram:reels': 'instagram_reels', 'facebook:feed': 'facebook_feed', 'facebook:story': 'facebook_stories', 'facebook:facebook_reels': 'facebook_reels', 'facebook:marketplace': 'facebook_marketplace' }, list: string[] = [];
  for (const f of t.publisher_platforms ?? []) { const pos = t[`${f}_positions`] as string[] | undefined; for (const x of pos ?? Object.keys(map).filter((k) => k.startsWith(`${f}:`)).map((k) => k.split(':')[1])) { const k = map[`${f}:${x}`]; if (k) list.push(k); else lost.push(`the ${f.replace('_', ' ')} ${x.replace(/_/g, ' ')} placement`); } if (!['instagram', 'facebook'].includes(f)) lost.push(`${f.replace('_', ' ')} placements`); }
  const adv = t.targeting_automation?.advantage_audience === 1, r = adv && t.age_range ? t.age_range : [t.age_min ?? 18, t.age_max ?? 65], n = (l: any[] = []) => l.map((x) => ({ id: String(x.id), name: x.name ?? 'Saved audience' }));
  return { audience: { geo, ageMin: Math.max(18, r[0]), ageMax: r[1], gender: t.genders?.length === 1 ? (t.genders[0] === 1 ? 'male' : 'female') : 'all', interests: n(flex[0]?.interests ?? t.interests), include: n(t.custom_audiences), exclude: n(t.excluded_custom_audiences), advantage: adv }, placements: { automatic: !t.publisher_platforms?.length, list: list as never }, lost: [...new Set(lost)] };
}

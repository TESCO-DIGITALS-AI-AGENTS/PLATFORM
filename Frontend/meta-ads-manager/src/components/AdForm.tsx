import type { Plan } from '../../../../Backend/meta-ads-manager/backend/src/meta/plan';
import { nice, useApi } from '../lib/api';
import { MediaField } from './Media';
import { Field, Input, Select, Textarea } from './ui';
export type AdDraft = Plan['variations'][number];
export const CTAS = ['LEARN_MORE', 'SHOP_NOW', 'SIGN_UP', 'BOOK_NOW', 'CONTACT_US', 'GET_OFFER', 'GET_QUOTE', 'ORDER_NOW', 'SUBSCRIBE', 'APPLY_NOW', 'DOWNLOAD', 'INSTALL_MOBILE_APP'];
export const newAd = (n = 1): AdDraft => ({ name: `Ad ${n}`, primaryText: '', headline: '', description: '', mediaId: null });
type Copy = { _id: string; input: { product: string }; output: { variations: { angle: string; primaryText: string; headline: string; description: string }[]; retargeting: { primaryText: string; headline: string }[]; offer: { primaryText: string; headline: string } | null } };
export function AdForm({ ad, onChange, only }: { ad: AdDraft; onChange: (a: AdDraft) => void; only?: 'image' | 'video' }) {
  const saved = useApi<Copy[]>('/saved/copy'), set = (x: Partial<AdDraft>) => onChange({ ...ad, ...x }), all = (saved.data ?? []).flatMap((s) => [...s.output.variations.map((v) => ({ ...v, t: v.angle })), ...(s.output.offer ? [{ ...s.output.offer, description: '', t: 'Offer' }] : []), ...s.output.retargeting.map((v) => ({ ...v, description: '', t: 'Retargeting' }))].map((v) => ({ ...v, product: s.input.product })));
  return <div className="space-y-3"><MediaField id={ad.mediaId ?? null} only={only} onChange={(m) => set({ mediaId: m?._id ?? null })} />
    {all.length > 0 && <Field label="Use saved text"><Select value="" onChange={(e) => { const v = all[+e.target.value]; if (v) set({ primaryText: v.primaryText, headline: v.headline, description: v.description }); }}><option value="">Choose text from AI Ad Copywriter</option>{all.map((v, i) => <option key={i} value={i}>{v.product.slice(0, 30)}: {v.t.slice(0, 50)}</option>)}</Select></Field>}
    <Field label="Primary text" hint={`${ad.primaryText.length} characters. Meta shows about 125 before "See more".`}><Textarea rows={4} value={ad.primaryText} maxLength={5000} onChange={(e) => set({ primaryText: e.target.value })} /></Field>
    <div className="grid sm:grid-cols-2 gap-3"><Field label="Headline" hint={ad.headline.length > 40 ? 'Longer than 40 characters may be cut off.' : undefined}><Input value={ad.headline} maxLength={255} onChange={(e) => set({ headline: e.target.value })} /></Field><Field label="Description"><Input value={ad.description} maxLength={255} onChange={(e) => set({ description: e.target.value })} /></Field></div><Field label="Ad name (only you see this)"><Input value={ad.name} maxLength={200} onChange={(e) => set({ name: e.target.value })} /></Field></div>;
}
export const CtaSelect = ({ value, onChange }: { value: string; onChange: (v: Plan['cta']) => void }) => <Select value={value} onChange={(e) => onChange(e.target.value as Plan['cta'])}>{CTAS.map((c) => <option key={c} value={c}>{nice(c)}</option>)}</Select>;
export type Goals = Record<string, { objective: string; label: string; needs: string[] }>;
export const useGoals = () => useApi<{ goals: Goals }>('/goals').data?.goals;
export function GoalSelect({ value, onChange, goals, objective }: { value: string; onChange: (v: Plan['goal']) => void; goals: Goals; objective?: string }) {
  const by = new Map<string, [string, string][]>(); for (const [k, g] of Object.entries(goals)) if (!objective || g.objective === objective) by.set(g.objective, [...(by.get(g.objective) ?? []), [k, g.label]]);
  return <Select value={value} onChange={(e) => onChange(e.target.value as Plan['goal'])}>{[...by].map(([o, l]) => <optgroup key={o} label={nice(o)}>{l.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</optgroup>)}</Select>;
}
/** The fields a goal needs besides budget and audience. */
export function Destination({ goal, value: p, onChange }: { goal?: { needs: string[] }; value: Pick<Plan, 'link' | 'leadFormId' | 'appId' | 'appStoreUrl'>; onChange: (x: Partial<Plan>) => void }) {
  const need = goal?.needs ?? [], forms = useApi<{ id: string; name: string }[]>(need.includes('leadForm') ? '/leadforms' : null);
  return <>{!need.includes('leadForm') && !need.includes('app') && <Field label={need.includes('link') ? 'Website link' : 'Website link (optional)'}><Input type="url" placeholder="https://" value={p.link ?? ''} onChange={(e) => onChange({ link: e.target.value || null })} /></Field>}
    {need.includes('leadForm') && <Field label="Instant form" hint={forms.error?.message ?? (forms.data && !forms.data.length ? 'This Page has no active instant form. Create one in Meta Ads Manager under Instant forms.' : undefined)}><Select value={p.leadFormId ?? ''} onChange={(e) => onChange({ leadFormId: e.target.value || null })}><option value="">{forms.loading ? 'Loading forms' : 'Choose a form'}</option>{forms.data?.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</Select></Field>}
    {need.includes('app') && <><Field label="Meta app ID"><Input inputMode="numeric" value={p.appId ?? ''} onChange={(e) => onChange({ appId: e.target.value.replace(/\D/g, '') || null })} /></Field><Field label="App store link"><Input type="url" value={p.appStoreUrl ?? ''} onChange={(e) => onChange({ appStoreUrl: e.target.value || null })} /></Field></>}</>;
}

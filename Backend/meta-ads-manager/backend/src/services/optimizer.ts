import { Analysis, type UserDoc } from '../db';
import { addDays, resolve, type Range } from '../lib/dates';
import { money } from '../lib/money';
import type { Meta } from '../meta/client';
import { adsets, ads, campaigns, type Ad, type AdSet, type Campaign } from './campaigns';
import { insights, type Row } from './insights';
import type { OpKey } from './operations';

export type Finding = {
  key: string; kind: 'waste' | 'high_cost' | 'winner' | 'creative' | 'unusual_spend'; severity: 'high' | 'medium' | 'good';
  level: 'account' | 'campaign' | 'ad'; id: string; name: string; title: string; why: string; evidence: { label: string; value: string }[];
  advice: string; estimate?: string; proposal?: { op: OpKey; params: Record<string, unknown>; label: string };
};
const median = (n: number[]) => { const s = [...n].sort((a, b) => a - b); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : null; };
type Input = { cur: string; minSpend: number; maxChangePct: number; campaignRows: Row[]; adRows: Row[]; daily: Row[]; campaigns: Campaign[]; adsets: AdSet[]; ads: Ad[] };

/** Plain arithmetic on Meta's numbers, so every finding can be checked and the AI cannot invent one. */
export function analyse(d: Input): Finding[] {
  const out: Finding[] = [], $ = (n: number | null) => money(n, d.cur);
  const live = new Set(d.campaigns.filter((c) => c.effective === 'ACTIVE').map((c) => c.id)), liveAds = new Set(d.ads.filter((a) => a.effective === 'ACTIVE').map((a) => a.id));
  // Costs are only compared between items that count the same kind of result.
  const peers = (rows: Row[], type: string | null, not: string) => median(rows.filter((r) => r.id !== not && r.resultType === type && (r.results ?? 0) > 0).map((r) => r.costPerResult!));
  const evidence = (r: Row) => [{ label: 'Spend', value: $(r.spend) }, { label: r.resultType ?? 'Results', value: String(r.results ?? 0) }, { label: 'Cost per result', value: r.costPerResult === null ? 'no results' : $(r.costPerResult) }, ...(r.roas !== null ? [{ label: 'ROAS', value: r.roas.toFixed(2) }] : []), { label: 'CTR', value: r.ctr === null ? 'none' : `${r.ctr.toFixed(2)}%` }];
  /** The budget may live on the campaign or on its ad sets. With several ad sets the user should choose, so no button is offered. */
  const budget = (campaignId: string, pct: number): Finding['proposal'] => {
    const c = d.campaigns.find((x) => x.id === campaignId), sets = d.adsets.filter((s) => s.campaignId === campaignId && s.effective === 'ACTIVE' && s.daily);
    const at = c?.daily ? { level: 'campaign', id: c.id, now: c.daily } : sets.length === 1 ? { level: 'adset', id: sets[0].id, now: sets[0].daily! } : null;
    if (!at) return; const amount = Math.round(at.now * (1 + pct / 100)); if (amount < 1 || amount === at.now) return;
    return { op: 'set_budget', params: { level: at.level, id: at.id, type: 'daily', amount }, label: `${pct > 0 ? 'Raise' : 'Lower'} to ${$(amount)} a day` };
  };
  const step = Math.min(20, d.maxChangePct);
  for (const r of d.campaignRows) {
    if (!live.has(r.id) || r.resultType === null || r.resultType === 'Reach') continue;
    const typical = peers(d.campaignRows, r.resultType, r.id), enough = r.spend >= Math.max(d.minSpend, typical ? typical * 2 : 0);
    if (!r.results && enough) out.push({ key: `waste:${r.id}`, kind: 'waste', severity: 'high', level: 'campaign', id: r.id, name: r.name, title: `"${r.name}" is spending without results`, why: `It spent ${$(r.spend)} and recorded no ${r.resultType.toLowerCase()}.${typical ? ` Similar campaigns pay about ${$(typical)} for each one.` : ''}`, evidence: evidence(r), advice: 'Check that tracking works, then pause it or change the offer, audience or creative.', estimate: `Pausing would free about ${$(r.spend / 14)} a day, based on the last 14 days.`, proposal: { op: 'set_status', params: { level: 'campaign', id: r.id, status: 'PAUSED' }, label: 'Pause campaign' } });
    else if (typical && r.costPerResult! > typical * 1.5 && enough) out.push({ key: `cost:${r.id}`, kind: 'high_cost', severity: 'medium', level: 'campaign', id: r.id, name: r.name, title: `"${r.name}" pays too much per result`, why: `Its cost per result is ${$(r.costPerResult)}, against about ${$(typical)} for your similar campaigns.`, evidence: evidence(r), advice: 'Lower its budget and test new creative before spending more here.', estimate: `At the typical cost, the same spend would bring about ${Math.round(r.spend / typical)} results instead of ${r.results}.`, proposal: budget(r.id, -step) });
    else if (typical && (r.results ?? 0) >= 5 && r.costPerResult! < typical * 0.75) out.push({ key: `win:${r.id}`, kind: 'winner', severity: 'good', level: 'campaign', id: r.id, name: r.name, title: `"${r.name}" is your better performer`, why: `It pays ${$(r.costPerResult)} per result, against about ${$(typical)} for your similar campaigns.`, evidence: evidence(r), advice: `Move budget here in steps of ${step}% or less and watch the cost per result.`, estimate: 'Costs usually rise as budgets grow, so expect a smaller gain than today\'s cost suggests.', proposal: budget(r.id, step) });
  }
  for (const r of d.adRows) {
    if (!liveAds.has(r.id) || r.resultType === null || r.resultType === 'Reach') continue;
    const siblings = d.adRows.filter((x) => x.adsetId === r.adsetId && x.resultType === r.resultType), typical = peers(siblings, r.resultType, r.id) ?? peers(d.adRows, r.resultType, r.id);
    const running = d.ads.filter((a) => a.adsetId === r.adsetId && a.effective === 'ACTIVE').length, enough = r.spend >= Math.max(d.minSpend, typical ? typical * 2 : 0);
    const pause = running > 1 ? { op: 'set_status' as const, params: { level: 'ad', id: r.id, status: 'PAUSED' }, label: 'Pause ad' } : undefined;
    if (!r.results && enough) out.push({ key: `ad-waste:${r.id}`, kind: 'waste', severity: 'high', level: 'ad', id: r.id, name: r.name, title: `Ad "${r.name}" has no results`, why: `It spent ${$(r.spend)} in "${r.adset}" without a single result.`, evidence: evidence(r), advice: pause ? 'Pause it so the budget goes to the other ads in this ad set.' : 'It is the only running ad in its ad set. Add a new version before pausing it.', proposal: pause });
    else if (typical && enough && (r.costPerResult ?? 0) > typical * 2) out.push({ key: `ad-cost:${r.id}`, kind: 'high_cost', severity: 'medium', level: 'ad', id: r.id, name: r.name, title: `Ad "${r.name}" is expensive`, why: `It pays ${$(r.costPerResult)} per result, more than twice the usual ${$(typical)}.`, evidence: evidence(r), advice: pause ? 'Pause it, or replace it with a new variation.' : 'Test a new variation next to it.', proposal: pause });
    else if ((r.frequency ?? 0) >= 3.5 && r.impressions > 1000) out.push({ key: `tired:${r.id}`, kind: 'creative', severity: 'medium', level: 'ad', id: r.id, name: r.name, title: `Ad "${r.name}" may be wearing out`, why: `People have seen it ${r.frequency!.toFixed(1)} times on average in 14 days.`, evidence: [{ label: 'Frequency', value: r.frequency!.toFixed(1) }, ...evidence(r)], advice: 'Test two or three fresh creatives with a different opening or image.' });
  }
  const days = [...d.daily].sort((a, b) => a.date!.localeCompare(b.date!)), last = days.at(-1), past = days.slice(0, -1).map((r) => r.spend);
  if (last && past.length >= 7) {
    const mean = past.reduce((a, b) => a + b, 0) / past.length, sd = Math.sqrt(past.reduce((a, b) => a + (b - mean) ** 2, 0) / past.length), diff = last.spend - mean;
    if (mean > 0 && Math.abs(diff) > Math.max(2.5 * sd, mean * 0.5)) out.push({ key: `spike:${last.date}`, kind: 'unusual_spend', severity: diff > 0 ? 'high' : 'medium', level: 'account', id: 'account', name: 'Account', title: `Spending ${diff > 0 ? 'jumped' : 'dropped'} on ${last.date}`, why: `The account spent ${$(last.spend)} that day, against a usual ${$(mean)}.`, evidence: [{ label: 'That day', value: $(last.spend) }, { label: 'Daily average', value: $(mean) }], advice: diff > 0 ? 'Check recent budget changes and newly started campaigns.' : 'Check for paused campaigns, rejected ads or a payment problem.' });
  }
  const order = { high: 0, medium: 1, good: 2 }; return out.sort((a, b) => order[a.severity] - order[b.severity]);
}
export async function runAnalysis(m: Meta, user: UserDoc, now = new Date()) {
  const range: Range = resolve('last_14d', m.account.timezone, now), lim = user.settings!.limits!;
  const [campaignRows, adRows, daily, cs, ss, as] = await Promise.all([insights(m, { level: 'campaign', range }), insights(m, { level: 'ad', range }), insights(m, { level: 'account', range: { since: addDays(range.since, -7), until: range.until }, daily: true }), campaigns(m), adsets(m), ads(m)]);
  const findings = analyse({ cur: m.cur, minSpend: lim.minSpend, maxChangePct: lim.maxChangePct, campaignRows, adRows, daily, campaigns: cs, adsets: ss, ads: as });
  const active = cs.filter((c) => c.effective === 'ACTIVE'), total = campaignRows.reduce((s, r) => s + r.spend, 0);
  const allocation = campaignRows.filter((r) => r.spend > 0).sort((a, b) => b.spend - a.spend).slice(0, 12).map((r) => ({ id: r.id, name: r.name, share: total ? (r.spend / total) * 100 : 0, spend: r.spend, results: r.results, resultType: r.resultType, costPerResult: r.costPerResult, roas: r.roas }));
  const result = { range, currency: m.cur, findings, allocation, checked: { campaigns: active.length, ads: as.filter((a) => a.effective === 'ACTIVE').length }, spend: total, at: now.toISOString() };
  await Analysis.create({ user: user._id, accountId: m.account.id, result });
  return result;
}
export type AnalysisResult = Awaited<ReturnType<typeof runAnalysis>>;

import fs from 'node:fs';
import PDFDocument from 'pdfkit';
import writeExcelFile from 'write-excel-file/node';
import { aiReady } from '../ai/claude';
import { summariseReport, type ReportSummary } from '../ai/generate';
import { log, Report, type ReportDoc, type UserDoc } from '../db';
import { addDays, previous, todayIn, type Range } from '../lib/dates';
import { HttpError } from '../lib/http';
import { money } from '../lib/money';
import type { Meta } from '../meta/client';
import { ads as listAds, adsets, campaigns } from './campaigns';
import { change, insights, totals, type Metrics, type Row } from './insights';
import { analyse } from './optimizer';

export type Kind = 'daily' | 'weekly' | 'monthly';
/** The last finished day, Monday-to-Sunday week or calendar month. */
export function period(kind: Kind, tz: string, now = new Date()): Range {
  const t = todayIn(tz, now);
  if (kind === 'daily') { const y = addDays(t, -1); return { since: y, until: y }; }
  if (kind === 'weekly') { const mon = addDays(t, -((new Date(`${t}T00:00:00Z`).getUTCDay() + 6) % 7)); return { since: addDays(mon, -7), until: addDays(mon, -1) }; }
  const end = addDays(`${t.slice(0, 7)}-01`, -1); return { since: `${end.slice(0, 7)}-01`, until: end };
}
const slim = ({ id, name, campaign, segment, spend, impressions, linkClicks, ctr, cpc, leads, purchases, value, roas, results, resultType, costPerResult }: Row) => ({ id, name, campaign, segment, spend, impressions, linkClicks, ctr, cpc, leads, purchases, value, roas, results, resultType, costPerResult });
type Slim = ReturnType<typeof slim>;
export type ReportData = { totals: Metrics & { empty: boolean }; before: Metrics & { empty: boolean }; beforeRange: Range; campaigns: Slim[]; best: Slim[]; worst: Slim[]; audience: Slim[]; placements: Slim[]; daily: { date: string; spend: number; results: number }[]; findings: { title: string; why: string; advice: string }[] };

export async function buildReport(m: Meta, user: UserDoc, kind: Kind, auto = false, now = new Date()): Promise<ReportDoc> {
  const range = period(kind, m.account.timezone, now), key = { user: user._id, accountId: m.account.id, kind, ...range };
  const before = previous(range, kind === 'monthly' ? 'last_month' : undefined);
  const [t, b, camp, ad, aud, plc, days, cs, ss, as] = await Promise.all([
    totals(m, range), totals(m, before), insights(m, { level: 'campaign', range }), insights(m, { level: 'ad', range }), insights(m, { level: 'account', range, breakdowns: ['age', 'gender'] }), insights(m, { level: 'account', range, breakdowns: ['publisher_platform', 'platform_position'] }),
    insights(m, { level: 'account', range, daily: true }), campaigns(m), adsets(m), listAds(m)]);
  const lim = user.settings!.limits!, counted = ad.filter((a) => a.resultType !== null && a.resultType !== 'Reach' && a.spend > 0);
  const findings = analyse({ cur: m.cur, minSpend: lim.minSpend, maxChangePct: lim.maxChangePct, campaignRows: camp, adRows: ad, daily: [], campaigns: cs, adsets: ss, ads: as });
  // Ranked by purchases value first when the account sells, otherwise by cost per result.
  const best = counted.filter((a) => a.results).sort((x, y) => (y.roas ?? 0) - (x.roas ?? 0) || x.costPerResult! - y.costPerResult!).slice(0, 5), top = new Set(best.map((a) => a.id));
  const worst = counted.filter((a) => !top.has(a.id)).sort((x, y) => (y.costPerResult ?? Infinity) - (x.costPerResult ?? Infinity) || y.spend - x.spend).slice(0, 5);
  const bySpend = (l: Row[]) => l.sort((x, y) => y.spend - x.spend).map(slim);
  const data: ReportData = { totals: t, before: b, beforeRange: before, campaigns: bySpend(camp), best: best.map(slim), worst: worst.map(slim), audience: bySpend(aud), placements: bySpend(plc), daily: days.map((d) => ({ date: d.date!, spend: d.spend, results: d.leads + d.purchases })), findings: findings.map(({ title, why, advice }) => ({ title, why, advice })) };
  let ai: { by: 'claude'; summary: ReportSummary } | { by: 'rules'; reason: string } = { by: 'rules', reason: aiReady() ? 'There was no advertising in this period.' : 'The Claude API key is not set.' };
  if (aiReady() && !t.empty) try { ai = { by: 'claude', summary: await summariseReport({ kind, period: range, comparedWith: before, currency: m.cur, ...data, campaigns: data.campaigns.slice(0, 25), audience: data.audience.slice(0, 15), placements: data.placements.slice(0, 15) }) }; } catch (e) { ai = { by: 'rules', reason: (e as Error).message }; }
  const r = await Report.findOneAndUpdate(key, { ...key, accountName: m.account.name, currency: m.cur, auto, data, ai }, { upsert: true, returnDocument: 'after' });
  await log(user._id, auto ? 'automation' : 'user', 'report', `Created the ${kind} report for ${range.since}${range.until !== range.since ? ` to ${range.until}` : ''}`, { accountId: m.account.id });
  return r!;
}
const num = (n: number | null | undefined, d = 0) => (n === null || n === undefined ? '-' : n.toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: d }));
const label = (r: Slim) => (r.segment ? Object.values(r.segment).map((s) => s.replaceAll('_', ' ')).join(', ') : r.name);
export const fileName = (r: ReportDoc, ext: string) => `${r.kind}-report-${r.since}${r.until !== r.since ? `-to-${r.until}` : ''}.${ext}`;
function kpis(d: ReportData, cur: string): [string, string, number | null][] {
  const t = d.totals, b = d.before, $ = (n: number | null) => (n === null ? '-' : money(n, cur));
  return [['Ad spend', $(t.spend), change(t.spend, b.spend)], ['Impressions', num(t.impressions), change(t.impressions, b.impressions)], ['Reach', num(t.reach), change(t.reach, b.reach)], ['Link clicks', num(t.linkClicks), change(t.linkClicks, b.linkClicks)], ['CTR', t.ctr === null ? '-' : `${num(t.ctr, 2)}%`, change(t.ctr, b.ctr)], ['CPC', $(t.cpc), change(t.cpc, b.cpc)], ['CPM', $(t.cpm), change(t.cpm, b.cpm)],
    ['Leads', num(t.leads), change(t.leads, b.leads)], ['Purchases', num(t.purchases), change(t.purchases, b.purchases)], ['Cost per result', t.resultType === 'Mixed' ? 'Mixed results' : $(t.costPerResult), change(t.costPerResult, b.costPerResult)], ['Conversion value', $(t.value), change(t.value, b.value)], ['ROAS', num(t.roas, 2), change(t.roas, b.roas)]];
}
const pctText = (n: number | null) => (n === null ? '' : `${n > 0 ? '+' : ''}${n.toFixed(1)}%`);

// The PDF's built-in fonts have no rupee sign or Indian scripts, so system fonts are used where they exist.
const FONT_FILES: Record<string, [string, string?][]> = {
  body: [['C:/Windows/Fonts/segoeui.ttf'], ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'], ['/System/Library/Fonts/Supplemental/Arial Unicode.ttf']], bold: [['C:/Windows/Fonts/segoeuib.ttf'], ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'], ['/System/Library/Fonts/Supplemental/Arial Unicode.ttf']],
  indic: [['C:/Windows/Fonts/Nirmala.ttf'], ['C:/Windows/Fonts/Nirmala.ttc', 'NirmalaUI'], ['/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf']],
};
export function pdf(r: ReportDoc): Promise<Buffer> {
  const d = r.data as ReportData, cur = r.currency!, doc = new PDFDocument({ size: 'A4', margin: 44, bufferPages: true, info: { Title: `${r.kind} report`, Author: 'AI Meta Ads Manager' } }), chunks: Buffer[] = [];
  const done = new Promise<Buffer>((ok, no) => { doc.on('data', (c) => chunks.push(c)); doc.on('end', () => ok(Buffer.concat(chunks))); doc.on('error', no); });
  const has: Record<string, boolean> = {};
  for (const [k, files] of Object.entries(FONT_FILES)) { const f = files.find(([p]) => fs.existsSync(p)); if (f) try { doc.registerFont(k, f[0], f[1]); doc.font(k); has[k] = true; } catch { has[k] = false; } }
  const use = (s: string, bold = false) => doc.font(/[\u0900-\u0dff]/.test(s) && has.indic ? 'indic' : bold ? (has.bold ? 'bold' : 'Helvetica-Bold') : has.body ? 'body' : 'Helvetica');
  const clean = (s: string) => (has.body ? s : s.replaceAll('₹', 'Rs '));
  const W = doc.page.width - 88, X = 44, INK = '#191919', MUTE = '#666666', LINE = '#dddddd';
  const room = (h: number) => { if (doc.y + h > doc.page.height - 56) doc.addPage(); };
  const text = (s: string, size = 10, o: { bold?: boolean; color?: string; gap?: number } = {}) => { s = clean(s); use(s, o.bold); doc.fontSize(size); room(doc.heightOfString(s, { width: W })); doc.fillColor(o.color ?? INK).text(s, X, doc.y, { width: W }); doc.y += o.gap ?? 4; };
  const heading = (s: string) => { room(110); doc.y += 12; text(s, 13, { bold: true, gap: 6 }); };
  const table = (head: string[], rows: string[][], widths: number[]) => {
    const draw = (cells: string[], bold: boolean) => {
      const h = Math.min(40, Math.max(...cells.map((c, i) => { use(clean(c), bold); return doc.fontSize(8.5).heightOfString(clean(c), { width: widths[i] * W - 8 }); }))) + 8; room(h); const y = doc.y; let x = X;
      cells.forEach((c, i) => { use(clean(c), bold); doc.fontSize(8.5).fillColor(bold ? MUTE : INK).text(clean(c), x + 2, y + 4, { width: widths[i] * W - 8, height: h - 6, ellipsis: true, align: i ? 'right' : 'left' }); x += widths[i] * W; });
      doc.moveTo(X, y + h).lineTo(X + W, y + h).lineWidth(0.5).strokeColor(LINE).stroke(); doc.y = y + h;
    };
    draw(head, true); rows.forEach((c) => draw(c, false)); doc.x = X; doc.y += 4;
  };
  text(`${r.kind!.charAt(0).toUpperCase()}${r.kind!.slice(1)} advertising report`, 20, { bold: true, gap: 2 });
  text(`${r.accountName}  |  ${r.since}${r.until !== r.since ? ` to ${r.until}` : ''}  |  compared with ${d.beforeRange.since}${d.beforeRange.until !== d.beforeRange.since ? ` to ${d.beforeRange.until}` : ''}`, 9.5, { color: MUTE, gap: 10 });
  if (d.totals.empty) text('No ads ran in this period.', 11);
  const cards = kpis(d, cur), cw = W / 4; room(cards.length / 4 * 52);
  cards.forEach(([k, v, c], i) => { const x = X + (i % 4) * cw, y = doc.y; use('a'); doc.fontSize(8).fillColor(MUTE).text(k, x, y, { width: cw - 8, lineBreak: false }); use('a', true); doc.fontSize(12.5).fillColor(INK).text(clean(v), x, y + 12, { width: cw - 8, height: 16, ellipsis: true }); use('a'); doc.fontSize(8).fillColor(MUTE).text(pctText(c), x, y + 30, { width: cw - 8, lineBreak: false }); doc.y = i % 4 === 3 ? y + 50 : y; }); doc.x = X;
  const ai = r.ai as any;
  if (ai?.by === 'claude') {
    heading('Summary by Claude'); text(ai.summary.headline, 11, { bold: true }); text(ai.summary.summary, 10, { gap: 8 });
    for (const [h, l] of [['What went well', ai.summary.wins], ['What needs attention', ai.summary.problems]] as const) if (l.length) { text(h, 10, { bold: true }); l.forEach((s: string) => text(`•  ${s}`)); doc.y += 4; }
    text('Recommended next steps', 10, { bold: true }); ai.summary.actions.forEach((a: any) => { text(`•  ${a.action}`, 10, { gap: 1 }); text(a.why, 9, { color: MUTE, gap: 1 }); if (a.expected) text(`Expected effect (estimate): ${a.expected}`, 9, { color: MUTE }); });
  } else if (d.findings.length) { heading('Recommendations from the numbers'); text(`Written by fixed rules, not by AI. ${ai?.reason ?? ''}`, 8.5, { color: MUTE }); d.findings.slice(0, 8).forEach((f) => { text(`•  ${f.title}`, 10, { gap: 1 }); text(`${f.why} ${f.advice}`, 9, { color: MUTE }); }); }
  const rows = (l: Slim[]) => l.map((c) => [label(c), money(c.spend, cur), num(c.linkClicks), c.ctr === null ? '-' : `${num(c.ctr, 2)}%`, c.results === null ? '-' : `${num(c.results)} ${c.resultType ?? ''}`, c.costPerResult === null ? '-' : money(c.costPerResult, cur), num(c.roas, 2)]), head = (n: string) => [n, 'Spend', 'Clicks', 'CTR', 'Results', 'Cost / result', 'ROAS'], wid = [0.3, 0.14, 0.1, 0.09, 0.16, 0.13, 0.08];
  if (d.campaigns.length) { heading('Campaigns'); table(head('Campaign'), rows(d.campaigns.slice(0, 40)), wid); }
  if (d.best.length) { heading('Best ads'); table(head('Ad'), rows(d.best), wid); }
  if (d.worst.length) { heading('Ads that need attention'); table(head('Ad'), rows(d.worst), wid); }
  const seg = (l: Slim[]) => l.slice(0, 14).map((c) => [label(c), money(c.spend, cur), num(c.impressions), num(c.linkClicks), c.ctr === null ? '-' : `${num(c.ctr, 2)}%`, num(c.leads), num(c.purchases)]);
  for (const [h, l] of [['Audience by age and gender', d.audience], ['Placements', d.placements]] as const) if (l.length) { heading(h); table([h === 'Placements' ? 'Placement' : 'Audience', 'Spend', 'Impressions', 'Clicks', 'CTR', 'Leads', 'Purchases'], seg(l), [0.3, 0.15, 0.14, 0.11, 0.1, 0.09, 0.11]); }
  const pages = doc.bufferedPageRange();
  for (let i = 0; i < pages.count; i++) { doc.switchToPage(i); doc.page.margins.bottom = 0; use('a'); doc.fontSize(8).fillColor(MUTE).text(`Performance figures come from Meta. Page ${i + 1} of ${pages.count}`, X, doc.page.height - 34, { width: W, align: 'center', lineBreak: false }); }
  doc.end(); return done;
}
export async function excel(r: ReportDoc): Promise<Buffer> {
  const d = r.data as ReportData, cur = r.currency!, ai = r.ai as any;
  type Cell = { value: string | number; type: StringConstructor | NumberConstructor; fontWeight?: 'bold'; format?: string } | null;
  const S = (v: string, bold = false): Cell => ({ value: v.slice(0, 32000), type: String, ...(bold ? { fontWeight: 'bold' as const } : {}) }), N = (v: number | null | undefined, format = '#,##0'): Cell => (v === null || v === undefined || !Number.isFinite(v) ? null : { value: v, type: Number, format });
  const H = (...h: string[]) => h.map((x) => S(x, true)), M = '#,##0.00';
  const perf = (first: string, l: Slim[]) => [H(first, `Spend (${cur})`, 'Impressions', 'Link clicks', 'CTR %', `CPC (${cur})`, 'Leads', 'Purchases', `Value (${cur})`, 'ROAS', 'Results', 'Result type', `Cost per result (${cur})`), ...l.map((c) => [S(label(c)), N(c.spend, M), N(c.impressions), N(c.linkClicks), N(c.ctr, M), N(c.cpc, M), N(c.leads), N(c.purchases), N(c.value, M), N(c.roas, M), N(c.results), S(c.resultType ?? ''), N(c.costPerResult, M)])];
  const t = d.totals, b = d.before, pair = (l: string, k: keyof Metrics, f?: string) => [S(l), N(t[k] as number, f), N(b[k] as number, f), N(change(t[k] as number, b[k] as number), '0.0')];
  const advice = ai?.by === 'claude' ? [H('Summary by Claude'), [S(ai.summary.headline)], [S(ai.summary.summary)], [], H('Next step', 'Why', 'Expected effect (estimate)'), ...ai.summary.actions.map((a: any) => [S(a.action), S(a.why), S(a.expected)])] : [H('Recommendations from fixed rules (not AI)'), ...d.findings.map((f) => [S(f.title), S(f.why), S(f.advice)])];
  const wide = [{ width: 38 }, ...Array(12).fill({ width: 15 })];
  const sheets = [
    { sheet: 'Summary', columns: [{ width: 24 }, { width: 18 }, { width: 18 }, { width: 12 }], data: [[S(`${r.kind} report: ${r.accountName}`, true)], [S(`${r.since} to ${r.until}, compared with ${d.beforeRange.since} to ${d.beforeRange.until}`)], [], H('Metric', 'This period', 'Before', 'Change %'), pair(`Ad spend (${cur})`, 'spend', M), pair('Impressions', 'impressions'), pair('Reach', 'reach'), pair('Link clicks', 'linkClicks'), pair('CTR %', 'ctr', M), pair(`CPC (${cur})`, 'cpc', M), pair(`CPM (${cur})`, 'cpm', M), pair('Leads', 'leads'), pair('Purchases', 'purchases'), pair(`Cost per result (${cur})`, 'costPerResult', M), pair(`Conversion value (${cur})`, 'value', M), pair('ROAS', 'roas', M)] },
    { sheet: 'Recommendations', columns: [{ width: 60 }, { width: 60 }, { width: 60 }], data: advice }, { sheet: 'Campaigns', columns: wide, data: perf('Campaign', d.campaigns) }, { sheet: 'Best ads', columns: wide, data: perf('Ad', d.best) }, { sheet: 'Weak ads', columns: wide, data: perf('Ad', d.worst) }, { sheet: 'Audience', columns: wide, data: perf('Age, gender', d.audience) }, { sheet: 'Placements', columns: wide, data: perf('Placement', d.placements) },
  ];
  return (await writeExcelFile(sheets as any)).toBuffer();
}
export async function reportOf(user: UserDoc, id: string) { const r = await Report.findOne({ _id: id, user: user._id }); if (!r) throw new HttpError(404, 'That report no longer exists.'); return r; }

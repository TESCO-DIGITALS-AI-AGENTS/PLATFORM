/** Runs the real agents against the analysed test footage. Uses the API key, so it is not part of `npm test`. */
import 'dotenv/config';
import fs from 'node:fs'; import path from 'node:path';
import { describeScenes, runAgents, writeStyleGuide } from '@ave/agents';
import { type Asset, type Brief, DEFAULT_BRAND, type StyleGuide, emptyBrief, applyOp, emptyTimeline, layout } from '@ave/shared';
import { ROOT, grabFrame, ingest, matchSound, studyReference, trackObject, probe, transcribe } from '@ave/video-engine';
import { makeMedia } from './make-media';
const M = await makeMedia(), OUT = path.join(ROOT, 'tests/output/agents'); fs.mkdirSync(OUT, { recursive: true });
const cache = path.join(OUT, 'assets.json');
let assets: Asset[] = fs.existsSync(cache) ? JSON.parse(fs.readFileSync(cache, 'utf8')) : [];
if (!assets.length) {
  for (const [id, f, role] of [['footage1', path.join(M, 'footage.mp4'), 'footage'], ...JSON.parse(fs.readFileSync(path.join(ROOT, 'library/library.json'), 'utf8')).map((x: any) => [x.id, path.join(ROOT, 'library', `${x.id}.m4a`), x.role, x.tags])] as any[]) {
    const p = await probe(f), r = await ingest(f, path.join(OUT, id), p, role === 'music', () => {});
    assets.push({ id, name: path.basename(f), kind: p.kind, role, status: 'ready', duration: r.duration, width: p.width, height: p.height, fps: p.fps, hasAudio: p.hasAudio, codec: p.codec, size: p.size, url: '', proxyUrl: '', thumbUrl: '', analysis: r.analysis, transcript: null, described: false, tags: [], license: '', builtin: role !== 'footage', projectId: role === 'footage' ? 'p' : null, createdAt: '' });
  }
  fs.writeFileSync(cache, JSON.stringify(assets));
}
const brand = { ...DEFAULT_BRAND, name: 'REDVEIN', tagline: 'Bleed bold' };
let t = applyOp(emptyTimeline(1280, 720, 30), 'add_clip', { assetId: 'footage1' }, { assets, brand }).timeline;
const hist: any[] = []; const brief: Brief = emptyBrief(); let guide: StyleGuide | null = null; const file = path.join(M, 'footage.mp4');
// REF=file.mp4 studies a reference first. ASK=1 lets the agent ask questions. PLAN=1 stops at the plan.
if (process.env.REF) { const s = await studyReference(process.env.REF, process.env.REF, OUT, null), frames = []; for (const t of [0.05, 0.4, 0.9, 1.5, 2.5, s.seconds * 0.6, s.seconds - 0.3]) frames.push({ label: `${t}s`, jpg: await grabFrame(process.env.REF, t, { size: 512 }) }); guide = { ...(await writeStyleGuide(s, frames)), id: 'g', sourceName: 'reference', createdAt: '' }; console.log('GUIDE', guide.name, guide.styleId, guide.shotLength, `\n - ${guide.points.join('\n - ')}`); }
for (const instruction of process.argv.slice(2)) {
  const began = Date.now();
  const r = await runAgents({ instruction, timeline: t, history: hist, askFirst: !!process.env.ASK, planFirst: !!process.env.PLAN, onPlan: () => {}, host: { brand, brief: () => brief, learn: async (f) => { Object.assign(brief, f); console.log(' LEARNED', f); }, guide: () => guide, unstudied: () => [], study: async () => {}, frame: (_id, at, box) => grabFrame(file, at, { size: 1024, box }), track: (_id, range, at, box) => trackObject(file, range, at, box), assets: () => assets, matchSound: (v, r) => matchSound(path.join(M, 'footage.mp4'), path.join(M, 'recorder.wav'), OUT),
    describe: async (id) => { const a = assets.find((x) => x.id === id)!, d = await describeScenes(a, (f) => fs.promises.readFile(path.join(OUT, a.id, 'scenes', f))); a.described = true; for (const s of a.analysis!.scenes) Object.assign(s, d.get(s.index)); }, transcribe: async (id) => { assets.find((x) => x.id === id)!.transcript = await transcribe(path.join(M, 'footage.mp4'), OUT, undefined, {}); } } });
  console.log(`\n### ${instruction}  (${((Date.now() - began) / 1000).toFixed(0)}s, ${r.model})`);
  r.plan?.steps.forEach((s) => console.log(` [${s.agent}] ${s.status}: ${s.task.slice(0, 160)}\n     - ${s.ops.join('\n     - ')}`));
  if (r.plan?.scope) console.log(' SCOPE', r.plan.scope); if (r.plan?.direction) console.log(' DIRECTION:', r.plan.direction, '\n STORY:', r.plan.story, '\n HOOKS:', r.plan.hooks); r.plan?.table?.forEach((x) => console.log(`  ${x.start}-${x.end} | ${x.source} | ${x.visual} | ${x.text} | ${x.audio}`)); r.questions?.forEach((q) => console.log(` ? [${q.field}] ${q.text} (${q.options.join(' / ')})`)); r.directions?.forEach((d) => console.log(` * ${d.kind}: ${d.title} [${d.styleId}, ${d.seconds}s] ${d.idea}\n   hook: ${d.hook}\n   look: ${d.look}`));
  console.log(' REPLY:', r.reply); if (r.timeline) { t = r.timeline; console.log(' LENGTH:', layout(t).duration.toFixed(2)); }
  console.log(' TOKENS:', JSON.stringify(r.usage.reduce((o: any, u) => { const k = (o[u.model] ??= [0, 0, 0]); k[0] += u.input; k[1] += u.cached; k[2] += u.output; return o; }, {})));
  hist.push({ role: 'user', text: instruction }, { role: 'assistant', text: r.reply });
}

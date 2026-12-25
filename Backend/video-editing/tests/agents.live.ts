/** Runs the real agents against the analysed test footage. Uses the API key, so it is not part of `npm test`. */
import 'dotenv/config';
import fs from 'node:fs'; import path from 'node:path';
import { describeScenes, runAgents } from '@ave/agents';
import { type Asset, DEFAULT_BRAND, applyOp, emptyTimeline, layout } from '@ave/shared';
import { ROOT, ingest, matchSound, probe, transcribe } from '@ave/video-engine';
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
const hist: any[] = [];
for (const instruction of process.argv.slice(2)) {
  const began = Date.now();
  const r = await runAgents({ instruction, timeline: t, history: hist, onPlan: () => {}, host: { brand, assets: () => assets, matchSound: (v, r) => matchSound(path.join(M, 'footage.mp4'), path.join(M, 'recorder.wav'), OUT),
    describe: async (id) => { const a = assets.find((x) => x.id === id)!, d = await describeScenes(a, (f) => fs.promises.readFile(path.join(OUT, a.id, 'scenes', f))); a.described = true; for (const s of a.analysis!.scenes) Object.assign(s, d.get(s.index)); }, transcribe: async (id) => { assets.find((x) => x.id === id)!.transcript = await transcribe(path.join(M, 'footage.mp4'), OUT, undefined, {}); } } });
  console.log(`\n### ${instruction}  (${((Date.now() - began) / 1000).toFixed(0)}s, ${r.model})`);
  r.plan?.steps.forEach((s) => console.log(` [${s.agent}] ${s.status}: ${s.task.slice(0, 160)}\n     - ${s.ops.join('\n     - ')}`));
  console.log(' REPLY:', r.reply); if (r.timeline) { t = r.timeline; console.log(' LENGTH:', layout(t).duration.toFixed(2)); }
  console.log(' TOKENS:', JSON.stringify(r.usage.reduce((o: any, u) => { const k = (o[u.model] ??= [0, 0, 0]); k[0] += u.input; k[1] += u.cached; k[2] += u.output; return o; }, {})));
  hist.push({ role: 'user', text: instruction }, { role: 'assistant', text: r.reply });
}

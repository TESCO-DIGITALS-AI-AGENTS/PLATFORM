import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { before, test } from 'node:test';
import { type Asset, type Timeline, DEFAULT_BRAND, applyOp, emptyTimeline, layout } from '@ave/shared';
import { ROOT, checkQuality, ffmpeg, ingest, probe, renderTimeline, transcribe } from '@ave/video-engine';
import { makeMedia } from './make-media';

const OUT = path.join(ROOT, 'tests/output', process.env.SET ?? 'all');
let M = ''; const assets: Asset[] = []; const files: Record<string, string> = {};
const load = async (id: string, file: string, role: Asset['role']) => {
  const f = path.isAbsolute(file) ? file : path.join(M, file), p = await probe(f), r = await ingest(f, path.join(OUT, id), p, role === 'music', () => {});
  files[id] = f;
  assets.push({ id, name: file, kind: p.kind, role, status: 'ready', duration: r.duration, width: p.width, height: p.height, fps: p.fps, hasAudio: p.hasAudio, codec: p.codec, size: p.size, url: '', proxyUrl: '', thumbUrl: '', analysis: r.analysis, transcript: null, described: false, tags: [], license: '', builtin: false, projectId: 'p', createdAt: '' });
  return assets.at(-1)!;
};
const ctx = () => ({ assets, brand: { ...DEFAULT_BRAND, name: 'REDVEIN', tagline: 'Bleed bold', logoAssetId: 'logo' } });
const run = (...ops: [string, any][]) => ops.reduce((x: Timeline, [n, i]) => applyOp(x, n, i, ctx()).timeline, emptyTimeline(640, 360, 30));
const render = async (name: string, t: Timeline, set: object = {}) => {
  const output = path.join(OUT, `${name}.mp4`), began = Date.now(), stages: string[] = []; let stage = '';
  const r = await renderTimeline({ timeline: t, settings: { width: t.width, height: t.height, fps: t.fps, quality: 'standard', container: 'mp4', maxDuration: null, label: '', ...set } as any, assets, original: (id) => files[id], workDir: path.join(OUT, `work-${name}`), output, onProgress: (_f, s) => { if (s !== stage) { stages.push(`${s} @${((Date.now() - began) / 1000).toFixed(0)}s`); stage = s; } } });
  if (process.env.STAGES) console.log('  ', stages.join(' | '));
  const q = await checkQuality(output, { ...r });
  console.log(`   ${name}: ${r.duration.toFixed(2)}s rendered in ${((Date.now() - began) / 1000).toFixed(1)}s`);
  assert.ok(q.passed, JSON.stringify(q.checks.filter((c) => c.status !== 'pass')));
  const mid = path.join(OUT, `${name}.jpg`); await ffmpeg(['-i', output, '-vf', `fps=${8 / r.duration},scale=320:-2,tile=4x2`, '-frames:v', '1', mid]);
  return { output, q };
};
before(async () => {
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true }); M = await makeMedia();
  await load('v', 'footage.mp4', 'footage'); await load('m', 'music.wav', 'music'); await load('logo', 'logo.png', 'logo'); await load('w', path.join(ROOT, 'library/whoosh.m4a'), 'sfx');
});

test('finds the real cuts and flags weak shots', () => {
  const s = assets[0].analysis!.scenes; console.log(s.map((x) => `${x.start}-${x.end} ${x.score} ${x.flags}`).join('\n   '));
  for (const c of [4, 7, 8.5, 13, 15]) assert.ok(s.some((x) => Math.abs(x.start - c) < 0.05), `cut at ${c}`);
  assert.equal(s.length, 6); assert.ok(s[2].flags.includes('black')); assert.ok(s[4].flags.includes('blurry')); assert.ok(!s[0].flags.length && !s[5].flags.length);
});
test('finds the tempo and beats', () => {
  const a = assets[1].analysis!; console.log(`   ${a.bpm} bpm, ${a.beats.length} beats`);
  assert.ok(Math.abs(a.bpm - 122) < 1.5);
  const p = 60 / 122, off = a.beats.map((b) => { const d = (b / p) % 1; return Math.min(d, 1 - d) * p; }); assert.ok(off.reduce((x, y) => x + y, 0) / off.length < 0.045, `mean error ${off.reduce((x, y) => x + y, 0) / off.length}`);
});
test('transcribes speech with word timing', async () => {
  const t = await transcribe(files.v, OUT, undefined, {}); const s = t.segments.map((x) => x.text).join(' ').toLowerCase(); console.log('  ', s);
  assert.match(s, /collection/); assert.match(s, /jacket/); assert.ok(t.segments[0].words.length > 2); assets[0].transcript = t;
});
test('reads MP4, MOV, AVI, MKV and WEBM', async () => { for (const e of ['mov', 'avi', 'mkv', 'webm']) { const p = await probe(path.join(M, `clip.${e}`)); assert.equal(p.kind, 'video'); assert.ok(Math.abs(p.duration - 4) < 0.2, e); assert.ok(p.hasAudio); } });
test('renders cuts, ramps, motion, every transition and grading, frame-exact', async () => {
  const types = ['crossfade', 'dip_black', 'dip_white', 'slide_left', 'slide_right', 'slide_up', 'wipe', 'zoom', 'circle', 'blur'];
  let t = run(...types.concat('x').map((_, i) => ['add_clip', { assetId: 'v', start: [0, 8.6, 15, 4.2][i % 4], end: [1.2, 9.8, 16.2, 5.4][i % 4] }] as [string, any]));
  types.forEach((type, i) => { t = applyOp(t, 'set_transition', { clips: [t.clips[i + 1].id], type, duration: 0.4 }, ctx()).timeline; });
  ['zoom_in', 'pan_left', 'punch_in', 'zoom_out'].forEach((type, i) => { t = applyOp(t, 'set_motion', { clips: [t.clips[i].id], type, amount: 0.5 }, ctx()).timeline; });
  t = applyOp(t, 'set_speed', { clips: [t.clips[0].id], speed: 0.4, ramp: 'dip' }, ctx()).timeline; t = applyOp(t, 'set_speed', { clips: [t.clips[3].id], speed: 0.5 }, ctx()).timeline;
  t = applyOp(t, 'set_grade', { clips: 'all', preset: 'teal_orange' }, ctx()).timeline;
  await render('transitions', t);
});
test('renders titles, logo, card, subtitles, music with ducking and effects', async () => {
  const t = run(['auto_edit', { styleId: 'cinematic', seconds: 8 }], ['add_audio', { assetId: 'm', kind: 'music' }], ['add_audio', { assetId: 'w', kind: 'sfx', start: 2 }],
    ['add_text', { text: 'New Collection', start: 0.5, duration: 2.5 }], ['add_overlay', { assetId: 'logo', start: 1, duration: 3, x: 0.9, y: 0.25, width: 0.1, animation: 'spin_in' }], ['add_brand_card', { position: 'end' }], ['set_subtitles', { enabled: true, style: 'karaoke' }]);
  await render('full', t);
});
test('removes a background', async () => { await render('background', run(['add_clip', { assetId: 'v', start: 9, end: 10 }], ['set_background', { clips: 'all', mode: 'color', color: '#1e6fd9' }])); });
test('photos, vertical blur framing, picture in picture, voice clean-up', async () => {
  const t = run(['set_format', { format: 'reel' }], ['add_clip', { assetId: 'v', start: 0, end: 2 }], ['add_clip', { assetId: 'logo', start: 0, end: 1.5 }], ['set_framing', { clips: 'all', fit: 'blur' }], ['set_clip_audio', { clips: 'all', denoise: true }], ['add_overlay', { assetId: 'v', start: 0.5, duration: 1.5, offset: 9, x: 0.7, y: 0.2, width: 0.4 }]);
  await render('vertical', t, { width: 360, height: 640 });
});
test('cancelling stops the render', async () => {
  const c = new AbortController(); setTimeout(() => c.abort(), 700);
  await assert.rejects(renderTimeline({ timeline: run(['add_clip', { assetId: 'v' }]), settings: { width: 1920, height: 1080, fps: 30, quality: 'max', container: 'mp4', maxDuration: null, label: '' }, assets, original: (id) => files[id], workDir: path.join(OUT, 'work-c'), output: path.join(OUT, 'c.mp4'), signal: c.signal, onProgress: () => {} }), /Cancelled/);
});
for (const container of ['mov', 'webm', 'hevc'] as const) test(`exports ${container}`, async () => {
  const output = path.join(OUT, `x-${container}.${container === 'hevc' ? 'mp4' : container}`), t = run(['add_clip', { assetId: 'v', start: 1.7, end: 3.2 }]);
  const r = await renderTimeline({ timeline: t, settings: { width: 640, height: 360, fps: 25, quality: 'standard', container, maxDuration: 1, label: '' }, assets, original: (id) => files[id], workDir: path.join(OUT, `work-${container}`), output, onProgress: () => {} });
  const q = await checkQuality(output, r); assert.ok(q.passed, JSON.stringify(q.checks)); assert.ok(Math.abs(layout(t).duration - 1.5) < 0.05);
});

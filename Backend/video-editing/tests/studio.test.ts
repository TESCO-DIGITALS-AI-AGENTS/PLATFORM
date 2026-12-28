/** Effects, tracking, approved shots, captions, hand-over files, layout review and reference study. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { EFFECTS, applyOp, cutListCsv, edl, editGuide, layout, placeCues, reviewLayout, srt, timelineTable, valueAt, zTimeline } from '@ave/shared';
import { ffmpeg, studyReference, trackObject } from '@ave/video-engine';
import { OUT, assets, compare, ctx, edit, files, load, proxy, render, start, stop } from './kit';
import { MEDIA } from './make-media';

const at = (id: string, op: string, input: any, t: any, protect?: Set<string>) => applyOp(t, op, input, { ...ctx(), protect });
before(async () => { await load('foot', 'footage.mp4'); await load('green', 'green.mp4'); await load('logo', 'logo.png', 'logo'); await load('music', 'music.wav', 'music'); });
after(stop);

test('older timelines open unchanged, with the new settings filled in', () => {
  const t: any = start(['add_clip', { assetId: 'foot', start: 0, end: 3 }]); delete t.effects; delete t.clips[0].locked; delete t.subtitles.maxWords;
  const p = zTimeline.parse(t); assert.deepEqual(p.effects, []); assert.equal(p.clips[0].locked, false); assert.equal(p.subtitles.maxWords, 7);
});

test('particle and light effects look the same in the preview and the export', async () => {
  let t = start(['add_clip', { assetId: 'foot', start: 0, end: 4 }], ['add_clip', { assetId: 'foot', start: 9, end: 13 }], ['add_clip', { assetId: 'foot', start: 15.2, end: 19.7 }]);
  const step = 0.9; EFFECTS.forEach((type, i) => { t = edit(t, ['add_effect', { type, start: +(i * step).toFixed(2), duration: step, amount: 0.7 }]); });
  t = edit(t, ['add_text', { text: 'On top', start: 0, duration: 11, animation: 'none' }]); assert.equal(t.effects.length, EFFECTS.length);
  const bare = edit(t, ['remove_items', { ids: t.effects.map((e) => e.id) }]), a = await render('fx', t), b = await render('fx-bare', bare), shots = EFFECTS.map((label, i) => ({ frame: Math.round((i * step + (label === 'flash' ? 0.1 : 0.45)) * 30), label }));
  for (const r of await compare('fx', t, shots, a.output)) assert.ok(r.ssim > 0.93 && r.diff < 5, `${r.label}: ${r.ssim}`);
  const { pixels } = await import('./kit'); for (const s of shots) { const x = await pixels(a.output, 320, 180, s.frame), y = await pixels(b.output, 320, 180, s.frame); let d = 0; for (let i = 0; i < x.length; i++) d += Math.abs(x[i] - y[i]); assert.ok(d / x.length > 0.15, `${s.label} is not visible: ${d / x.length}`); }
});

test('tracking finds the real path of a moving subject, and blur, text and camera follow it', async () => {
  const where = (s: number) => ({ x: (640 + 160 * Math.sin(s * 2)) / 1280, y: (350 + 40 * Math.cos(s * 3)) / 720 }), p0 = where(2), tr = await trackObject(proxy('green'), { start: 0.5, end: 5 }, 2, { ...p0, w: 0.4, h: 0.7 });
  const off = tr.points.map((q) => { const w = where(q.t); return Math.hypot((q.x - w.x) * 1280, (q.y - w.y) * 720); }); console.log(`   average error ${(off.reduce((a, b) => a + b, 0) / off.length).toFixed(1)} px, worst ${Math.max(...off).toFixed(1)} px of 1280, held ${tr.held}`);
  assert.ok(Math.max(...off) < 26 && tr.held > 0.95);
  let t = start(['add_clip', { assetId: 'green', start: 0.5, end: 5 }], ['set_motion', { clips: 'all', type: 'zoom_in', amount: 0.3 }], ['add_text', { text: 'Tag', start: 0.5, duration: 3, animation: 'none', size: 0.06 }]); const id = t.clips[0].id;
  t = edit(t, ['follow_track', { clipId: id, use: 'attach', itemId: t.texts[0].id, points: tr.points, offsetY: -0.1 }], ['follow_track', { clipId: id, use: 'blur', points: tr.points }]);
  const k = t.clips[0].keys; assert.ok(k.areaX!.length > 3 && k.areaX!.length < 190); assert.ok(Math.abs(valueAt(k.areaX, 1.5, 0) - where(2).x) < 0.02);
  const { output } = await render('follow', t); for (const r of await compare('follow', t, [10, 40, 70, 100, 125].map((frame) => ({ frame, label: `frame ${frame}` })), output)) assert.ok(r.ssim > 0.93, `${r.label}: ${r.ssim}`);
  const cam = edit(start(['add_clip', { assetId: 'green', start: 0.5, end: 5 }]), ['set_speed', { clips: 'all', speed: 1 }]); const c = edit(cam, ['follow_track', { clipId: cam.clips[0].id, use: 'camera', points: tr.points, zoom: 1.4 }]).clips[0];
  assert.ok(c.keys.x!.every((q) => Math.abs(q.v) <= 0.2001)); assert.ok(new Set(c.keys.x!.map((q) => q.v.toFixed(2))).size > 3);
  await assert.rejects(trackObject(proxy('foot'), { start: 0, end: 19 }, 1, { x: 0.5, y: 0.5, w: 0.1, h: 0.1 }));
});

test('approved shots and protected parts cannot be changed by anything', () => {
  let t = start(['add_clip', { assetId: 'foot', start: 0, end: 3 }], ['add_clip', { assetId: 'foot', start: 9, end: 12 }], ['add_clip', { assetId: 'foot', start: 15, end: 18 }], ['add_text', { text: 'Hi', start: 4, duration: 1 }]);
  const [a, b, c] = t.clips.map((x) => x.id); t = edit(t, ['approve_shots', { clips: [b], approved: true }]); const kept = JSON.stringify(t.clips[1]);
  for (const [n, i] of [['trim_clip', { clipId: b, end: 11 }], ['remove_clips', { clipIds: [b] }], ['set_grade', { clips: [b], brightness: 0.2 }], ['split_clip', { at: 4.5 }], ['remove_range', { from: 4, to: 5 }], ['set_keyframes', { id: b, property: 'x', keys: [{ t: 0, v: 0.1 }] }], ['auto_edit', { styleId: 'cinematic', seconds: 6 }], ['set_clip_audio', { clips: [b], volume: 0 }], ['remove_items', { ids: [b] }], ['set_transition', { clips: [b], type: 'blur' }]] as const) assert.throws(() => edit(t, [n, i]), /approved|locked/i, n);
  const all = edit(t, ['set_grade', { clips: 'all', brightness: 0.2 }], ['apply_style', { styleId: 'cinematic' }], ['fit_duration', { seconds: 7 }], ['trim_clip', { clipId: a, end: 2 }]);
  assert.equal(JSON.stringify(all.clips.find((x) => x.id === b)), kept); assert.ok(all.clips[0].grade.preset !== 'none');
  assert.equal(edit(t, ['set_sequence', { shots: [{ assetId: 'foot', start: 15, end: 16 }, { assetId: 'foot', start: 9, end: 12 }] }]).clips[1].id, b);
  const p = new Set([a, c, t.texts[0].id]); assert.throws(() => at('', 'update_text', { id: t.texts[0].id, text: 'No' }, t, p), /outside the part/); assert.throws(() => at('', 'set_speed', { clips: [c], speed: 2 }, t, p), /outside the part/);
  assert.ok(edit(edit(t, ['approve_shots', { clips: [b], approved: false }]), ['trim_clip', { clipId: b, end: 11 }]));
});

test('hesitation sounds are cut and caption length is kept', () => {
  const a = assets.find((x) => x.id === 'foot')!, words = ['So', 'um,', 'this', 'is', 'uh', 'the', 'new', 'jacket', 'made', 'by', 'hand', 'in', 'our', 'studio'].map((t, i) => ({ t, s: 1 + i * 0.2, e: 1.18 + i * 0.2 }));
  a.transcript = { language: 'en', segments: [{ start: 1, end: 3.8, text: words.map((w) => w.t).join(' '), words }] };
  let t = start(['add_clip', { assetId: 'foot', start: 0, end: 4 }], ['set_subtitles', { enabled: true, maxWords: 3 }]); assert.ok(t.subtitles.cues.every((c) => c.words.length <= 3)); t = edit(t, ['set_subtitles', { maxWords: 5 }]); assert.ok(Math.max(...t.subtitles.cues.map((c) => c.words.length)) > 3); assert.equal(t.subtitles.cues.flatMap((c) => c.words).length, 14);
  const was = layout(t).duration, u = edit(t, ['remove_unwanted', { weak: false, repeats: false, fillers: true }]); assert.ok(was - layout(u).duration > 0.3); assert.ok(!/\b(um|uh)\b/i.test(placeCues(u).map((c) => c.text).join(' ')));
  assert.match(srt(u), /^1\r\n00:00:0\d,\d{3} --> /); a.transcript = null;
});

test('hand-over files describe the real edit', () => {
  const t = start(['add_clip', { assetId: 'foot', start: 0, end: 3 }], ['add_clip', { assetId: 'foot', start: 9, end: 12 }], ['add_brand_card', { position: 'end', duration: 2 }], ['add_audio', { assetId: 'music', kind: 'music' }], ['add_text', { text: 'Made by hand', start: 0.5, duration: 2 }], ['add_effect', { type: 'dust', start: 0, duration: 3 }]), u = edit(t, ['set_transition', { clips: [t.clips[1].id], type: 'crossfade', duration: 0.5 }]);
  const rows = timelineTable(u, assets); assert.equal(rows.length, 3); assert.match(rows[0].text, /Made by hand/); assert.match(rows[0].visual, /dust/); assert.match(rows[0].audio, /music/); assert.match(rows[1].visual, /crossfade in/); assert.ok(Math.abs(rows[2].end - layout(u).duration) < 0.01);
  const e = edl(u, assets, 'Test'); assert.match(e, /^002 {2}AX {7}V {5}D {4}015 00:00:09:00 /m); assert.match(e, /FROM CLIP NAME: footage.mp4/); assert.match(cutListCsv(u, assets), /"footage.mp4","00:00:09:00","00:00:12:00"/); assert.match(editGuide(u, assets, 'T'), /CapCut/);
});

test('the layout review notices what an editor would notice', () => {
  const base = [['set_format', { width: 720, height: 1280 }], ['add_clip', { assetId: 'foot', start: 0, end: 3 }], ['add_clip', { assetId: 'foot', start: 9, end: 12 }]] as [string, any][], kinds = (t: any) => reviewLayout(t, assets, 'logo').map((f) => f.kind);
  assert.deepEqual(kinds(start(...base, ['add_text', { text: 'New jacket', start: 0.5, duration: 2, y: 0.4, size: 0.08 }], ['add_overlay', { assetId: 'logo', start: 3, duration: 2, width: 0.3, x: 0.5, y: 0.5 }])), []);
  assert.deepEqual(kinds(start(...base, ['add_text', { text: 'Buy now', start: 0.5, duration: 2, y: 0.95 }])), ['edge']);
  assert.ok(kinds(start(...base, ['add_text', { text: 'One line here', start: 0.5, duration: 2, y: 0.4 }], ['add_text', { text: 'Another here', start: 0.5, duration: 2, y: 0.41 }])).includes('overlap'));
  assert.ok(kinds(start(...base, ['add_overlay', { assetId: 'logo', start: 3, duration: 2, width: 0.3, height: 0.05 }])).includes('logo'));
  assert.throws(() => { assets.push({ ...assets[0], id: 'ref', role: 'reference' }); try { start(['add_clip', { assetId: 'ref' }]); } finally { assets.pop(); } }, /reference/);
});

test('a reference is measured: cuts, dissolves, fades, zooms, colour and beat', async () => {
  const f = path.join(MEDIA, 'reference.mp4'); fs.mkdirSync(OUT, { recursive: true });
  // Cuts at 2, 3.5 and 4.9 s, a dissolve around 7 s, a fade through black around 10 s, everything warm; the first shot zooms in.
  if (!fs.existsSync(f)) await ffmpeg(['-i', files.foot, '-i', files.music, '-filter_complex', `[0:v]split=6[a][b][c][d][e][g];[a]trim=0:2,setpts=PTS-STARTPTS[a1];[b]trim=4.5:6,setpts=PTS-STARTPTS[b1];[c]trim=9:10.4,setpts=PTS-STARTPTS[c1];[d]trim=15.5:18.1,setpts=PTS-STARTPTS[d1];[a1][b1][c1][d1]concat=n=4,fps=30[h];[e]trim=1:4,setpts=PTS-STARTPTS,fps=30[e1];[g]trim=9:12,setpts=PTS-STARTPTS,fps=30[g1];[h][e1]xfade=transition=fade:duration=1:offset=6.5[x];[x][g1]xfade=transition=fadeblack:duration=1:offset=8.5,colorbalance=rm=.3:bm=-.3:rh=.2:bh=-.2,format=yuv420p[v]`, '-map', '[v]', '-map', '1:a', '-t', '11.5', '-c:v', 'libx264', '-crf', '16', '-c:a', 'aac', f]);
  const a = await load('refvid', f, 'music'); const s = await studyReference(f, proxy('refvid'), OUT, { bpm: a.analysis!.bpm, beats: a.analysis!.beats, speech: [], loudness: -14 });
  console.log(`   ${JSON.stringify(s.shots.map((x) => [x.start, x.into, x.zoom]))} ${JSON.stringify(s.colour)} ${JSON.stringify(s.music)}`);
  for (const c of [2, 3.5, 4.9]) assert.ok(s.shots.some((x) => Math.abs(x.start - c) < 0.1 && x.into === 'cut'), `cut at ${c}`);
  assert.ok(s.shots.some((x) => x.into === 'dissolve' && Math.abs(x.start - 7) < 0.6)); assert.ok(s.shots.some((x) => x.into === 'fade' && Math.abs(x.start - 9) < 0.7)); assert.ok(s.shots[0].zoom > 0.02); assert.ok(s.colour.warmth > 0.02); assert.ok(s.music && s.music.bpm > 100);
});

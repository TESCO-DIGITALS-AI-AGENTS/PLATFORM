import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Asset, type Timeline, DEFAULT_BRAND, OPS, STYLES, TEMPLATES, applyOp, emptyTimeline, layout, placeCues, reviewLayout, reshape, placedBeats, resolveGrade, applyGrade, clipTimeToSource, sourceToClipTime, zTimeline } from '@ave/shared';
import { z } from 'zod';

const scene = (index: number, start: number, end: number, score: number, flags: any[] = []) => ({ index, start, end, thumb: '', motion: 0.4, sharpness: 0.6, brightness: 0.5, loudness: 0.4, score, flags, highlight: score > 0.8, focusX: 0.4, focusY: 0.5 });
const mk = (p: Partial<Asset>): Asset => ({ id: 'v', name: 'v.mp4', kind: 'video', role: 'footage', status: 'ready', duration: 40, width: 1920, height: 1080, fps: 30, hasAudio: true, codec: 'h264', size: 1, url: '', proxyUrl: '', thumbUrl: '', analysis: null, transcript: null, described: false, tags: [], license: '', builtin: false, projectId: 'p', createdAt: '', ...p });
const an = (scenes: any[], beats: number[] = []) => ({ scenes, samples: [], peaks: [], loudness: null, silences: [], beats, bpm: 120, sprite: null });
const video = mk({ analysis: an([scene(0, 0, 8, 0.4), scene(1, 8, 10, 0.1, ['black']), scene(2, 10, 20, 0.9), scene(3, 20, 32, 0.6), scene(4, 32, 40, 0.5)]), transcript: { language: 'en', segments: [{ start: 11, end: 14, text: 'hello big world', words: [{ t: 'hello', s: 11, e: 12 }, { t: 'big', s: 12, e: 13 }, { t: 'world', s: 13, e: 14 }] }] } });
const music = mk({ id: 'm', name: 'song', kind: 'audio', role: 'music', duration: 60, analysis: an([], Array.from({ length: 120 }, (_, i) => i * 0.5)) });
const ctx = { assets: [video, music], brand: { ...DEFAULT_BRAND, name: 'REDVEIN', tagline: 'Bleed bold' } };
const run = (t: Timeline, ...ops: [string, any][]) => ops.reduce((x, [n, i]) => applyOp(x, n, i, ctx).timeline, t);
const near = (a: number, b: number, eps = 0.04) => assert.ok(Math.abs(a - b) <= eps, `${a} is not close to ${b}`);

test('remove first five seconds shifts text and keeps the rest', () => {
  let t = run(emptyTimeline(), ['add_clip', { assetId: 'v', start: 0, end: 20 }], ['add_text', { text: 'Hi', start: 8, duration: 2 }], ['remove_range', { from: 0, to: 5 }]);
  near(layout(t).duration, 15); near(t.clips[0].start, 5); near(t.texts[0].start, 3);
});
test('removing the middle splits the clip', () => {
  const t = run(emptyTimeline(), ['add_clip', { assetId: 'v', start: 0, end: 20 }], ['remove_range', { from: 5, to: 8 }]);
  assert.equal(t.clips.length, 2); near(t.clips[1].start, 8); near(layout(t).duration, 17);
});
test('patches only touch the fields given', () => {
  let t = run(emptyTimeline(), ['add_clip', { assetId: 'v', start: 0, end: 10 }], ['add_text', { text: 'A', start: 0, duration: 3, x: 0.2, y: 0.9, animation: 'word_pop' }]);
  t = run(t, ['update_text', { id: t.texts[0].id, color: '#ff0000' }]);
  assert.deepEqual([t.texts[0].x, t.texts[0].y, t.texts[0].animation, t.texts[0].color, t.texts[0].duration], [0.2, 0.9, 'word_pop', '#ff0000', 3]);
  t = run(t, ['add_audio', { assetId: 'm', kind: 'music', volume: 0.5 }]); t = run(t, ['update_audio', { id: t.audio[0].id, fadeOut: 3 }]);
  assert.deepEqual([t.audio[0].volume, t.audio[0].fadeOut, t.audio[0].loop], [0.5, 3, true]);
});
test('speed ramps map time both ways', () => {
  const t = run(emptyTimeline(), ['add_clip', { assetId: 'v', start: 4, end: 12 }]);
  for (const ramp of ['none', 'dip', 'ramp_up', 'ramp_down']) for (const speed of [0.4, 2.5]) {
    const c = run(t, ['set_speed', { clips: 'all', speed, ramp }]).clips[0];
    for (const s of [4.5, 7, 11.5]) near(clipTimeToSource(c, sourceToClipTime(c, s)), s, 1e-6);
  }
});
test('every style auto-edits to length and skips black footage', () => {
  for (const s of STYLES) {
    const t = run(emptyTimeline(), ['auto_edit', { styleId: s.id, seconds: 15 }]);
    assert.ok(Math.abs(layout(t).duration - 15) < 0.1, `${s.id} lasts ${layout(t).duration}: ${t.clips.map((c) => [c.start, c.end, c.speed, c.transition.duration].map((v) => v.toFixed(1)).join('/')).join(' ')}`);
    assert.ok(t.clips.every((c) => c.end <= 8.01 || c.start >= 9.99), s.id);
  }
});
test('beat sync lands every cut on a beat', () => {
  const t = run(emptyTimeline(), ['add_clip', { assetId: 'v', start: 0, end: 3.3 }], ['add_clip', { assetId: 'v', start: 10, end: 12.8 }], ['add_clip', { assetId: 'v', start: 20, end: 24 }], ['set_transition', { clips: 'all', type: 'crossfade', duration: 0.4 }], ['add_audio', { assetId: 'm', kind: 'music' }], ['sync_to_beats', {}]);
  const l = layout(t), beats = placedBeats(t.audio[0], music.analysis!.beats, 60, 60);
  for (const p of l.clips.slice(1)) { const cut = (p.from + p.overlap / 2) / t.fps; near(Math.min(...beats.map((b) => Math.abs(b - cut))), 0, 0.04); }
});
test('subtitles follow their clip', () => {
  let t = run(emptyTimeline(), ['add_clip', { assetId: 'v', start: 10, end: 20 }], ['set_subtitles', { enabled: true }]);
  near(placeCues(t)[0].start, 1);
  t = run(t, ['add_clip', { assetId: 'v', start: 0, end: 4, index: 0 }]); near(placeCues(t)[0].start, 5);
  t = run(t, ['set_speed', { clips: [t.clips[1].id], speed: 0.5 }]); near(placeCues(t)[0].start, 6);
});
test('brand card uses the brand kit and sits last', () => {
  const t = run(emptyTimeline(), ['add_clip', { assetId: 'v', start: 0, end: 5 }], ['add_brand_card', { position: 'end' }]);
  assert.equal(t.clips[1].card!.title, 'REDVEIN'); assert.equal(t.clips[1].card!.tagline, 'Bleed bold');
});
test('bad input is refused with a clear message', () => {
  const t = run(emptyTimeline(), ['add_clip', { assetId: 'v', start: 0, end: 5 }]);
  assert.throws(() => run(t, ['trim_clip', { clipId: 'nope', end: 2 }]), /No clip/);
  assert.throws(() => run(t, ['set_speed', { clips: 'all', speed: 99 }]), /Invalid set_speed/);
  assert.throws(() => run(t, ['add_audio', { assetId: 'zzz', kind: 'music' }]), /No media/);
});
test('all tools export as JSON schema and templates are valid', () => {
  for (const d of Object.values(OPS)) assert.equal((z.toJSONSchema(d.schema, { io: 'input' }) as any).type, 'object');
  for (const x of TEMPLATES) assert.ok(STYLES.some((s) => s.id === x.styleId));
  zTimeline.parse(emptyTimeline());
});
test('neutral grade leaves colour alone; noir removes it', () => {
  const g = emptyTimeline(); const c = run(g, ['add_clip', { assetId: 'v', start: 0, end: 2 }]).clips[0].grade;
  applyGrade(resolveGrade(c), [0.2, 0.5, 0.8]).forEach((v, i) => near(v, [0.2, 0.5, 0.8][i], 1e-6));
  const [r, gg, b] = applyGrade(resolveGrade({ ...c, preset: 'noir' }), [0.9, 0.2, 0.1]); near(r, gg, 1e-6); near(gg, b, 1e-6);
});

const said = (list: [string, number, number][]) => ({ language: 'en', segments: [{ start: list[0][1], end: list.at(-1)![2], text: list.map((w) => w[0]).join(' '), words: list.map(([t, s, e]) => ({ t, s, e })) }] });
test('removing weak footage keeps a sentence whole, and drops one spoken only over the weak part', () => {
  const go = (words: [string, number, number][], extra: [string, any][] = []) => { const a = mk({ analysis: an([scene(0, 0, 7, 0.5), scene(1, 7, 10, 0.1, ['black']), scene(2, 10, 20, 0.9)]), transcript: said(words), duration: 20 }); return [['add_clip', { assetId: 'v', start: 0, end: 20 }] as [string, any], ...extra, ['remove_unwanted', {}] as [string, any]].reduce((r, [n, i]) => applyOp(r.timeline, n, i, { ...ctx, assets: [a] }), { timeline: emptyTimeline(), message: '' } as any); };
  const r = go([['One.', 1, 2], ['This', 6, 6.4], ['is', 6.5, 7.4], ['it.', 7.6, 8.5], ['Next.', 12, 13]]);
  assert.equal(r.timeline.clips.length, 2); near(r.timeline.clips[0].end, 8.62); near(r.timeline.clips[1].start, 10); assert.match(r.message, /someone is speaking/);
  const shots = go([['This', 6, 6.4], ['is', 6.5, 7.4], ['a', 7.6, 8.5], ['reveal.', 9, 10.6]], [['split_clip', { at: 7 }], ['split_clip', { at: 10 }]]); assert.equal(shots.timeline.clips.length, 3, 'also when the footage is already split into shots');
  const over = go([['One.', 1, 2], ['Gone.', 7.5, 9], ['Next.', 12, 13]]); near(over.timeline.clips[0].end, 7); assert.doesNotMatch(over.message, /speaking/);
  near(go([['This', 6, 7.4], ['is.', 7.6, 8.5]], [['set_clip_audio', { clips: 'all', volume: 0 }]]).timeline.clips[0].end, 7);
});
test('captions: a line across a cut stays whole, scraps of a line do not flash by', () => {
  const a = mk({ transcript: said([['Every', 3.3, 3.6], ['jacket', 3.7, 4.2], ['is', 4.3, 4.6]]) }), c = { ...ctx, assets: [a] }, go = (...o: [string, any][]) => o.reduce((x, [n, i]) => applyOp(x, n, i, c).timeline, emptyTimeline());
  const whole = go(['add_clip', { assetId: 'v', start: 0, end: 4 }], ['add_clip', { assetId: 'v', start: 4, end: 8 }], ['set_subtitles', { enabled: true }]); assert.deepEqual(placeCues(whole).map((x) => x.text), ['Every jacket is']); near(placeCues(whole)[0].end, 4.6);
  assert.equal(placeCues(go(['add_clip', { assetId: 'v', start: 4.35, end: 8 }], ['set_subtitles', { enabled: true }])).length, 0);
  const apart = go(['add_clip', { assetId: 'v', start: 0, end: 4 }], ['add_clip', { assetId: 'v', start: 12, end: 14 }], ['set_subtitles', { enabled: true }]); assert.deepEqual(placeCues(apart).map((x) => x.text), ['Every jacket']);
  const typed = go(['add_clip', { assetId: 'v', start: 0, end: 8 }], ['add_cue', { start: 1, end: 1.2, text: 'Hey' }]); assert.equal(placeCues(typed).length, 1);
});
test('changing the shape moves titles and captions to where they fit, and keeps their order', () => {
  const base = run(emptyTimeline(1920, 1080), ['add_clip', { assetId: 'v', start: 10, end: 20 }], ['set_subtitles', { enabled: true }], ['add_text', { text: 'THE NEW COLLECTION', start: 0, duration: 3, y: 0.3, size: 0.11, font: 'Anton' }], ['add_text', { text: 'Made by hand', start: 0, duration: 3, y: 0.8, size: 0.08 }], ['add_text', { text: 'Only this week', start: 0, duration: 3, y: 0.92, size: 0.05 }], ['add_text', { text: 'Corner', start: 0, duration: 3, x: 0.88, y: 0.1, size: 0.05 }]);
  for (const f of ['reel', 'post', 'facebook']) { const t = run(base, ['set_format', { format: f }]); assert.deepEqual(reviewLayout(t).filter((x) => x.kind !== 'end'), [], f); assert.ok(t.texts[1].y < t.texts[2].y, f); }
  const same = structuredClone(base); reshape(same, 1280, 720); assert.deepEqual(same.texts, base.texts);
  assert.equal(run(base, ['set_format', { format: 'reel' }], ['set_format', { format: 'youtube' }]).subtitles.y, base.subtitles.y);
});

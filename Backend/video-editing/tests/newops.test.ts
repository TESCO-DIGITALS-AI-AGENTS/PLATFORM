/** The professional tools: every operation that has no picture of its own to compare. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Asset, type Timeline, OPS, TRANSITIONS, applyOp, clipDuration, emptyTimeline, layout, prepsFor, zTimeline } from '@ave/shared';

const scene = (index: number, start: number, end: number, o = {}) => ({ index, start, end, thumb: '', motion: 0.4, sharpness: 0.8, brightness: 0.5, loudness: 0.3, score: 0.7 - index * 0.02, flags: [] as any[], highlight: false, focusX: 0.5, focusY: 0.5, ...o });
const file = (id: string, o: object = {}): Asset => ({ id, name: id, kind: 'video', role: 'footage', status: 'ready', duration: 20, width: 1920, height: 1080, fps: 30, hasAudio: true, codec: '', size: 1, url: '', proxyUrl: '', thumbUrl: '', transcript: null, described: false, tags: [], license: '', builtin: false, projectId: 'p', createdAt: '', analysis: { scenes: [], samples: [], peaks: [], loudness: { integrated: -30, peak: -10, silent: false }, silences: [], beats: [], bpm: 0, speech: [], sprite: null }, ...o }) as Asset;
const sound = (id: string, name: string, role: string, tags: string[] = [], duration = 40) => file(id, { name, kind: 'audio', role, tags, duration, builtin: true, projectId: null, analysis: { ...file('x').analysis!, loudness: { integrated: -14, peak: -1, silent: false }, beats: Array.from({ length: 80 }, (_, i) => i / 2), bpm: 120 } });
const flat = 'ffff0000ffff0000', other = '00ff00ff00ff00ff';
const v = file('v', { analysis: { ...file('x').analysis!, speech: [[1, 4], [9, 12]], silences: [[5, 8.5]], scenes: [scene(0, 0, 5, { sig: [flat] }), scene(1, 5, 9, { flags: ['blurry'], sig: [other] }), scene(2, 9, 14, { unwanted: 'lens covered', sig: ['f0f0f0f0f0f0f0f0'] }), scene(3, 14, 20, { sig: [flat], score: 0.3 })] } });
const ctx = { assets: [v, file('w'), file('pic', { kind: 'image', role: 'image', duration: 0, hasAudio: false }), sound('m1', 'Rising Horizon', 'music', ['cinematic']), sound('m2', 'Clear Signal', 'music', ['corporate']), ...['Whoosh', 'Deep Whoosh', 'Glitch', 'Camera Shutter', 'Sub Drop', 'Riser', 'Cinematic Impact', 'Logo Shimmer'].map((n) => sound(n, n, 'sfx', [], 2))], brand: { name: 'R', tagline: 't', primary: '#ffffff', accent: '#d4af37', background: '#0a0a0a', font: 'Montserrat', logoAssetId: null, cardStyle: 'minimal' } } as any;
const go = (t: Timeline, ...ops: [string, any][]) => ops.reduce((x, [o, i]) => { const y = applyOp(x, o, i, ctx).timeline; zTimeline.parse(y); return y; }, t);
const start = () => go(emptyTimeline(1280, 720, 30), ['add_clip', { assetId: 'v', start: 0, end: 10 }], ['add_clip', { assetId: 'w', start: 2, end: 8 }]);
const near = (a: number, b: number, d = 0.04) => assert.ok(Math.abs(a - b) <= d, `${a} should be ${b}`);

test('unnecessary footage is found and removed, the rest stays', () => {
  const t = go(emptyTimeline(1280, 720, 30), ['add_clip', { assetId: 'v' }], ['remove_unwanted', { weak: true, repeats: true }]);
  assert.equal(t.clips.length, 1); near(t.clips[0].start, 0); near(t.clips[0].end, 5, 0.1);
  const p = go(emptyTimeline(1280, 720, 30), ['add_clip', { assetId: 'v', start: 0, end: 12 }], ['remove_unwanted', { weak: false, repeats: false, pauses: true }]); assert.ok(layout(p).duration < 9.8 && layout(p).duration > 8, `${layout(p).duration}`);
  assert.match(applyOp(go(emptyTimeline(1280, 720, 30), ['add_clip', { assetId: 'w', start: 0, end: 4 }]), 'remove_unwanted', {}, ctx).message, /nothing to remove/);
});
test('copy, paste, duplicate and delete across tracks', () => {
  let t = go(start(), ['add_text', { text: 'Hi', start: 1, duration: 2 }], ['add_overlay', { assetId: 'pic', start: 1, duration: 2 }], ['add_audio', { assetId: 'm1', kind: 'music' }]);
  const len = layout(t).duration, ids = [t.clips[0].id, t.texts[0].id, t.overlays[0].id];
  let d = go(t, ['duplicate_items', { ids }]); assert.equal(d.clips.length, 3); assert.equal(d.texts.length, 2); assert.equal(d.overlays.length, 2); assert.equal(new Set([...d.clips, ...d.texts, ...d.overlays].map((x) => x.id)).size, 7, 'copies get their own ids');
  t = go(t, ['paste_items', { at: 5, clips: [t.clips[1]], texts: t.texts, overlays: t.overlays, audio: [] }]); near(layout(t).duration, len + 6); assert.equal(t.texts.length, 2); assert.equal(t.overlays.length, 2);
  d = go(t, ['remove_items', { ids: [t.texts[0].id, t.audio[0].id, t.clips[0].id] }]); assert.equal(d.texts.length, 1); assert.equal(d.audio.length, 0);
});
test('clips and layers change places', () => {
  let t = start(); const id = t.clips[1].id; t = go(t, ['set_reverse', { items: [id], reverse: true }], ['clip_to_layer', { clipId: id }]); assert.equal(t.clips.length, 1); assert.equal(t.overlays.length, 1); assert.ok(t.overlays[0].reverse); near(t.overlays[0].duration, 6); near(t.overlays[0].start, 4);
  t = go(t, ['layer_to_clip', { id: t.overlays[0].id }]); assert.equal(t.clips.length, 2); assert.equal(t.overlays.length, 0); near(clipDuration(t.clips[1]), 6); assert.ok(t.clips[1].reverse);
});
test('locked items refuse changes', () => {
  let t = go(start(), ['add_text', { text: 'Hi', start: 1, duration: 2, locked: true }]); const id = t.texts[0].id;
  assert.throws(() => go(t, ['update_text', { id, text: 'No' }]), /lock/i); assert.throws(() => go(t, ['remove_items', { ids: [id] }]), /lock/i); t = go(t, ['update_text', { id, locked: false }], ['update_text', { id, text: 'Yes' }]); assert.equal(t.texts[0].text, 'Yes');
});
test('keyframes, reverse and custom speed survive a cut', () => {
  let t = go(emptyTimeline(1280, 720, 30), ['add_clip', { assetId: 'w', start: 0, end: 10 }]); const id = t.clips[0].id;
  t = go(t, ['set_keyframes', { id, property: 'scale', keys: [{ t: 0, v: 1, ease: 'linear' }, { t: 10, v: 2 }] }], ['set_reverse', { items: 'all', reverse: true }], ['split_clip', { at: 4 }]);
  assert.equal(t.clips.length, 2); near(t.clips[0].start, 6); near(t.clips[0].end, 10); near(t.clips[1].end, 6); near(t.clips[0].keys.scale!.at(-1)!.v, 1.4); near(t.clips[1].keys.scale![0].v, 1.4); near(t.clips[1].keys.scale!.at(-1)!.t, 6);
  let s = go(emptyTimeline(1280, 720, 30), ['add_clip', { assetId: 'w', start: 0, end: 10 }], ['set_speed', { clips: 'all', speed: 1, ramp: 'custom', curve: [[0, 0.5], [0.5, 2], [1, 0.5]] }]); const len = layout(s).duration; s = go(s, ['split_clip', { at: len / 2 }]); near(layout(s).duration, len, 0.15);
});
test('automatic music, effects and levels', () => {
  let t = go(start(), ['auto_music', { mood: 'corporate' }]); assert.equal(t.audio[0].assetId, 'm2'); assert.ok(t.audio[0].duck); t = go(t, ['auto_music', { mood: 'cinematic' }]); assert.equal(t.audio.filter((a) => a.kind === 'music').length, 1); assert.equal(t.audio[0].assetId, 'm1');
  t = go(t, ['set_transition', { clips: 'all', type: 'whip_left', duration: 0.4 }], ['add_brand_card', { position: 'end' }], ['add_sound_effects', { amount: 'heavy' }]); assert.ok(t.audio.filter((a) => a.kind === 'sfx').length >= 2);
  const before = t.clips[0].volume; t = go(t, ['balance_levels', {}]); assert.ok(t.clips[0].volume > before, 'quiet speech is raised'); assert.ok(t.audio.find((a) => a.kind === 'music')!.volume < 0.7);
});
test('every transition is accepted, and effects that need a prepared copy ask for one', () => {
  let t = start(); for (const type of TRANSITIONS) t = go(t, ['set_transition', { clips: 'all', type, duration: 0.5 }]);
  t = go(t, ['set_stabilize', { items: 'all', amount: 0.5 }], ['set_reverse', { items: [t.clips[1].id], reverse: true }], ['set_clip_audio', { clips: [t.clips[0].id], denoise: true }]); const p = prepsFor(t, ctx.assets); assert.deepEqual(p.map((x) => x.type).sort(), ['audio', 'audio', 'video', 'video']);
});
test('projects saved before the upgrade open unchanged', () => {
  const t = go(start(), ['add_text', { text: 'Hi', start: 1, duration: 2 }], ['add_overlay', { assetId: 'pic', start: 1, duration: 2 }], ['add_audio', { assetId: 'm1', kind: 'music' }]), old = JSON.parse(JSON.stringify(t));
  const only = (x: any, keep: string[]) => { for (const k of Object.keys(x)) if (!keep.includes(k)) delete x[k]; };
  for (const c of old.clips) only(c, ['id', 'kind', 'assetId', 'start', 'end', 'speed', 'ramp', 'volume', 'fadeIn', 'fadeOut', 'denoise', 'fit', 'focusX', 'focusY', 'motion', 'grade', 'transition', 'background', 'card', 'label']); for (const o of old.overlays) only(o, ['id', 'kind', 'assetId', 'start', 'duration', 'offset', 'x', 'y', 'width', 'opacity', 'animation', 'volume']);
  for (const x of old.texts) for (const k of ['track', 'rotation', 'opacity', 'outline', 'hidden', 'locked', 'keys']) delete x[k]; for (const x of old.audio) for (const k of ['enhance', 'keys', 'locked']) delete x[k];
  assert.deepEqual(zTimeline.parse(old), t); assert.equal(applyOp(old, 'split_clip', { at: 3 }, ctx).timeline.clips.length, 3);
});
test('operations only the interface uses are marked', () => assert.deepEqual(Object.entries(OPS).filter(([, d]) => (d as any).ui).map(([k]) => k).sort(), ['attach_recording', 'follow_track', 'paste_items']));

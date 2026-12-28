/** Every effect is exported and compared with the same frames of the live preview. */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { TRANSITIONS, layout } from '@ave/shared';
import { assets, compare, edit, load, render, start, stop } from './kit';

before(async () => { await load('v', 'footage.mp4'); await load('g', 'green.mp4'); await load('s', 'shaky.mp4'); await load('logo', 'logo.png', 'logo'); void assets; });
after(stop);
const check = (r: { label: string; ssim: number; diff: number }[], ssim = 0.93, diff = 5) => { const bad = r.filter((x) => x.ssim < ssim || x.diff > diff); assert.ok(!bad.length, `Preview and export differ: ${bad.map((x) => `${x.label} (${x.ssim.toFixed(3)}, ${x.diff.toFixed(1)})`).join(', ')}`); };
const shots = [[0.5, 1.7], [9, 10.2], [15.5, 16.7], [4.5, 5.7]];
const transitions = async (name: string, kinds: readonly string[]) => {
  let t = start(...['', ...kinds].map((_, i) => ['add_clip', { assetId: 'v', start: shots[i % 4][0], end: shots[i % 4][1] }] as [string, any]));
  kinds.forEach((type, i) => { t = edit(t, ['set_transition', { clips: [t.clips[i + 1].id], type, duration: 0.5 }]); });
  const { output } = await render(name, t), l = layout(t);
  check(await compare(name, t, kinds.flatMap((label, i) => [4, 10].map((f) => ({ frame: l.clips[i + 1].from + f, label: `${label} ${f + 1}/15` }))), output));
};
const all = TRANSITIONS.filter((x) => x !== 'cut');
test('transitions, first half', () => transitions('transitions-1', all.slice(0, 10)));
test('transitions, second half', () => transitions('transitions-2', all.slice(10)));

/** One clip per effect, one second each. */
const row = async (name: string, list: [string, Record<string, any>, ...[string, any][]][], limits?: [number, number]) => {
  let t = start(...list.map(([, c]) => ['add_clip', { assetId: 'v', start: 15.5, end: 16.5, ...c }] as [string, any]));
  list.forEach(([, , ...ops], i) => { const id = t.clips[i].id; t = edit(t, ...ops.map(([n, x]) => [n, n === 'set_keyframes' ? { id, ...x } : ['set_grade', 'set_speed', 'set_motion', 'set_background', 'set_framing'].includes(n) ? { clips: [id], ...x } : { items: [id], ...x }] as [string, any])); });
  const { output } = await render(name, t), l = layout(t); check(await compare(name, t, list.map(([label], i) => ({ frame: l.clips[i].from + Math.min(l.clips[i].frames - 3, 18), label })), output), ...(limits ?? []));
};
test('clip effects', () => row('clips', [
  ['rotate and scale', {}, ['set_transform', { rotation: 20, scale: 0.7, x: 0.1 }]], ['flip', {}, ['set_transform', { flipX: true }]], ['fade to 40%', {}, ['set_transform', { opacity: 0.4 }]],
  ['shake', {}, ['set_shake', { amount: 0.8 }]], ['blur all', {}, ['set_blur', { amount: 0.4 }]], ['blur inside', {}, ['set_blur', { amount: 0.6, where: 'inside', shape: 'ellipse', x: 0.4, y: 0.5, w: 0.4, h: 0.5, feather: 0.2 }]],
  ['blur outside', {}, ['set_blur', { amount: 0.5, where: 'outside', shape: 'rectangle', x: 0.5, y: 0.5, w: 0.4, h: 0.5, feather: 0.3 }]], ['ellipse mask', {}, ['set_mask', { shape: 'ellipse', x: 0.5, y: 0.5, w: 0.6, h: 0.8, feather: 0.1 }]], ['inverted mask', {}, ['set_mask', { shape: 'rectangle', invert: true, x: 0.3, y: 0.4, w: 0.3, h: 0.4, feather: 0.2 }]],
  ['keyframes', {}, ['set_keyframes', { property: 'scale', keys: [{ t: 0, v: 1 }, { t: 1, v: 2 }] }], ['set_keyframes', { property: 'rotation', keys: [{ t: 0, v: 0 }, { t: 1, v: 45 }] }], ['set_keyframes', { property: 'opacity', keys: [{ t: 0, v: 1 }, { t: 1, v: 0.5 }] }]],
  ['grade and vignette', {}, ['set_grade', { preset: 'teal_orange', vignette: 0.8, contrast: 0.2 }]], ['zoom and pan', {}, ['set_motion', { type: 'punch_in', amount: 0.6 }]],
]));
test('prepared footage: green screen, reverse, stabilise, cut-out, speed', () => row('prepared', [
  ['green to colour', { assetId: 'g', start: 1, end: 2 }, ['set_chroma_key', {}], ['set_background', { mode: 'color', color: '#c04020' }]], ['green to image', { assetId: 'g', start: 2, end: 3 }, ['set_chroma_key', {}], ['set_background', { mode: 'image', imageAssetId: 'logo' }]],
  ['reverse', { start: 9, end: 10 }, ['set_reverse', { reverse: true }]], ['stabilise', { assetId: 's', start: 1, end: 2 }, ['set_stabilize', { amount: 0.8 }]], ['cut-out on blur', { assetId: 'g', start: 3, end: 4 }, ['set_background', { mode: 'blur' }]],
  ['hero ramp', { start: 9, end: 11.5 }, ['set_speed', { speed: 0.4, ramp: 'hero' }]], ['contain', {}, ['set_framing', { fit: 'contain' }]], ['transparent picture', { assetId: 'logo', start: 0, end: 1 }, ['set_framing', { fit: 'blur' }]],
], [0.9, 6]));
test('layers', async () => {
  let t = start(['add_clip', { assetId: 'v', start: 15, end: 20 }], ['add_clip', { assetId: 'v', start: 9, end: 13 }]);
  const layers: [string, any, ...[string, any][]][] = [
    ['round picture', { assetId: 'v', offset: 9, x: 0.75, y: 0.3, width: 0.35 }, ['set_mask', { shape: 'ellipse', w: 1, h: 1, feather: 0.04 }]], ['cropped box', { assetId: 'v', offset: 4.5, x: 0.25, y: 0.6, width: 0.3, height: 0.6, rotation: -8 }], ['screen', { assetId: 'v', offset: 9, x: 0.5, y: 0.5, width: 1, blend: 'screen' }],
    ['multiply', { assetId: 'v', offset: 9, x: 0.5, y: 0.5, width: 0.8, blend: 'multiply' }], ['overlay', { assetId: 'v', offset: 9, x: 0.5, y: 0.5, width: 0.8, blend: 'overlay' }], ['add', { assetId: 'v', offset: 0.5, x: 0.5, y: 0.5, width: 0.8, blend: 'add', opacity: 0.6 }],
    ['green screen layer', { assetId: 'g', offset: 1, x: 0.5, y: 0.5, width: 1 }, ['set_chroma_key', {}]], ['faster reversed', { assetId: 'v', offset: 15, speed: 2, reverse: true, x: 0.3, y: 0.3, width: 0.4 }], ['logo', { assetId: 'logo', x: 0.8, y: 0.7, width: 0.2, animation: 'flip' }], ['blurred logo', { assetId: 'logo', x: 0.3, y: 0.5, width: 0.4 }, ['set_blur', { amount: 0.3 }]],
  ];
  layers.forEach(([, o, ...ops], i) => { t = edit(t, ['add_overlay', { start: i * 0.8, duration: 0.8, animation: 'none', ...o }]); const id = t.overlays.at(-1)!.id; t = edit(t, ...ops.map(([n, x]) => [n, { items: [id], ...x }] as [string, any])); });
  const { output } = await render('layers', t); check(await compare('layers', t, layers.map(([label], i) => ({ frame: Math.round(i * 24 + 9), label })), output), 0.92, 5);
});
test('titles, letterbox, subtitles order, fades', async () => {
  const words = ['bounce', 'glitch', 'neon', 'wave', 'zoom_out', 'typewriter'];
  let t = start(['add_clip', { assetId: 'v', start: 15, end: 20 }], ['set_finish', { letterbox: 0.1, fadeIn: 0.5, fadeOut: 0.5 }], ['add_overlay', { assetId: 'logo', start: 0, duration: 4.8, x: 0.5, y: 0.5, width: 0.2 }]);
  words.forEach((animation, i) => { t = edit(t, ['add_text', { text: `Title ${animation}`, start: i * 0.8, duration: 0.8, animation, rotation: i * 3, outline: i % 2 ? '#000000' : null, y: 0.4 }]); });
  const { output } = await render('titles', t); check(await compare('titles', t, words.map((label, i) => ({ frame: i * 24 + 8, label })), output), 0.95, 4);
});
test('footage shown whole in a tall frame keeps its background to the edges', async () => {
  const list: [string, Record<string, any>, ...[string, any][]][] = [
    ['green on colour', { assetId: 'g', start: 1, end: 2 }, ['set_framing', { fit: 'contain' }], ['set_chroma_key', {}], ['set_background', { mode: 'color', color: '#c04020' }]],
    ['green on colour, blurred sides', { assetId: 'g', start: 2, end: 3 }, ['set_framing', { fit: 'blur' }], ['set_chroma_key', {}], ['set_background', { mode: 'color', color: '#2060c0' }]],
    ['green on blur', { assetId: 'g', start: 1, end: 2 }, ['set_framing', { fit: 'contain' }], ['set_chroma_key', {}], ['set_background', { mode: 'blur' }]],
    ['cut-out on blur', { assetId: 'g', start: 3, end: 4 }, ['set_framing', { fit: 'contain' }], ['set_background', { mode: 'blur' }]],
    ['green on colour, larger', { assetId: 'g', start: 1, end: 2 }, ['set_framing', { fit: 'contain' }], ['set_chroma_key', {}], ['set_background', { mode: 'color', color: '#c04020' }], ['set_transform', { scale: 1.5 }]],
    ['sides blurred', { assetId: 'v', start: 15.5, end: 16.5 }, ['set_framing', { fit: 'blur' }]],
  ];
  let t = start(...list.map(([, c]) => ['add_clip', c] as [string, any])); t = edit(t, ['set_format', { format: 'reel' }]);
  list.forEach(([, , ...ops], i) => { const id = t.clips[i].id; t = edit(t, ...ops.map(([n, x]) => [n, ['set_background', 'set_framing'].includes(n) ? { clips: [id], ...x } : { items: [id], ...x }] as [string, any])); });
  const { output } = await render('tall', t), l = layout(t); check(await compare('tall', t, list.map(([label], i) => ({ frame: l.clips[i].from + 12, label })), output), 0.93, 5);
});

/** Sound, measured in the finished files, and every export setting. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { layout } from '@ave/shared';
import { ROOT, checkQuality, ffmpeg, matchSound, probe } from '@ave/video-engine';
import { OUT, assets, edit, files, load, render, start, stop } from './kit';

before(async () => { await load('v', 'footage.mp4'); await load('m', 'music.wav', 'music'); await load('n', 'noise.wav', 'voiceover'); await load('r', 'recorder.wav', 'voiceover'); await load('w', path.join(ROOT, 'library/whoosh.m4a'), 'sfx'); void assets; });
after(stop);
/** Level in dB between two moments. */
const level = async (file: string, a: number, b: number, extra = '') => { const log = await ffmpeg(['-i', file, '-af', `atrim=${a}:${b},${extra}volumedetect`, '-f', 'null', '-']); return Number(/mean_volume: (-?[\d.]+)/.exec(log)?.[1] ?? -91); };
const wav = { container: 'wav' };

test('music ducks under speech and comes back', async () => {
  const talk = assets[0].analysis!.speech!; console.log('   speech at', JSON.stringify(talk)); assert.ok(talk.length && talk[0][0] > 0.5 && talk[0][0] < 1.5);
  const t = start(['add_clip', { assetId: 'v', start: 0, end: 14 }], ['add_audio', { assetId: 'm', kind: 'music', volume: 0.6 }]);
  const quiet = edit(t, ['set_clip_audio', { clips: 'all', volume: 0.0001 }]);                       // speech is there but cannot be heard, so only the music is measured
  const a = await render('duck', quiet, wav), b = await render('duck-off', edit(quiet, ['update_audio', { id: quiet.audio[0].id, duck: false }]), wav), end = talk.at(-1)![1], drop = async (x: number, y: number) => (await level(b.output, x, y)) - (await level(a.output, x, y));
  const under = await drop(talk[1][0] + 0.3, talk[1][1] - 0.2), after = await drop(end + 0.8, 12.3); console.log(`   music is ${under.toFixed(1)} dB lower under speech and ${after.toFixed(1)} dB lower after it`); assert.ok(under > 9 && under < 13 && after < 0.5);
});
test('volume keyframes, fades and reversed sound', async () => {
  let t = start(['add_clip', { assetId: 'v', start: 15, end: 20 }], ['add_audio', { assetId: 'm', kind: 'music', volume: 1, fadeIn: 0, fadeOut: 0 }]);
  t = edit(t, ['set_keyframes', { id: t.audio[0].id, property: 'volume', keys: [{ t: 0, v: 1, ease: 'hold' }, { t: 2.5, v: 0.1 }, { t: 5, v: 0.1 }] }]);
  const { output } = await render('volume', t, wav), a = await level(output, 0.2, 2.3), b = await level(output, 2.7, 4.8); console.log(`   ${a} dB then ${b} dB`); assert.ok(a - b > 16 && a - b < 24);
  const speech = start(['add_clip', { assetId: 'v', start: 0, end: 6 }]), back = edit(speech, ['set_reverse', { items: 'all', reverse: true }]);
  const one = await render('forward', speech, wav), two = await render('backward', back, wav), flat = path.join(OUT, 'turned.wav'); await ffmpeg(['-i', two.output, '-af', 'areverse', flat]);
  const at = await matchSound(one.output, flat, OUT); console.log(`   reversed twice, it lines up within ${(at * 1000).toFixed(0)} ms`); assert.ok(Math.abs(at) < 0.03);
});
test('noise reduction and voice enhancement', async () => {
  const base = start(['add_clip', { assetId: 'v', start: 0, end: 8.8 }], ['set_clip_audio', { clips: 'all', volume: 0 }], ['add_audio', { assetId: 'n', kind: 'voiceover' }]), id = base.audio[0].id;
  const files = [await render('raw', base, wav), await render('denoise', edit(base, ['update_audio', { id, denoise: true }]), wav), await render('enhance', edit(base, ['update_audio', { id, enhance: true }]), wav)];
  const talk = assets[2].analysis!.speech!, gap = [talk.at(-1)![1] + 0.3, 8.7], m = []; for (const f of files) m.push([await level(f.output, talk[0][0], talk.at(-1)![1]), await level(f.output, gap[0], gap[1])]);
  console.log(`   speech and background: ${m.map(([a, b], i) => `${['raw', 'denoised', 'enhanced'][i]} ${a} / ${b} dB`).join(', ')}`);
  assert.ok(m[0][1] - m[1][1] > 6, 'noise is quieter'); assert.ok(m[2][0] - m[2][1] > m[0][0] - m[0][1] + 6, 'speech stands out more'); assert.ok(Math.abs(m[1][0] - m[0][0]) < 4, 'speech is kept');
});
test('lines up a separate recording', async () => {
  const at = await matchSound(files.v, files.r, OUT); console.log(`   found ${at}s, expected 1.37s`); assert.ok(Math.abs(at - 1.37) < 0.012);
  let t = start(['add_clip', { assetId: 'v', start: 2, end: 7 }]); t = edit(t, ['attach_recording', { clipId: t.clips[0].id, assetId: 'r', offset: at }]); assert.ok(Math.abs(t.audio[0].offset - 3.37) < 0.02 && t.clips[0].volume === 0);
  await assert.rejects(matchSound(files.v, files.m, OUT), /do not seem/);
});
test('sound effects land on the picture and levels are balanced', async () => {
  for (const a of assets) if (a.id === 'w') a.name = 'Whoosh';
  let t = start(['add_clip', { assetId: 'v', start: 0, end: 4 }], ['add_clip', { assetId: 'v', start: 15, end: 19 }], ['set_transition', { clips: 'all', type: 'whip_left', duration: 0.4 }], ['add_audio', { assetId: 'm', kind: 'music' }], ['add_sound_effects', {}], ['balance_levels', {}]);
  const fx = t.audio.find((a) => a.kind === 'sfx')!, cut = layout(t).clips[1].from / 30; assert.ok(fx && Math.abs(fx.start + 0.35 - cut) < 0.5, `${fx?.start} ${cut}`); t = edit(t, ['add_sound_effects', {}]); assert.equal(t.audio.filter((a) => a.kind === 'sfx').length, 1);
});
test('audio-only files', async () => {
  const t = start(['add_clip', { assetId: 'v', start: 0, end: 5 }], ['add_audio', { assetId: 'm', kind: 'music' }]);
  for (const [container, audioBitrate] of [['mp3', 192], ['wav', null], ['m4a', 256]] as const) { const { output, r } = await render(`sound-${container}`, t, { container, ...(audioBitrate ? { audioBitrate } : {}) }); const q = await checkQuality(output, r); assert.ok(q.passed, JSON.stringify(q)); if (container === 'mp3') { const k = (fs.statSync(output).size * 8) / 5 / 1000; console.log(`   mp3 at ${k.toFixed(0)} kbps`); assert.ok(Math.abs(k - 192) < 15); } }
  await assert.rejects(render('silent', edit(t, ['set_clip_audio', { clips: 'all', volume: 0 }], ['remove_audio', { id: t.audio[0].id }]), { container: 'mp3' }), /no sound/);
});
for (const [name, width, height, fps] of [['1080x1920 at 60', 1080, 1920, 60], ['1080x1080 at 24', 1080, 1080, 24], ['3840x2160 at 30', 3840, 2160, 30]] as const) test(`exports ${name}`, async () => {
  let t = start(['add_clip', { assetId: 'v', start: 9, end: 10 }], ['add_clip', { assetId: 'v', start: 15, end: 16.2 }], ['set_transition', { clips: 'all', type: 'whip_left', duration: 0.3 }], ['set_grade', { clips: 'all', preset: 'cinematic' }], ['add_text', { text: 'Sharp', start: 0.2, duration: 1.2 }]);
  t = { ...t, width, height, fps }; const { output, r } = await render(name.replace(/ /g, '-'), t, { quality: 'standard' }), q = await checkQuality(output, r), p = await probe(output, true); assert.ok(q.passed, JSON.stringify(q)); assert.deepEqual([p.width, p.height, Math.round(p.fps)], [width, height, fps]);
});
test('video bitrate is respected', async () => {
  const t = start(['add_clip', { assetId: 'v', start: 0, end: 6.5 }], ['add_clip', { assetId: 'v', start: 15, end: 20 }], ['set_shake', { items: 'all', amount: 0.8, speed: 3 }]), got: number[] = [];
  for (const videoBitrate of [1000, 4000]) { const { output, r } = await render(`rate-${videoBitrate}`, { ...t, width: 1280, height: 720 }, { videoBitrate, quality: 'standard' }); got.push((fs.statSync(output).size * 8) / r.duration / 1000 - 192); } console.log(`   asked for 1000 and 4000 kbps, got ${got.map((x) => x.toFixed(0)).join(' and ')}`); assert.ok(Math.abs(got[0] - 1000) < 250 && got[1] > 2200 && got[1] < 5000);
});

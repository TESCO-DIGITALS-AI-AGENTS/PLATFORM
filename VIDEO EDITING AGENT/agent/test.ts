/** Runs the real commands on small made-up footage, from an empty project to a checked file. Uses its own temporary folders. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { HOME, checkQuality, emptyTimeline, ffmpeg, makeClip, probe } from './engine';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 've-test-')), env = { ...process.env, VE_PROJECTS: path.join(tmp, 'projects'), VE_SKILLS: path.join(tmp, 'skills') };
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const run = (args: string[], input?: unknown) => { const r = spawnSync(process.execPath, [path.join(HOME, '../node_modules/tsx/dist/cli.mjs'), path.join(HOME, 'agent/cli.ts'), ...args], { encoding: 'utf8', env, input: input === undefined ? '' : JSON.stringify(input), windowsHide: true }); return { code: r.status, out: r.stdout + r.stderr }; };
const ve = (args: string[], input?: unknown) => { const r = run(args, input); assert.equal(r.code, 0, `ve ${args.join(' ')}\n${r.out}`); return r.out; };
const no = (args: string[], why: RegExp, input?: unknown) => { const r = run(args, input); assert.equal(r.code, 1, r.out); assert.match(r.out, why); };
const P = 'Self Test', dir = path.join(tmp, 'projects/self-test'), saved = () => JSON.parse(fs.readFileSync(path.join(dir, '04 Project Files/project.json'), 'utf8'));
const src = path.join(tmp, 'a clip.mp4'), pic = path.join(tmp, 'logo.png');

test('footage comes in as a locked copy and is analysed', async () => {
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=3', '-f', 'lavfi', '-i', 'mandelbrot=s=640x360:r=30', '-f', 'lavfi', '-i', 'color=black:s=640x360:r=30:d=1', '-f', 'lavfi', '-i', 'sine=330:d=7', '-filter_complex', '[1:v]trim=duration=3,setpts=PTS-STARTPTS[m];[0:v][m][2:v]concat=n=3,format=yuv420p[v]', '-map', '[v]', '-map', '3:a', '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', src]);
  await ffmpeg(['-f', 'lavfi', '-i', 'color=red:s=200x200', '-frames:v', '1', pic]);
  const before = fs.readFileSync(src); ve(['new', P, '--size', '360x640']); ve(['add', P, src, pic]);
  assert.deepEqual(fs.readFileSync(src), before); assert.deepEqual(Object.keys(saved().media), ['a-clip', 'logo']); assert.equal(saved().brand.logoAssetId, 'logo');
  assert.throws(() => fs.writeFileSync(path.join(dir, '01 Original Footage/a clip.mp4'), 'x')); assert.match(ve(['media', P]), /scene 2.*black/); ve(['look', P, 'a-clip']);
});
test('edits are all or nothing, can be named and undone', () => {
  ve(['edit', P, '-'], [{ op: 'set_sequence', input: { shots: [{ assetId: 'a-clip', start: 0.2, end: 1.8 }, { assetId: 'a-clip', start: 3.2, end: 5 }] } }, { op: 'set_transition', input: { clips: ['#2'], type: 'crossfade', duration: 0.3 } }, { op: 'add_text', input: { text: '#1 choice', start: 0.2, duration: 1 }, as: 'title' }, { op: 'update_text', input: { id: '$title', y: 0.3 } }]);
  const s = saved(); assert.equal(s.timeline.clips.length, 2); assert.equal(s.timeline.texts[0].text, '#1 choice'); assert.equal(s.timeline.texts[0].y, 0.3);
  no(['edit', P, '-'], /Step 2.*nothing was changed/, [{ op: 'remove_clips', input: { clipIds: ['#1'] } }, { op: 'set_speed', input: { clips: ['#9'], speed: 2 } }]); assert.deepEqual(saved(), s);
  ve(['edit', P, '-'], [{ op: 'remove_clips', input: { clipIds: ['#1'] } }]); assert.equal(saved().timeline.clips.length, 1); ve(['undo', P]); assert.deepEqual(saved().timeline, s.timeline);
});
test('nothing is finished without a preview, then a checked file is delivered', async () => {
  ve(['voice', P, 'This is a short test of the voice and its timing.', '--start', '0.3']); ve(['edit', P, '-'], [{ op: 'set_clip_audio', input: { clips: 'all', volume: 0 } }, { op: 'set_subtitles', input: { enabled: true } }]);
  ve(['motion', P, 'lower-third', '--start', '1.7', '--seconds', '1.2', '--props', '{"name":"Test"}']);
  no(['render', P], /not been previewed/); assert.match(ve(['preview', P]), /PASS {2}Speech in time/);
  const out = ve(['render', P, '--quality', 'standard']); assert.match(out, /FINISHED/); const final = path.join(dir, '06 Final Video'), [f] = fs.readdirSync(final), i = await probe(path.join(final, f));
  assert.deepEqual([i.width, i.height, i.fps, i.codec, i.hasAudio], [360, 640, 30, 'h264', true]); assert.ok(Math.abs(i.duration - 3.1) < 0.1, String(i.duration));
  ve(['render', P, '--quality', 'draft']); assert.equal(fs.readdirSync(final).length, 2, 'the second export must not replace the first'); ve(['verify', P]); ve(['handoff', P]);
});
test('a file that fails its checks stays out of the final folder', async () => {
  const f = path.join(dir, '01 Original Footage/logo.png'), n = fs.readdirSync(path.join(dir, '06 Final Video')).length; fs.chmodSync(f, 0o666); fs.appendFileSync(f, 'x');
  no(['verify', P], /logo.png has changed/); no(['render', P, '--quality', 'draft'], /NOT PASSED[\s\S]*FAIL {2}Original footage/); assert.equal(fs.readdirSync(path.join(dir, '06 Final Video')).length, n);
  const t = { ...emptyTimeline(640, 360, 30), clips: [makeClip({ kind: 'video', assetId: 'x', start: 0, end: 9 })] }, q = await checkQuality(src, { timeline: t, width: 1920, height: 1080, fps: 30, duration: 9, hasSound: true }), bad = q.checks.filter((c) => c.status !== 'pass').map((c) => c.name);
  assert.equal(q.passed, false); for (const c of ['Resolution', 'Duration', 'Missing frames', 'Black frames']) assert.ok(bad.includes(c), `${c} was not noticed: ${bad}`);
});
test('a learned style becomes a skill and is not replaced by accident', () => {
  const s = { name: 'Quick: "cuts"', points: ['Cut fast.', 'Use one font.', 'End on the logo.'], styleId: 'reels' }; ve(['save-style', '-', '--source', 'ref.mp4'], s);
  const text = fs.readFileSync(path.join(tmp, 'skills/style-quick-cuts/SKILL.md'), 'utf8'); assert.match(text, /^---\nname: style-quick-cuts\ndescription: ".*"\n---\n/); assert.match(text, /2\. Use one font\./);
  no(['save-style', '-'], /already a style/, s); no(['save-style', '-'], /at least three/, { name: 'x', points: [] });
});

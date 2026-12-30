/** A rented server shows FFmpeg all processors of its machine, so the online server limits the threads. */
import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path';
import { test } from 'node:test';
import { MediaError, OUT_OF_MEMORY, ROOT, encoderArgs, ffmpeg, ingest, limitThreads, probe } from '@ave/video-engine';

const OUT = path.join(ROOT, 'tests/output/threads');
test('without a limit the command stays as it was', () => { const a = ['-i', 'a.mp4', '-c:v', 'libx264', 'b.mp4']; assert.deepEqual(limitThreads(a, 0), a); });
test('a limit reaches every input, every encoder and the filters', () => {
  const g = ['-filter_threads', '2', '-filter_complex_threads', '2'];
  assert.deepEqual(limitThreads(['-ss', '1', '-i', 'a', '-i', 'b', '-map', '[x]', '-c:v', 'libx264', 'x.mp4', '-map', '[y]', '-c:v', 'libx264', 'y.mp4'], 2),
    [...g, '-ss', '1', '-threads', '2', '-i', 'a', '-threads', '2', '-i', 'b', '-map', '[x]', '-c:v', 'libx264', '-threads', '2', 'x.mp4', '-map', '[y]', '-c:v', 'libx264', '-threads', '2', 'y.mp4']);
  assert.deepEqual(limitThreads(['-i', 'a', '-frames:v', '1', 'x.jpg'], 2), [...g, '-threads', '2', '-i', 'a', '-frames:v', '1', '-threads', '2', 'x.jpg']);
  assert.deepEqual(limitThreads(['-i', 'a', '-vf', 'null'], 2, true), [...g, '-threads', '2', '-i', 'a', '-vf', 'null']);
  assert.ok(limitThreads(encoderArgs({ container: 'hevc', quality: 'draft' } as any), 2).includes('log-level=error:pools=2:frame-threads=1'));
});
test('a silent 720p H.264 video, as WhatsApp sends it, is prepared', async () => {
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true }); const f = path.join(OUT, 'whatsapp.mp4');
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=6', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', f]);
  const p = await probe(f), r = await ingest(f, path.join(OUT, 'asset'), p, false, () => {});
  assert.equal(p.hasAudio, false); assert.ok(Math.abs(r.duration - 6) < 0.15 && r.analysis.scenes.length > 0);
  for (const n of ['proxy.mp4', 'sprite.jpg', 'thumb.jpg']) assert.ok(fs.statSync(path.join(OUT, 'asset', n)).size > 0, n);
});
test('a step the system stopped for lack of memory says so', { skip: process.platform === 'win32' && 'Windows has no SIGKILL' }, async () => {
  const run = ffmpeg(['-re', '-f', 'lavfi', '-i', 'testsrc2=d=30', '-f', 'null', '-']); setTimeout(() => { for (const p of fs.readdirSync('/proc').filter((x) => /^\d+$/.test(x))) try { if (fs.readFileSync(`/proc/${p}/stat`, 'utf8').split(' ')[3] === String(process.pid)) process.kill(+p, 'SIGKILL'); } catch { /* gone */ } }, 1000);
  await assert.rejects(run, (e: MediaError) => e.message === OUT_OF_MEMORY && e.detail.includes('SIGKILL'));
});

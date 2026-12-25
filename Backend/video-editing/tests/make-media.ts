/** Builds test footage from the photographs that ship with Windows plus a spoken line from the built-in Windows voice. */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, ffmpeg } from '@ave/video-engine';
export const MEDIA = path.join(ROOT, 'storage/test-media');
const SAY = 'Welcome to the new collection. Every jacket is made by hand. This is the product reveal you have been waiting for.';
export async function makeMedia() {
  fs.mkdirSync(MEDIA, { recursive: true });
  const f = (n: string) => path.join(MEDIA, n), have = (n: string) => fs.existsSync(f(n));
  if (!have('speech.wav')) execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Speech; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.Rate=-1; $s.SetOutputToWaveFile('${f('speech.wav')}'); $s.Speak('${SAY}'); $s.Dispose()`]);
  const pics = fs.readdirSync('C:/Windows/Web', { recursive: true }).map(String).filter((x) => /\.(jpg|png)$/i.test(x)).map((x) => path.join('C:/Windows/Web', x)).filter((x) => fs.statSync(x).size > 150_000);
  if (pics.length < 5) throw new Error('Not enough wallpapers to build test footage');
  const p = Array.from({ length: 5 }, (_, i) => pics[Math.floor((i * pics.length) / 5)]);
  if (!have('footage.mp4')) {
    // Shots: 0-4 zoom, 4-7 pan, 7-8.5 black (weak), 8.5-13 zoom, 13-15 blurred (weak), 15-20 pan
    const z = (i: number, len: number, e: string) => `[${i}:v]scale=2880:1620:force_original_aspect_ratio=increase,crop=2880:1620,zoompan=${e}:d=${len * 30}:s=1280x720:fps=30,setsar=1`;
    await ffmpeg([...p.flatMap((x) => ['-i', x]), '-i', f('speech.wav'), '-filter_complex',
      `${z(0, 4, "z='1+on/500':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2'")}[a];${z(1, 3, "z=1.3:x='on*4':y=100")}[b];color=black:s=1280x720:r=30:d=1.5[c];${z(2, 4.5, "z='1.4-on/600':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2'")}[d];${z(3, 2, "z=1.2:x='on*2':y=50")},gblur=sigma=18[e];${z(4, 5, "z=1.4:x='600-on*3':y='on'")}[g];[a][b][c][d][e][g]concat=n=6,format=yuv420p[v];[5:a]adelay=1000:all=1,apad,atrim=0:20[s]`,
      '-map', '[v]', '-map', '[s]', '-c:v', 'libx264', '-crf', '16', '-preset', 'veryfast', '-c:a', 'aac', f('footage.mp4')]);
  }
  for (const [n, a] of [['clip.mov', ['-c:v', 'libx264', '-c:a', 'aac']], ['clip.avi', ['-c:v', 'mpeg4', '-q:v', '3', '-c:a', 'libmp3lame']], ['clip.mkv', ['-c:v', 'libx265', '-preset', 'ultrafast', '-c:a', 'aac']], ['clip.webm', ['-c:v', 'libvpx', '-b:v', '2M', '-cpu-used', '8', '-deadline', 'realtime', '-c:a', 'libopus']]] as const)
    if (!have(n)) await ffmpeg(['-ss', '2', '-t', '4', '-i', f('footage.mp4'), ...a, f(n)]);
  if (!have('logo.png')) await ffmpeg(['-f', 'lavfi', '-i', 'color=c=0xe5484d:s=400x400,format=rgba,geq=r=229:g=72:b=77:a=if(lte(hypot(X-200\\,Y-200)\\,190)\\,255\\,0)', '-frames:v', '1', f('logo.png')]);
  if (!have('noise.wav')) await ffmpeg(['-i', f('speech.wav'), '-filter_complex', 'anoisesrc=a=0.02:d=12:r=22050[n];[0:a]apad,atrim=0:9[s];[s][n]amix=2:normalize=0:duration=first', f('noise.wav')]);
  if (!have('music.wav')) await ffmpeg(['-i', path.join(ROOT, 'library/runway-122.m4a'), '-t', '30', f('music.wav')]);
  // A subject with a hard edge, thin lines and a soft edge moving in front of an unevenly lit green screen.
  if (!have('green.mp4')) await ffmpeg(['-i', p[3], '-i', p[4], '-i', f('speech.wav'), '-filter_complex', `color=c=0x00b140:s=1280x720:r=30:d=6,format=gbrp,geq=r=0:g='150+40*X/W':b='50+20*Y/H',noise=alls=5:allf=t[bg];[0:v]scale=520:520:force_original_aspect_ratio=increase,crop=520:520,format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='255*clip((250-hypot(X-260,Y-260))/3,0,1)'[s];[1:v]scale=700:60:force_original_aspect_ratio=increase,crop=700:60[l];[bg][l]overlay=x=290:y=620:format=gbrp[b1];[b1][s]overlay=x='380+160*sin(t*2)':y='90+40*cos(t*3)':format=gbrp:shortest=0,format=yuv420p,trim=0:6[v];[2:a]apad,atrim=0:6[a]`, '-map', '[v]', '-map', '[a]', '-r', '30', '-c:v', 'libx264', '-crf', '14', '-color_range', 'tv', '-c:a', 'aac', f('green.mp4')]);
  // Handheld shake: a slow pan with fast uneven tremor.
  if (!have('shaky.mp4')) await ffmpeg(['-loop', '1', '-t', '6', '-framerate', '30', '-i', p[4], '-vf', "scale=2200:1238:force_original_aspect_ratio=increase,crop=2200:1238,crop=1280:720:x='300+40*t+22*sin(t*17)+13*sin(t*29+1)':y='240+20*sin(t*21+2)+11*sin(t*33)',format=yuv420p", '-c:v', 'libx264', '-crf', '14', f('shaky.mp4')]);
  // The first shot of footage.mp4 filmed again a little closer, then something new.
  if (!have('repeat.mp4')) await ffmpeg(['-ss', '0.4', '-t', '3', '-i', f('footage.mp4'), '-t', '3', '-i', f('shaky.mp4'), '-filter_complex', '[0:v]crop=1240:698,scale=1280:720,eq=brightness=0.02,setsar=1,fps=30[a];[1:v]setsar=1,fps=30[b];[a][b]concat=n=2,format=yuv420p[v]', '-map', '[v]', '-c:v', 'libx264', '-crf', '16', f('repeat.mp4')]);
  // The same words as footage.mp4 from a separate, cleaner recorder that was started 1.37 seconds earlier.
  if (!have('recorder.wav')) await ffmpeg(['-i', f('footage.mp4'), '-filter_complex', '[0:a]highpass=f=120,volume=1.6,adelay=1370:all=1[a]', '-map', '[a]', f('recorder.wav')]);
  return MEDIA;
}
if (process.argv[1]?.includes('make-media')) await makeMedia();

import { Mic, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { clock } from '../lib/api';
import { upload, useApp } from '../lib/store';
import { Button } from '../lib/ui';

/** The browser records in its own format; saving as WAV keeps full quality and a correct length. */
async function toWav(b: Blob): Promise<Blob> {
  const ac = new AudioContext(), a = await ac.decodeAudioData(await b.arrayBuffer()); await ac.close(); const d = a.getChannelData(0), v = new DataView(new ArrayBuffer(44 + d.length * 2)), str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + d.length * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, a.sampleRate, true); v.setUint32(28, a.sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, d.length * 2, true);
  for (let i = 0; i < d.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, d[i])) * 32767, true); return new Blob([v], { type: 'audio/wav' });
}
export function Recorder({ projectId }: { projectId: string }) {
  const rec = useRef<MediaRecorder | null>(null), [since, setSince] = useState(0), [t, setT] = useState(0), toast = useApp((s) => s.toast);
  useEffect(() => { if (!since) return; const i = setInterval(() => setT((Date.now() - since) / 1000), 200); return () => clearInterval(i); }, [since]); useEffect(() => () => { rec.current?.stream.getTracks().forEach((x) => x.stop()); }, []);
  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }), r = new MediaRecorder(stream), parts: Blob[] = []; rec.current = r;
      r.ondataavailable = (e) => parts.push(e.data); r.onstop = async () => { stream.getTracks().forEach((x) => x.stop()); setSince(0); setT(0); try { const d = new Date(); upload([new File([await toWav(new Blob(parts, { type: r.mimeType }))], `Voiceover ${d.toTimeString().slice(0, 8).replace(/:/g, '.')}.wav`)], projectId, 'voiceover'); } catch { toast('The recording was empty. Try again.', 'bad'); } };
      r.start(); setSince(Date.now());
    } catch (e) { toast((e as Error).name === 'NotAllowedError' ? 'Microphone access is blocked. Allow it in the browser and try again.' : 'No microphone was found.', 'bad'); }
  };
  return since ? <Button kind="danger" size="sm" className="w-full" onClick={() => rec.current?.stop()}><Square className="size-3.5 fill-current" />Stop recording, {clock(t)}</Button> : <Button size="sm" className="w-full" onClick={start}><Mic className="size-4" />Record a voiceover</Button>;
}

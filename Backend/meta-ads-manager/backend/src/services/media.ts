import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { config } from '../config';
import { Media, type MediaDoc, type Uid } from '../db';
import { bad, missing } from '../lib/http';
import { type Meta, MetaError, pause } from '../meta/client';
import type { MediaRef } from '../meta/plan';

const dir = path.join(config.storage, 'media');
export const fileOf = (d: MediaDoc) => path.join(dir, path.basename(d.file!));
export const LIMIT = { image: 30 * 2 ** 20, video: 500 * 2 ** 20 };

/** Decides the type from the file's own bytes, never from its name. */
export function sniff(b: Buffer): { kind: 'image' | 'video'; mime: string; ext: string; width?: number; height?: number } | null {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10])) && b.length > 24) return { kind: 'image', mime: 'image/png', ext: 'png', width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2, size: { width?: number; height?: number } = {};
    while (i + 9 < b.length && b[i] === 0xff) {
      const k = b[i + 1]; if (k >= 0xc0 && k <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(k)) { size = { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) }; break; }
      i += 2 + b.readUInt16BE(i + 2);
    }
    return { kind: 'image', mime: 'image/jpeg', ext: 'jpg', ...size };
  }
  if (b.toString('latin1', 4, 8) === 'ftyp') { const qt = b.toString('latin1', 8, 12) === 'qt  '; return { kind: 'video', mime: qt ? 'video/quicktime' : 'video/mp4', ext: qt ? 'mov' : 'mp4' }; }
  return null;
}
export async function saveMedia(user: Uid, buf: Buffer, extra: { name: string; source: string; prompt?: string; svg?: string }) {
  const t = sniff(buf); if (!t) throw bad('Use a JPG or PNG image, or an MP4 or MOV video.');
  if (buf.length > LIMIT[t.kind]) throw bad(t.kind === 'image' ? 'Images can be up to 30 MB.' : 'Videos can be up to 500 MB.');
  await fs.mkdir(dir, { recursive: true });
  const file = `${randomUUID()}.${t.ext}`; await fs.writeFile(path.join(dir, file), buf);
  return Media.create({ user, kind: t.kind, mime: t.mime, file, width: t.width, height: t.height, bytes: buf.length, ...extra, name: extra.name.slice(0, 200) });
}
export async function mediaOf(user: Uid, id: string) { const d = await Media.findOne({ _id: id, user }); if (!d) throw missing('That image or video no longer exists.'); return d; }

/** Puts a file in the ad account once and remembers where it went. */
export async function uploadToMeta(m: Meta, d: MediaDoc): Promise<MediaRef> {
  const acct = m.account.id, had = (d.uploads as any)?.[acct] as MediaRef | undefined;
  if (had) return had;
  const buf = await fs.readFile(fileOf(d)); let ref: MediaRef;
  if (d.kind === 'image') {
    const r = await m.post(`${acct}/adimages`, { bytes: buf.toString('base64') }, { timeout: 180_000 });
    const hash = (Object.values(r.images ?? {})[0] as any)?.hash; if (!hash) throw new MetaError('invalid', 'Meta did not accept the image.');
    ref = { kind: 'image', hash };
  } else {
    const form = new FormData(); form.set('source', new Blob([new Uint8Array(buf)], { type: d.mime! }), d.file!);
    const { id } = await m.post(`${acct}/advideos`, { name: d.name }, { form, timeout: 900_000 });
    ref = { kind: 'video', videoId: id, thumbnail: await videoReady(m, id) };
  }
  await Media.updateOne({ _id: d._id }, { [`uploads.${acct}`]: ref });
  return ref;
}
async function videoReady(m: Meta, id: string) {
  for (let i = 0; i < 60; i++) {
    const v = await m.get(id, { fields: 'status,picture,thumbnails{uri,is_preferred}' }), s = v.status?.video_status;
    if (s === 'error') throw new MetaError('invalid', 'Meta could not process the video.');
    const t = v.thumbnails?.data?.find((x: any) => x.is_preferred)?.uri ?? v.thumbnails?.data?.[0]?.uri ?? v.picture;
    if (s === 'ready' && t) return t as string;
    await pause(5000);
  }
  throw new MetaError('network', 'Meta is still processing the video. Try again in a few minutes.');
}

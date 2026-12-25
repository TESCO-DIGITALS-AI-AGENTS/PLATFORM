import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { DeleteObjectsCommand, GetObjectCommand, HeadBucketCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { config } from '../config';

/** Files live on this computer. With STORAGE_DRIVER=s3, originals and exports are also kept in cloud storage and fetched back when needed. */
const s3 = config.s3 ? new S3Client({ region: config.s3.region, endpoint: config.s3.endpoint, forcePathStyle: !!config.s3.endpoint, credentials: config.s3.key ? { accessKeyId: config.s3.key, secretAccessKey: config.s3.secret } : undefined }) : null;
export const cloudEnabled = !!s3;
export const local = (key: string) => { const p = path.resolve(config.storage, key); if (!p.startsWith(path.resolve(config.storage) + path.sep)) throw new Error('Path outside storage'); return p; };
export async function cloudCheck(): Promise<string | null> { if (!s3) return null; try { await s3.send(new HeadBucketCommand({ Bucket: config.s3!.bucket })); return 'connected'; } catch (e) { return `error: ${(e as Error).name}`; } }

export async function backUp(key: string): Promise<boolean> {
  if (!s3) return false;
  await new Upload({ client: s3, params: { Bucket: config.s3!.bucket, Key: key, Body: fs.createReadStream(local(key)) }, partSize: 16 * 1024 ** 2, queueSize: 3 }).done(); return true;
}
/** Local path of a stored file, bringing it back from the cloud if this computer no longer has it. */
export async function ensureLocal(key: string): Promise<string> {
  const p = local(key); if (fs.existsSync(p)) return p;
  if (!s3) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
  await fsp.mkdir(path.dirname(p), { recursive: true }); const tmp = `${p}.part`;
  const r = await s3.send(new GetObjectCommand({ Bucket: config.s3!.bucket, Key: key })); await pipeline(r.Body as NodeJS.ReadableStream, fs.createWriteStream(tmp)); await fsp.rename(tmp, p); return p;
}
export async function removeTree(prefix: string) {
  if (!/^users\/[0-9a-f]{24}\/(assets|exports)\/[0-9a-f]{24}$/.test(prefix)) throw new Error(`Refusing to delete ${prefix}`);
  await fsp.rm(local(prefix), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  if (s3) { const l = await s3.send(new ListObjectsV2Command({ Bucket: config.s3!.bucket, Prefix: `${prefix}/` })); if (l.Contents?.length) await s3.send(new DeleteObjectsCommand({ Bucket: config.s3!.bucket, Delete: { Objects: l.Contents.map((o) => ({ Key: o.Key! })) } })); }
}
export async function folderSize(dir: string): Promise<number> { let n = 0; for (const f of await fsp.readdir(dir, { withFileTypes: true, recursive: true }).catch(() => [])) if (f.isFile()) n += (await fsp.stat(path.join(f.parentPath, f.name)).catch(() => ({ size: 0 }))).size; return n; }
export async function freeSpace() { const s = await fsp.statfs(config.storage); return s.bavail * s.bsize; }

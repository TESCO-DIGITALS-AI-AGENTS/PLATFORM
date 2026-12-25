import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { config } from '../config';

const key = Buffer.from(hkdfSync('sha256', config.secret, 'tesco-seo-manager', 'token-encryption', 32));
/** AES-256-GCM. The result is "iv.tag.data" in base64url. */
export function seal(text: string) {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv), data = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString('base64url')).join('.');
}
export function open(sealed: string) {
  const [iv, tag, data] = sealed.split('.').map((s) => Buffer.from(s, 'base64url'));
  const d = createDecipheriv('aes-256-gcm', key, iv); d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString('utf8');
}
export const token = () => randomBytes(32).toString('base64url');
export const sha = (s: string) => createHash('sha256').update(s).digest('hex');
export const hmac = (s: string, k: string) => createHmac('sha256', k).update(s).digest('hex');

const derive = promisify(scrypt) as (p: string, s: Buffer, n: number) => Promise<Buffer>;
export async function hashPassword(p: string) { const salt = randomBytes(16); return `${salt.toString('hex')}:${(await derive(p, salt, 64)).toString('hex')}`; }
export async function checkPassword(p: string, stored: string) {
  const [salt, hash] = stored.split(':').map((s) => Buffer.from(s, 'hex'));
  return timingSafeEqual(await derive(p, salt, 64), hash);
}

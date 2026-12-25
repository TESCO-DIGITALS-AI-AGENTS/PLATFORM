import path from 'node:path';
import dotenv from 'dotenv';
import { ROOT } from '@ave/video-engine';
dotenv.config({ path: process.env.ENV_FILE || path.join(ROOT, '.env'), quiet: true });
const e = process.env, publicUrl = (e.PUBLIC_URL || '').replace(/\/$/, ''), hosted = e.HOSTED === 'true' || publicUrl.startsWith('https:');
export const config = {
  root: ROOT, port: Number(e.PORT) || 4000, host: e.HOST || '127.0.0.1', mongo: e.MONGODB_URI || 'mongodb://127.0.0.1:27017/ai_video_editor',
  storage: e.STORAGE_DIR ? path.resolve(ROOT, e.STORAGE_DIR) : path.join(ROOT, 'storage'), library: path.join(ROOT, 'library'), web: path.join(ROOT, '../../Frontend/video-editing/dist'),
  /** The TESCO DIGITALS platform may show this app inside its own page. Nobody else may. */
  platform: e.PLATFORM_URL || '', secureCookies: e.SECURE_COOKIES === 'true' || publicUrl.startsWith('https:'),
  /** Hosted: the screens are on Vercel at PUBLIC_URL and this server is on Render. Then only the first person can create an account, unless ALLOW_SIGNUP is true. */
  hosted, site: publicUrl ? new URL(publicUrl).origin : '', allowSignup: e.ALLOW_SIGNUP ? e.ALLOW_SIGNUP === 'true' : !hosted,
  maxUpload: (Number(e.MAX_UPLOAD_GB) || 50) * 1024 ** 3,
  s3: e.STORAGE_DRIVER === 's3' && e.S3_BUCKET ? { bucket: e.S3_BUCKET, region: e.S3_REGION || 'auto', endpoint: e.S3_ENDPOINT || undefined, key: e.S3_ACCESS_KEY_ID || '', secret: e.S3_SECRET_ACCESS_KEY || '' } : null,
};

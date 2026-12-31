import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const testing = process.env.NODE_ENV === 'test';
if (!testing) dotenv.config({ path: path.join(root, '.env'), quiet: true });
const env = (k: string, d = '') => process.env[k]?.trim() || d;
const port = Number(env('PORT', '4503'));
/** Stand-in servers for the test suite. Ignored outside tests, so a stray variable can never redirect real sign-ins. */
const fake = (real: string, name: string) => (testing && env('GOOGLE_TEST_BASE') ? `${env('GOOGLE_TEST_BASE')}/${name}` : real);

export const config = {
  root, testing, port,
  host: env('HOST', '127.0.0.1'),
  publicUrl: env('PUBLIC_URL', `http://localhost:${port}`).replace(/\/$/, ''),
  // True when the screens are on Vercel and this server is on Render. PUBLIC_URL is then the address of the screens.
  hosted: env('HOSTED') === 'true' || env('PUBLIC_URL').startsWith('https:'), patience: Number(env('PATIENCE_MS')) || 20_000,
  platform: env('PLATFORM_URL'), cookie: 'tesco_seo_session',
  mongo: env('MONGODB_URI', 'mongodb://127.0.0.1:27017/tesco_seo'),
  secret: env('APP_SECRET'), allowSignup: env('ALLOW_SIGNUP') === 'true',
  web: path.join(root, '../../Frontend/seo-manager/dist'),
  claude: { key: env('ANTHROPIC_API_KEY'), model: env('CLAUDE_MODEL', 'claude-opus-5-6'), base: testing ? env('CLAUDE_TEST_BASE') : '' },
  google: {
    id: env('GOOGLE_CLIENT_ID'), secret: env('GOOGLE_CLIENT_SECRET'), key: env('GOOGLE_API_KEY'),
    token: fake('https://oauth2.googleapis.com', 'token'), search: fake('https://www.googleapis.com/webmasters/v3', 'search'), admin: fake('https://analyticsadmin.googleapis.com/v1beta', 'admin'), data: fake('https://analyticsdata.googleapis.com/v1beta', 'data'),
    speed: fake('https://pagespeedonline.googleapis.com/pagespeedonline/v5/runPagespeed', 'speed'), places: fake('https://places.googleapis.com/v1', 'places'),
  },
  mail: { host: env('SMTP_HOST'), port: Number(env('SMTP_PORT', '587')), user: env('SMTP_USER'), pass: env('SMTP_PASS'), from: env('MAIL_FROM') || env('SMTP_USER') },
  dfs: { login: env('DATAFORSEO_LOGIN'), password: env('DATAFORSEO_PASSWORD'), base: fake('https://api.dataforseo.com/v3', 'dfs') },
};
if (config.secret.length < 32) { console.error('APP_SECRET is missing from .env. Run "npm run setup" once, then start again.'); process.exit(1); }

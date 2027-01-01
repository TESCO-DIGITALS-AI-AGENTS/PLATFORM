import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const testing = process.env.NODE_ENV === 'test';
if (!testing) dotenv.config({ path: path.join(root, '.env'), quiet: true });
const env = (k: string, d = '') => process.env[k]?.trim() || d;
const port = Number(env('PORT', '4100'));

export const config = {
  root, testing, port,
  host: env('HOST', '127.0.0.1'),
  publicUrl: env('PUBLIC_URL', `http://localhost:${port}`).replace(/\/$/, ''),
  // True when the screens are on Vercel and this server is on Render. PUBLIC_URL is then the address of the screens.
  hosted: env('HOSTED') === 'true' || env('PUBLIC_URL').startsWith('https:'), patience: Number(env('PATIENCE_MS')) || 20_000,
  // The TESCO DIGITALS platform may show this app inside its own page. Nobody else may.
  platform: env('PLATFORM_URL'), cookie: env('SESSION_COOKIE', 'adpilot_session'),
  mongo: env('MONGODB_URI', 'mongodb://127.0.0.1:27017/ai_meta_ads'),
  secret: env('APP_SECRET'),
  allowSignup: env('ALLOW_SIGNUP') === 'true',
  storage: env('STORAGE_DIR', path.join(root, 'storage')),
  web: path.join(root, '../../Frontend/meta-ads-manager/dist'),
  meta: {
    appId: env('META_APP_ID'), appSecret: env('META_APP_SECRET'), configId: env('META_LOGIN_CONFIG_ID'), extraScopes: env('META_EXTRA_SCOPES').split(/[\s,]+/).filter(Boolean),
    version: env('META_API_VERSION', 'v27.0'),
    // The stand-in servers used by the test suite. Ignored outside tests, so a stray variable can never redirect real tokens.
    graph: testing ? env('META_GRAPH_BASE', 'https://graph.facebook.com') : 'https://graph.facebook.com',
  },
  claude: { key: env('ANTHROPIC_API_KEY'), model: env('CLAUDE_MODEL', 'claude-opus-5-6'), base: testing ? env('CLAUDE_TEST_BASE') : '' },
  linkedin: {
    clientId: env('LINKEDIN_CLIENT_ID'), clientSecret: env('LINKEDIN_CLIENT_SECRET'), version: env('LINKEDIN_API_VERSION', '202611'),
    // The five reviewers of the Multi-Model Content Reviewer, in order: clarity, audience, authenticity, facts and risk, engagement.
    reviewers: env('LINKEDIN_REVIEW_MODELS', 'claude-opus-5-6,claude-sonnet-5-6,claude-haiku-5-5,claude-opus-5-5,claude-sonnet-5-5').split(',').map((s) => s.trim()).filter(Boolean),
    login: testing ? env('LINKEDIN_TEST_BASE', 'https://www.linkedin.com') : 'https://www.linkedin.com', api: testing ? env('LINKEDIN_TEST_BASE', 'https://api.linkedin.com') : 'https://api.linkedin.com',
  },
  // Instagram has an app ID and secret of its own, apart from the Meta app's.
  instagram: {
    appId: env('INSTAGRAM_APP_ID'), appSecret: env('INSTAGRAM_APP_SECRET'), version: env('META_API_VERSION', 'v27.0'),
    login: 'https://www.instagram.com', token: testing ? env('INSTAGRAM_TEST_BASE', 'https://api.instagram.com') : 'https://api.instagram.com', graph: testing ? env('INSTAGRAM_TEST_BASE', 'https://graph.instagram.com') : 'https://graph.instagram.com',
  },
  openai: { key: env('OPENAI_API_KEY'), model: env('OPENAI_IMAGE_MODEL', 'gpt-image-2.5-flare') },
};
if (config.secret.length < 32) { console.error('APP_SECRET is missing from .env. Run "npm run setup" once, then start again.'); process.exit(1); }

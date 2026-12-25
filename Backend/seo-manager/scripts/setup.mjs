// Creates .env from the template with a fresh encryption secret, and reuses the Claude key of the Meta Ads agent when this one is empty.
// Never overwrites a value that is already set and never prints one.
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
const file = new URL('../.env', import.meta.url), template = new URL('../.env.example', import.meta.url), other = new URL('../../meta-ads-manager/.env', import.meta.url);
let text = fs.readFileSync(fs.existsSync(file) ? file : template, 'utf8');
const get = (t, k) => new RegExp(`^${k}=[ \\t]*(\\S.*)$`, 'm').exec(t)?.[1]?.trim() ?? '', set = (k, v) => { text = text.replace(new RegExp(`^${k}=.*$`, 'm'), () => `${k}=${v}`); };
if (!get(text, 'APP_SECRET')) set('APP_SECRET', randomBytes(32).toString('hex'));
if (!get(text, 'ANTHROPIC_API_KEY') && fs.existsSync(other)) { const k = get(fs.readFileSync(other, 'utf8'), 'ANTHROPIC_API_KEY'); if (k) { set('ANTHROPIC_API_KEY', k); console.log('Using the Claude key of the Meta Ads Manager Agent.'); } }
fs.writeFileSync(file, text);
const empty = ['ANTHROPIC_API_KEY', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_API_KEY'].filter((k) => !get(text, k));
console.log(empty.length ? `.env is ready. Still empty: ${empty.join(', ')}` : '.env is ready.');

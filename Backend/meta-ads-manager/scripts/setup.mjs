// Creates .env from the template with a fresh encryption secret. Never overwrites values that are already set.
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
const file = new URL('../.env', import.meta.url), template = new URL('../.env.example', import.meta.url);
let text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : fs.readFileSync(template, 'utf8');
if (/^APP_SECRET=\s*$/m.test(text)) text = text.replace(/^APP_SECRET=.*$/m, `APP_SECRET=${randomBytes(32).toString('hex')}`);
fs.writeFileSync(file, text);
const missing = ['META_APP_ID', 'META_APP_SECRET', 'ANTHROPIC_API_KEY'].filter((k) => !new RegExp(`^${k}=\\S+`, 'm').test(text));
console.log(missing.length ? `.env is ready. Still to fill in: ${missing.join(', ')}` : '.env is ready.');

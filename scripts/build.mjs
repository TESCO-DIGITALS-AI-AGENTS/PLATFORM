// Builds the dashboard and the three agents' screens, all at once.
import { spawn } from 'node:child_process';
const screens = ['dashboard', 'video-editing', 'meta-ads-manager', 'seo-manager'];
const results = await Promise.all(screens.map((name) => new Promise((done) => { let out = ''; const c = spawn('npm run build', { cwd: new URL(`../Frontend/${name}/`, import.meta.url), shell: true }); c.stdout.on('data', (d) => (out += d)); c.stderr.on('data', (d) => (out += d)); c.on('exit', (code) => { console.log(`${code ? 'FAILED' : 'Built'}  ${name}`); if (code) console.log(out); done(code); }); })));
process.exit(results.some(Boolean) ? 1 : 0);

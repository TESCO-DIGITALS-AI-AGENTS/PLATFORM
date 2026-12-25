// Puts the dashboard and the three agents' screens on one Vercel site, and forwards their requests to the one server on Render.
// One site matters: browsers treat two vercel.app addresses as strangers and would block the sign-in of an agent shown inside the dashboard.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), OUT = path.join(ROOT, '.vercel/output'), STATIC = path.join(OUT, 'static');
const server = (name) => {
  const v = process.env[name]?.trim(); if (!v || !URL.canParse(v)) { console.error(`\n${name} is missing. In Vercel, open Settings, then Environment Variables, and add the address of that server on Render, such as https://name.onrender.com\n`); process.exit(1); }
  const u = new URL(v); if (u.protocol !== 'https:' && u.hostname !== 'localhost') { console.error(`${name} has to start with https://`); process.exit(1); } return u.origin;
};
const API = server('API_URL'), AGENTS = ['video-editing', 'meta-ads-manager', 'seo-manager'];
const LIVE = API.replace(/^http/, 'ws'); // browsers open the video agent's live connection straight to Render

const build = (dir, base, out) => new Promise((ok, no) => {
  const c = spawn('npx', ['vite', 'build', `--base=${base}`, '--outDir', `"${out}"`, '--emptyOutDir'], { cwd: path.join(ROOT, dir), shell: true, stdio: 'inherit', env: { ...process.env, VITE_HOSTED: 'true', VITE_LIVE_URL: `${LIVE}/video-editing` } });
  c.on('exit', (code) => (code ? no(new Error(`${dir} could not be built`)) : ok()));
});
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(STATIC, { recursive: true });
await build('Frontend/dashboard', '/', STATIC); // first, because it empties the folder the others go into
await Promise.all(AGENTS.map((id) => build(`Frontend/${id}`, `/${id}/`, path.join(STATIC, id))));

const csp = ["default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "font-src 'self' data:", "img-src 'self' data: blob: https://*.facebook.com https://*.fbcdn.net https://*.cdninstagram.com", "media-src 'self' data: blob:", `connect-src 'self' data: blob: ${LIVE}`, "worker-src 'self' blob:", "frame-src 'self' https://*.facebook.com", "frame-ancestors 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"].join('; ');
fs.writeFileSync(path.join(OUT, 'config.json'), JSON.stringify({ version: 3, routes: [
  { src: '^/.*$', headers: { 'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'no-referrer' }, continue: true },
  ...AGENTS.map((id) => ({ src: `^/${id}/api/(.*)$`, dest: `${API}/${id}/api/$1` })),
  { src: '^/media/(.*)$', dest: `${API}/video-editing/media/$1` },
  { src: '^/(?:[a-z-]+/)?assets/.*$', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' }, continue: true },
  { handle: 'filesystem' },
  { src: '^/(?:[a-z-]+/)?assets/.*$', status: 404, headers: { 'Cache-Control': 'no-store' } },
  ...AGENTS.map((id) => ({ src: `^/${id}(?:/.*)?$`, dest: `/${id}/index.html` })),
  { src: '^/.*$', dest: '/index.html' },
] }, null, 2));
console.log('Ready: the dashboard and three agents are in .vercel/output');
